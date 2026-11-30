import { describe, expect, it } from "vitest";
import type { FormDefinition, ScriptEntry } from "../src/kit";
import { renderForm } from "../src/forms/render.js";
import { formSchema, scriptsSchema } from "../src/schema.js";
import { renderBanner } from "../src/scripts/banner.js";
import { buildSnippet } from "../src/scripts/snippets.js";
import { isSafeHref, safeHref } from "../src/shared/url.js";

const baseForm: FormDefinition = {
  name: "Contact",
  submitLabel: "Send",
  fields: [{ id: "email", type: "email", label: "Email", required: true }],
  destinations: [{ provider: "galley", settings: {} }],
  afterSubmit: [{ type: "message", text: "Thanks." }],
};

describe("safe URL and XSS hardening in @galleycms/astro", () => {
  it("accepts only safe URL schemes and rejects javascript:, data:, vbscript:, file:, //, and /\\", () => {
    for (const ok of ["https://example.com/a", "http://example.com", "/privacy/", "/files/brochure.pdf"]) {
      expect(isSafeHref(ok, "http-or-path"), ok).toBe(true);
      expect(isSafeHref(ok, "href"), ok).toBe(true);
    }
    expect(isSafeHref("mailto:hi@example.com", "href")).toBe(true);
    expect(isSafeHref("tel:+15551234", "href")).toBe(true);
    expect(isSafeHref("#privacy", "href")).toBe(true);
    expect(isSafeHref("#privacy", "http-or-path")).toBe(false);

    for (const bad of [
      "javascript:alert(1)",
      "  JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "//evil.example/payload.js",
      "/\\evil.example",
      "\u0001javascript:alert(1)",
    ]) {
      expect(isSafeHref(bad, "href"), bad).toBe(false);
      expect(isSafeHref(bad, "http-or-path"), bad).toBe(false);
      expect(isSafeHref(bad, "script-src"), bad).toBe(false);
      expect(safeHref(bad)).toBe("");
    }
  });

  it("rejects unsafe download.url, redirect.url, and galley.endpoint in formSchema and omits them in renderForm", () => {
    for (const bad of [
      { ...baseForm, afterSubmit: [{ type: "download", url: "javascript:alert(1)", auto: true }] },
      { ...baseForm, afterSubmit: [{ type: "redirect", url: "javascript:alert(1)" }] },
      { ...baseForm, destinations: [{ provider: "galley", settings: { endpoint: "javascript:alert(1)" } }] },
    ]) {
      expect(formSchema.safeParse(bad).success).toBe(false);
    }

    const rendered = renderForm(
      {
        ...baseForm,
        destinations: [{ provider: "galley", settings: { endpoint: "javascript:alert(1)" } }],
        afterSubmit: [
          { type: "download", url: "javascript:alert(1)", label: "Bad", auto: true },
          { type: "download", url: "/files/good.pdf", label: "Good" },
          { type: "redirect", url: "data:text/html,x" },
        ],
      },
      "contact",
    );

    expect(rendered.start).not.toContain("javascript:");
    expect(rendered.successDefault).not.toContain("javascript:");
    expect(rendered.successDefault).toContain('href="/files/good.pdf"');
    expect(rendered.config.afterSubmit).toEqual([{ type: "download", url: "/files/good.pdf", label: "Good" }]);
  });

  it("rejects unsafe consent.banner.policyUrl in scriptsSchema and omits it in renderBanner", () => {
    const parsed = scriptsSchema.safeParse({
      scripts: [],
      consent: { mode: "banner", banner: { policyUrl: "javascript:alert(1)" } },
    });

    expect(parsed.success).toBe(false);
    const html = renderBanner(
      { mode: "banner", banner: { policyUrl: "javascript:alert(1)", policyLabel: "Privacy" } },
      ["analytics"],
    );

    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("Privacy</a>");
  });

  it("rejects on* event attributes and unsafe src schemes on unknown plugin script kinds", () => {
    expect(() =>
      buildSnippet({
        id: "plugin-a",
        kind: "third-party-plugin",
        enabled: true,
        settings: { src: "javascript:alert(1)" },
      } as ScriptEntry),
    ).toThrow(/settings\.src/);

    expect(() =>
      buildSnippet({
        id: "plugin-b",
        kind: "third-party-plugin",
        enabled: true,
        settings: { src: "https://cdn.example.com/a.js", attributes: { onload: "alert(1)" } },
      } as ScriptEntry),
    ).toThrow(/on… handlers/);

    expect(
      buildSnippet({
        id: "plugin-ok",
        kind: "third-party-plugin",
        enabled: true,
        settings: { src: "https://cdn.example.com/a.js", attributes: { "data-site": "123", defer: true } },
      } as ScriptEntry),
    ).toEqual([{ type: "script", src: "https://cdn.example.com/a.js", attrs: { "data-site": "123", defer: true } }]);
  });
});
