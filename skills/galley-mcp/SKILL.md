---
name: galley-mcp
description: Safely inspect, edit, validate, audit, schedule, and publish websites over the Galley CMS Model Context Protocol (MCP) server. Use when connected to Galley MCP via stdio or HTTP in Claude, Cursor, VS Code, or any MCP client.
---

# Working Safely Over Galley MCP

Galley exposes its schema-aware, format-preserving engine over MCP (`galley mcp` on stdio, or `POST /mcp` over Streamable HTTP). Every tool call goes through the same `SiteService` guardrails as Galley's built-in assistant.

## 1. Core Workflow: Orient → Read → Edit → Validate → Proof → Publish

1. **Orient first:**
   - Over multi-site HTTP, call `list_sites` first and pass `site` to subsequent calls.
   - Always call `get_site` before making edits. It returns every collection, field schema, block/section type, media root, publishing target, pending changes count, and the site's content guide (`ai.instructions`). Follow the content guide strictly.
   - Call `get_brand` when writing new copy, choosing visual styles, or generating images.
2. **Locate accurately — never guess:**
   - Have a page URL? Call `entry_for_url`.
   - Have visible text quoted from a page? Call `find_text` with the text and page URL. If it returns `"ambiguous"`, ask the user which match they meant.
   - Otherwise use `list_entries` or `search_content`.
3. **Read before writing:**
   - Always call `read_entry` in the current session before calling `update_entry`. Pass the returned `hash` as `baseHash` (optimistic locking prevents overwriting concurrent human edits).
   - For large entries, use `field` (e.g. `"sections.2"`) or `bodyOffset` rather than guessing structure.
4. **Make surgical edits:**
   - Use `update_entry` with the smallest possible `ops` (`set`, `unset`, `insert`, `move`, `remove`, `body-replace`, `body`). Formatting, comments, and untouched fields are preserved byte-for-byte.
   - Use `create_entry` for new entries and `duplicate_entry` to clone an existing entry with field overrides (`title`, `date`, `draft`).
   - Never invent facts, quotes, prices, dates, links, or image paths. Verify images via `list_media` (or add via `add_media` / `generate_image`) and verify links against existing entries.
5. **Validate and audit:**
   - Run `validate` after edits to catch missing required fields, bad types, broken image references, or broken internal links.
   - Run `audit_entry` / `audit_site` for SEO & AI visibility checks, `check_brand` to verify pending changes against brand rules, and `check_redirects` after redirect edits.
6. **Review Proof in plain words:**
   - Call `get_changes` (and `get_diff` when exact lines matter) after editing.
   - Summarize changes for the user in plain language — pages, sections, headings, quoted text — rather than raw file paths or YAML keys.
   - Remember: **pending changes are NOT live until published.**

## 2. Publishing & Scheduled Publishing Rules

- **Never call `publish`, `undo_publish`, `schedule_publish`, `cancel_schedule`, or `discard_changes` without explicit user approval.**
- Before publishing: show the Proof (`get_changes`) and any `validate` errors, then ask the user whether to publish all pending changes, specific `paths`, or nothing.
- Check `git_status` to inspect branch, remote, ahead/behind state, and working tree cleanliness.
- Use `get_history` to inspect past commits; only call `undo_publish` (which creates a non-destructive revert commit) when asked.
- For future launches:
  - `list_schedules` inspects queued, published, failed, or cancelled releases.
  - `schedule_publish` seals pending changes (or specific `paths`) for a future ISO-8601 timestamp. The files stay as they are, and the release goes live as they were when it was scheduled. Edits made to them later wait for the next publish.
  - A scheduled file is the release's until it goes live: `get_changes` lists it apart, under `held`, with the release's time and whether it changed since it was scheduled. `publish` and `discard_changes` leave it alone, and naming it in their `paths` is refused. `list_schedules` shows which release has it, and once a release has run, its pull request and details.
  - `cancel_schedule` unschedules a release and writes no file: its changes stay pending, as they are now. Only a file of a release saved by an earlier version that isn't pending is put back as a pending change, and when other changes wait in that file the cancel is refused, naming it.
  - `holdOutOfWorkingTree` and `restoreToProof` are ignored. Older clients may still send them.
- If the connection was started with `--no-publish` or `--read-only`, publish and schedule write tools are hidden and refused; tell the user their changes are waiting in Galley.

## 3. Media, Redirects, i18n, and Forms Tools

- **Media safety:**
  - Always check `media_usage` before calling `delete_media`.
  - `delete_media` only deletes repository media inside configured media folders and refuses if any working or published file references it (unless the user explicitly confirms `force: true`).
- **Redirects:**
  - Use `list_redirects`, `add_redirect`, `remove_redirect`, and `check_redirects`.
  - `add_redirect` validates paths and statuses (`301`, `302`, `307`, `308`), blocks self-loops and circular chains, and automatically syncs derived host files (`public/_redirects` or `vercel.json`).
- **Multilingual / i18n:**
  - Use `list_languages` for locale configuration and coverage percentages, `translation_status` to find missing or out-of-sync pages (filterable by `locale`, `collection`, `path`, `state`), and `list_glossary` / `set_glossary_term` to manage brand terms and per-locale terminology.
- **Forms:**
  - Use `list_forms` and `read_form` to inspect form fields, validation rules, actions, and destinations (sensitive tokens and webhook secrets are automatically redacted).

## 4. Connection Modes & Security Boundaries

- **Content mode (default):** Content, media, redirects, glossary, and forms only. If a user asks for a component, layout, CSS, or config change, state plainly that it requires **build mode** (`--build`, plus `ai.allowBuild` enabled in `galley.config.json`) — never hack raw HTML/CSS into content fields.
- **Build mode:** Unlocks `list_files`, `read_file`, `write_file`, `edit_file`, `run_build`, and `save_site_config`. Always `read_file` before `write_file`/`edit_file` and run `run_build` after code/config changes to verify the site builds cleanly.
- **Read-only mode (`--read-only`):** Only read/inspect/audit tools are offered; never claim an edit was made.
- **Protected files:** Secrets files (`.env*`) and `.git/*` are never read, diffed, searched, or written by any tool.
