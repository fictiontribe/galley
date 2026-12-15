---
name: creating-galley-plugins
description: Author, test, and package Galley CMS plugins using @galleycms/plugin-kit — including lifecycle hooks, settings/secrets, custom AI & MCP tools, data sources, themes, form/script/image/video/importer/adapter contributions, and security rules. Use when building or reviewing a Galley plugin.
---

# Creating Galley Plugins with `@galleycms/plugin-kit`

Galley's plugin API (`apiVersion: 1`) is the exact same interface used by Galley's built-in features and first-party plugins (`@galley/plugin-openrouter`, `@galley/plugin-shopify`).

## 1. Plugin Structure & Packaging

A plugin exports a `GalleyPlugin` object as `export default` (or named `export const plugin`):

```ts
import { definePlugin } from "@galleycms/plugin-kit";

export default definePlugin({
  name: "galley-plugin-example", // or "@scope/galley-plugin-example"
  displayName: "Example Plugin",
  description: "Short plain-English summary.",
  version: "1.0.0",
  apiVersion: 1,
  settings: [],
  tools: [],
  dataSources: [],
  hooks: {},
  themes: [],
});
```

Packaging rules (`package.json`):
- Name: `galley-plugin-<name>` or `@scope/galley-plugin-<name>`.
- Include `"keywords": ["galley-plugin"]` (required by `galley plugin add`).
- Ship prebuilt JavaScript (`dist/`); `galley plugin add` runs `npm` with `--ignore-scripts`, so build steps cannot run on install.
- Use `@galleycms/plugin-kit` as a `devDependency` if you only import types, or as a `dependency` if you use runtime helpers (`ProviderError`, `resolveScriptSnippet`). It is not on npm yet. Work from a clone of Galley, where `examples/plugin-example` uses it as `workspace:*`.
- Reference the product via `ctx.brand.productName` — never hard-code `"Galley"`.

Where plugins load from:
- **Installed globally:** `galley plugin add <npm-name | ./folder | ./pkg.tgz>` (stored in `<GALLEY_HOME>/plugins`).
- **Site-local:** listed in `galley.config.json` `"plugins": ["./tools/plugin.mjs"]` (loaded only for that site; disabled in hosted `galley serve` unless `GALLEY_ALLOW_SITE_PLUGINS=1`). Site plugins cannot contribute `themes`, `imageProviders`, or `videoProviders`.

## 2. Settings & Secrets

Declare user-configurable settings under `settings`:

```ts
settings: [
  {
    key: "apiKey",
    label: "Service API key",
    secret: true,
    required: true,
    pattern: "^sk_[A-Za-z0-9]{16,}$",
    env: ["MY_SERVICE_API_KEY"],
  },
  {
    key: "allowExternalWrites",
    type: "toggle",
    label: "Allow direct writes to Service",
    consequence: "Changes go live on Service immediately and do not wait in Proof.",
    default: "off",
  },
  {
    key: "region",
    type: "select",
    label: "Region",
    options: [{ value: "us", label: "United States" }, { value: "eu", label: "Europe" }],
    default: "us",
  },
]
```

- `secret: true` values are stored in `<home>/secrets.json`, never returned over HTTP (only configured status + last 4 chars), and automatically scrubbed from plugin logs.
- Environment variables in `env` always take precedence over saved values.
- Any toggle referenced by a tool's `enabledBy` MUST include a plain-English `consequence` sentence.

## 3. Custom Assistant & MCP Tools

Tools declared under `tools` are automatically offered to both Galley's built-in assistant and every connected MCP client:

```ts
{
  name: "count_words", // snake_case; cannot shadow built-in tool names
  title: "Count words on a page",
  description: "Count words across an entry's fields and body. Read-only.",
  input: {
    type: "object",
    properties: {
      path: { type: "string", description: "Entry path from list_entries." },
    },
    required: ["path"],
  },
  mode: "content", // or "build"
  effect: { readOnly: true }, // readOnly, destructive, idempotent, openWorld
  enabledBy: undefined, // optional toggle setting key for opt-in external actions
  label: () => "Counting words",
  async run(input, ctx) {
    const entry = await ctx.site.readEntry(String(input.path));
    return { title: entry.title, words: (entry.body ?? "").split(/\s+/).filter(Boolean).length };
  },
}
```

Rules:
- A plugin tool **cannot** shadow any built-in tool name (rejected at load/validation).
- Declaring `effect: { readOnly: true }` is **enforced** by the engine (write methods on `ctx.site` are blocked).
- Tool writes always run in the caller's mode (`content` cannot escalate to `build`).

## 4. Lifecycle Hooks

```ts
hooks: {
  async beforePublish(ctx, changes) {
    for (const file of changes.files) {
      if (file.kind !== "content" || file.status === "deleted") continue;
      const { content } = await ctx.site.readFile(file.path);
      if (/lorem ipsum/i.test(content)) {
        return { refuse: `“${file.title ?? file.path}” still contains placeholder text.` };
      }
    }
    return { warnings: [] };
  },
  async afterPublish(ctx, result) { /* background webhook, 60s timeout */ },
  async afterDeploy(ctx, deployment) { /* runs after deploy */ },
  async onSubmission(ctx, submission) { /* runs after form capture */ },
}
```

- Hooks receive a **read-only** `ctx.site` (cannot write, publish, or discard).
- `beforePublish` has a 30s timeout; only `{ refuse: "..." }` stops a publish (`{ warnings: [...] }` is shown in Proof without blocking; thrown errors are logged and do not block). `beforePublish` also runs during Proof pre-checks, so it must be side-effect-free.
- `afterPublish`, `afterDeploy`, and `onSubmission` run sequentially in the background (60s timeout each).

## 5. Data Sources, Themes & Other Contributions

- **`dataSources`:** Provide external pickers (e.g. products, team directories) via `{ id, label, search(query, ctx), get(value, ctx) }` returning `{ value, title, image?, detail? }`. Content files store only the plain string `value`, opted in via `"dataSource": "<id>"` in `galley.config.json`.
- **`themes`:** Ship app UI themes (`{ contract: 1, id, name, light, dark?, switches }`). Validated against Galley's legibility/contrast checks (`galley theme check`). Installed plugins only.
- **Additional contribution points:** `adapters` (`GalleyAdapter`), `imageProviders`, `videoProviders`, `formProviders` (`forward` + `introspect`), `scriptIntegrations` (use `resolveScriptSnippet`), `importers`, `deployTargets`, `editorHosts`.
- For image/video providers, always throw `ProviderError(kind, plainMessage, detail)` (`auth`, `quota`, `rate`, `unavailable`) and **never** include API keys in `detail`.

## 6. Testing & Security Checklist

Use `@galleycms/plugin-kit` and `@galleycms/plugin-kit/vitest`:

```ts
import { describePlugin } from "@galleycms/plugin-kit/vitest";
import { fakeFetch, json, testContext } from "@galleycms/plugin-kit";
import myPlugin from "../src/index";

describePlugin(myPlugin);
```

Security checklist:
- Always use `ctx.fetch` (respects timeouts/test seams) and `ctx.log` (automatically scrubs secrets).
- Never attempt to read `process.env.ANTHROPIC_API_KEY` or `GALLEY_*` internals; plugins only receive their own scoped `ctx.settings`.
- Never return raw secrets in tool results, `ProviderError.detail`, or log lines.
- Run `checkPlugin` / `describePlugin` in CI to verify schema validity, error handling, and secret-leak protection.
