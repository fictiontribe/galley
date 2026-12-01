/**
 * Forms tools in the shared tool registry (built-in assistant and MCP):
 * list the site's form definitions and inspect one form's fields, validation
 * rules and destinations (always redacting any secret tokens or keys).
 */
import { z } from "zod";
import { plural, quoted } from "../ai/tools/labels";
import { defineTool, ok, READ_ONLY, refuse, type AssistantTool } from "../ai/tools/types";
import type { FormAction, FormDestination } from "../kit";
import type { JsonValue } from "../types";
import { capturesHere, listFormFiles, loadForm } from "./definitions";

const SENSITIVE_KEY = /(secret|token|password|passwd|apikey|api_key|private|auth|bearer|credential|signature)/i;
const PUBLIC_KEY = /^(sitekey|site_key|turnstilesitekey|turnstile_site_key|publickey|public_key)$/i;
const SENSITIVE_QUERY = /(token|key|secret|sig|signature|auth|password|passwd|apikey)/i;

function sanitizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    let changed = false;

    if (parsed.username || parsed.password) {
      parsed.username = "***";
      parsed.password = "";
      changed = true;
    }
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY.test(key)) {
        parsed.searchParams.set(key, "[redacted]");
        changed = true;
      }
    }
    return changed ? parsed.toString() : url;
  } catch {
    return url.replace(/\/\/[^/@\s]+@/, "//***@");
  }
}

function redactValue(value: JsonValue, keyName?: string): JsonValue {
  if (keyName && SENSITIVE_KEY.test(keyName) && !PUBLIC_KEY.test(keyName)) {
    return "[redacted]";
  }
  if (typeof value === "string") {
    if (keyName && /url|endpoint|webhook/i.test(keyName) && /^https?:\/\//i.test(value)) {
      return sanitizeUrl(value);
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => redactValue(item));
  if (value && typeof value === "object") {
    const out: { [key: string]: JsonValue } = {};

    for (const [k, v] of Object.entries(value)) {
      out[k] = redactValue(v, k);
    }
    return out;
  }
  return value;
}

function redactDestination(destination: FormDestination) {
  return {
    provider: destination.provider,
    settings: redactValue(destination.settings) as { [key: string]: JsonValue },
    ...(destination.mapping ? { mapping: destination.mapping } : {}),
    ...(destination.constants ? { constants: redactValue(destination.constants) as Record<string, string> } : {}),
    ...(destination.when ? { when: destination.when } : {}),
  };
}

function redactAction(action: FormAction): Record<string, unknown> {
  if (action.type === "webhook") return { ...action, url: sanitizeUrl(action.url) };
  if (action.type === "script") return { type: "script", hasCode: Boolean(action.code.trim()), length: action.code.length };
  return { ...action };
}

const listForms = defineTool({
  name: "list_forms",
  title: "List the site's forms",
  description:
    "List all forms defined on the site (from its forms collection): each form's id, name, file path, field count, destination providers, and whether it captures submissions into Galley's inbox.",
  input: z.object({}),
  mode: "any",
  effect: READ_ONLY,
  label: () => "Listing the site's forms",
  async run(_input, ctx) {
    const files = await listFormFiles(ctx.site);

    return ok(
      {
        count: files.length,
        forms: files.map((file) =>
          file.definition
            ? {
                id: file.id,
                path: file.path,
                name: file.definition.name,
                ...(file.definition.description ? { description: file.definition.description } : {}),
                inputFields: file.definition.fields.filter((f) => f.type !== "heading" && f.type !== "paragraph").length,
                totalFields: file.definition.fields.length,
                steps: file.definition.steps && file.definition.steps.length > 1 ? file.definition.steps.length : 1,
                destinations: file.definition.destinations.map((d) => d.provider),
                capturesInGalley: capturesHere(file.definition),
              }
            : { id: file.id, path: file.path, problem: file.problem ?? "This form's file couldn't be read." }
        ),
      },
      `Found ${plural(files.length, "form")}`
    );
  },
});

const readForm = defineTool({
  name: "read_form",
  title: "Read a form definition",
  description:
    "Read one form's full definition: its fields, types, options, validation rules, conditional visibility, multi-step layout, after-submit actions, spam settings and destination configuration (with any secret tokens or keys redacted).",
  input: z.object({
    id: z.string().trim().min(1).max(100).describe('The form id from list_forms, e.g. "contact".'),
    version: z.enum(["working", "published"]).optional().describe('Read the working copy (default) or the last published version.'),
  }),
  mode: "any",
  effect: READ_ONLY,
  label: (input) => `Reading the ${quoted(input.id)} form`,
  async run(input, ctx) {
    const loaded = await loadForm(ctx.site, input.id, input.version ?? "working");

    if (!loaded) {
      return refuse(`There is no form called “${input.id}”. Call list_forms to see the forms on this site.`, "Form not found");
    }
    const { definition } = loaded;

    return ok(
      {
        id: loaded.id,
        path: loaded.path,
        source: loaded.source,
        name: definition.name,
        ...(definition.description ? { description: definition.description } : {}),
        submitLabel: definition.submitLabel,
        ...(definition.steps?.length ? { steps: definition.steps } : {}),
        fields: definition.fields,
        destinations: definition.destinations.map(redactDestination),
        capturesInGalley: capturesHere(definition),
        afterSubmit: definition.afterSubmit.map(redactAction),
        ...(definition.spam ? { spam: redactValue(definition.spam as unknown as JsonValue) } : {}),
        ...(definition.errorMessage ? { errorMessage: definition.errorMessage } : {}),
      },
      `Read the ${quoted(definition.name)} form`
    );
  },
});

export const FORM_TOOLS: AssistantTool[] = [listForms, readForm];
