// @vitest-environment happy-dom
// What the docs tell a host about a section's versions, run against the kit.
// A host that swaps a version in after the page has loaded starts the forms
// it brought with the call the personalized sections guide and docs/forms.md
// give, and that call does start them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import "../src/client/forms.js";
import { renderFormHtml } from "../src/forms/render.js";

/** A file of the repository. The page's URL here is happy-dom's, so the path is built from strings. */
const repo = (path: string) => readFileSync(join(fileURLToPath(import.meta.url), "../../../..", path), "utf8");
const GUIDE = "apps/site/src/content/docs/astro/personalized-sections.md";
const FORMS = "docs/forms.md";
const CALL = /`(window\.galleyForms\??\.init\(\))`/;

describe("the docs on a section's versions", () => {
  it("tells a host that swaps a version in after load to start its forms, with a call that starts them", () => {
    const hosts = repo(GUIDE).split("## For hosts")[1] ?? "";
    const call = CALL.exec(hosts)?.[1];

    expect(call, `${GUIDE}, For hosts`).toBeDefined();
    expect(CALL.exec(repo(FORMS))?.[1], FORMS).toBe(call);

    const form = renderFormHtml({ name: "Contact", submitLabel: "Send", fields: [{ id: "email", type: "email", label: "Email", required: true }], destinations: [{ provider: "galley", settings: {} }], afterSubmit: [{ type: "message", text: "Thanks." }] }, "contact", { endpoint: "https://capture.example.test/f/site", pageUrl: "https://www.example.com/" });

    document.body.innerHTML = `<main><section data-galley-section="k7mq2xab"><h2>Welcome</h2></section><template data-galley-variants-of="k7mq2xab"><template data-galley-variant="returning"><section data-galley-section="k7mq2xab"><h2>Welcome back</h2>${form}</section></template></template></main>`;
    window.galleyForms!.init();

    // The swap the guide describes, after the page has loaded.
    const section = [...document.querySelectorAll('[data-galley-section="k7mq2xab"]')].find((el) => !el.closest("template"))!;
    const versions = document.querySelector<HTMLTemplateElement>('template[data-galley-variants-of="k7mq2xab"]')!;
    const version = versions.content.querySelector<HTMLTemplateElement>('template[data-galley-variant="returning"]')!;

    section.replaceWith(version.content.firstElementChild!.cloneNode(true));
    versions.remove();
    expect(document.querySelector(".galley-form")!.hasAttribute("data-galley-ready")).toBe(false);
    new Function(call!)();
    expect(document.querySelector(".galley-form")!.hasAttribute("data-galley-ready")).toBe(true);
  });

  it("writes the kit README's bullet on versions with a colon, not an em dash", () => {
    const bullet = repo("packages/astro/README.md").split("\n").find((line) => line.startsWith("- **Other versions of a section**"));

    expect(bullet).toMatch(/^- \*\*Other versions of a section\*\*: /);
  });
});
