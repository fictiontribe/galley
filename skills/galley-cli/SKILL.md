---
name: galley-cli
description: Full command-line reference and operational workflows for the `galley` CLI (`new`, `open`, `serve`, `doctor`, `deploy`, `host`, `import`, `schedule`, `backup`, `mcp`, `plugin`, `theme`, `schema`, `media`, `domain`, `init`, `accounts`). Use when operating Galley from a terminal, CI/CD, or server.
---

# Galley CLI Reference & Workflows

Install globally or run via `npx galley-cms <command>`. Run `galley <command> --help` for full option details on any subcommand.

## 1. Local Authoring & Site Setup

| Command | Purpose | Key Options |
| --- | --- | --- |
| `galley new [name]` | Scaffold a new site from a starter, install deps, init git, open editor | `--starter <id>`, `--look <id>`, `--dir <folder>`, `--use npm\|pnpm\|yarn\|bun`, `--no-install`, `--no-open`, `--no-start`, `-p <port>` |
| `galley starters` | List built-in starters and looks | `--json` |
| `galley [path]` | Open local editor on `127.0.0.1` (default port `4400`) | `-p, --port <port>`, `--no-open` |
| `galley init [path]` | Write `galley.config.json` from auto-detection | `--force`, `--json` |
| `galley doctor [path]` | Verify Node, git, deps, config, deploy limits, and AI key | `--cloud`, `--json` |
| `galley schema` | Print `galley.config.json` JSON Schema (or write all schemas) | `-o, --out <folder>` |

## 2. Hosting & Deployment

### Static site deployment (`deploy` & `domain`)

```sh
galley deploy                        # Deploy last published commit (never dirty working tree)
galley deploy --preview              # Deploy working tree (unpublished changes) to preview URL
galley deploy --target vercel --project my-site --yes
galley domain www.example.com        # Attach custom domain and wait for HTTPS
galley domain --check                # Re-check DNS/HTTPS status
galley domain --remove --yes         # Detach domain
```

Access keys are read from `CLOUDFLARE_API_TOKEN` / `VERCEL_TOKEN` (plus `CLOUDFLARE_ACCOUNT_ID` / `VERCEL_TEAM_ID`) or stored secrets.

### Self-hosted / team editor (`serve`, `host`, `backup`, `accounts`)

```sh
galley serve                         # Multi-user hosted mode (data in GALLEY_HOME)
galley serve --reset-password --email owner@example.com
```

Key hosted env vars: `GALLEY_HOME`, `GALLEY_PUBLIC_URL`, `GALLEY_TRUST_PROXY=1` (or `GALLEY_SOCKET` for Unix socket proxy), `GALLEY_PREVIEW_URL`, `GALLEY_LIVE_VIEW_URL`, `GALLEY_OIDC_ISSUER`, `GALLEY_SMTP_URL`, `GALLEY_MAIL_FROM`.

Provision a hosted editor on your own infrastructure:

```sh
galley host --host fly --address cms.example.com --dry-run
galley host --host gcp --region europe-west1 --address cms.example.com
galley host --host cloudflare --address cms.example.com
galley host --host own-server --address cms.example.com --yes
galley host status|link|check|upgrade|backup|remove [path]
galley host recipe --name acme-editor --address cms.example.com --out ./acme
```

Encrypted backups and OIDC account administration (run with server stopped):

```sh
galley backup create --out ./backups/galley.bak
galley backup restore ./backups/galley.bak
galley accounts list
galley accounts link <account-id> <oidc-subject>
galley accounts rekey --from <old-issuer> --to <new-issuer>
```

## 3. Scheduled Publishing (`schedule`)

```sh
galley schedule --list               # List scheduled releases
galley schedule --run-due            # Publish any scheduled releases whose time has passed
galley schedule ./site --run-due --json
```

Use `galley schedule --run-due` from cron, systemd timers, or GitHub Actions when the editor server is not continuously running.

## 4. MCP Server (`mcp`)

```sh
galley mcp [path]                    # Serve one site over stdio (content mode)
galley mcp [path] --build            # Allow source-file edits and build runs
galley mcp [path] --no-publish       # Hide publish & schedule mutations
galley mcp [path] --read-only        # Read/search/audit tools only
galley mcp config [path] --client claude-code|claude-desktop|cursor|vscode [--http] [--url <url>]
galley mcp token [--rotate]          # Print/rotate Bearer token for HTTP /mcp endpoint
```

## 5. External Media Storage (`media`)

```sh
galley media status [path]
galley media connect --connector r2 --bucket my-media --account <id> --public-url https://media.example.com
galley media connect --connector cloudflare-images --account <id> --account-hash <hash>
galley media check [path]
galley media move --to bucket|images|repository [--from bucket|images] [--keep-copies]
galley media move --address https://cdn.example.com
galley media disconnect [--images] [--forget-keys] [--remove-made-bucket] --yes
```

Credentials are supplied via environment variables or interactive hidden prompts — never CLI flags.

## 6. Importers, Plugins, and Themes

```sh
# WordPress & plugin importers
galley import wordpress https://example.com --plan
galley import wordpress ./export.xml --posts-into blog --write-redirects

# Plugins (installed under <GALLEY_HOME>/plugins with npm --ignore-scripts)
galley plugin list [--json]
galley plugin add <npm-name | ./folder | ./file.tgz>
galley plugin enable <name>
galley plugin disable <name>
galley plugin remove <name>

# App UI themes
galley theme list
galley theme check ./my-theme.json
galley theme add ./my-theme.json
galley theme use <id>
galley theme export <id> --out ./theme.json
galley theme remove <id>
```

## 7. Automation Tips

- Most commands accept `--json` for machine-readable output and `-y` / `--yes` to skip interactive prompts in CI.
- Exit codes: `0` success, `1` runtime/check failure (`doctor`, `theme check`), `2` CLI usage error.
- Never pass secrets or API keys as CLI flags; use environment variables (`ANTHROPIC_API_KEY`, `CLOUDFLARE_API_TOKEN`, `VERCEL_TOKEN`, `WORDPRESS_APP_PASSWORD`, `GALLEY_BACKUP_PASSPHRASE`).
