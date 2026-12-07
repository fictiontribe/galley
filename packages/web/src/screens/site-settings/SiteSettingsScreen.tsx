import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useIntl } from "react-intl";
import { useLocation, useParams } from "react-router-dom";
import { PRODUCT } from "@galley/core/brand";
import type { GalleyConfig, PublishMode, SiteModel } from "@galley/core/types";
import { useTopBar } from "@/app/chrome";
import { api, errorShape } from "@/lib/api";
import { invalidate, setQueryData, useQuery } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Badge, Button, ErrorState, Field, Input, PageHeader, ProofMark, Skeleton, Textarea, Toggle, cx } from "@/ui";
import { ConnectionsSection } from "./ConnectionsSection";
import { SitePluginsSummary } from "@/features/plugins/SitePluginsSummary";
import { useScrollToHash } from "@/lib/hashScroll";

type Draft = GalleyConfig;

/** Set a nested key; an empty value removes it, and emptied objects are pruned. */
function withValue(draft: Draft, path: string[], value: string | number | boolean | string[] | undefined): Draft {
  const next = structuredClone(draft) as Record<string, unknown>;
  const parents: Array<Record<string, unknown>> = [next];
  let node = next;
  for (const key of path.slice(0, -1)) {
    const child = node[key];
    node[key] = child && typeof child === "object" && !Array.isArray(child) ? child : {};
    node = node[key] as Record<string, unknown>;
    parents.push(node);
  }
  const leaf = path[path.length - 1] as string;
  const empty = value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
  if (empty) delete node[leaf];
  else node[leaf] = value;
  for (let index = path.length - 2; index >= 0; index--) {
    const parent = parents[index] as Record<string, unknown>;
    const key = path[index] as string;
    const child = parent[key] as Record<string, unknown>;
    if (Object.keys(child).length === 0) delete parent[key];
  }
  return next as Draft;
}

function Group({ id, title, description, children }: { id?: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="app-settings__section" id={id}>
      <header className="app-settings__section-head">
        <h2 className="app-section__title">{title}</h2>
        {description ? <p className="app-settings__section-text">{description}</p> : null}
      </header>
      <div className="app-settings__section-body">{children}</div>
    </section>
  );
}

/**
 * Under a field that overrides detection: what detection found, and a way
 * back to it. Without an override the detected value is the placeholder.
 */
function OverrideHint({ overridden, detected, onClear, hint }: { overridden: boolean; detected: string | null | undefined; onClear: () => void; hint?: ReactNode }) {
  const intl = useIntl();
  if (!overridden) return hint ?? null;
  return (
    <>
      {detected
        ? intl.formatMessage(
            {
              id: "y097jq4m",
              defaultMessage: "Detected: <code>{value}</code>",
              description: "Under a Site settings field whose value was changed: what Galley found in the site itself. {value} is an address, command, port or path, shown in code type.",
            },
            { value: detected, code: (chunks) => <span className="g-mono">{chunks}</span> },
          )
        : intl.formatMessage({ id: "fgrnt10u", defaultMessage: "Nothing was detected", description: "Under a Site settings field whose value was changed, when Galley found no value of its own in the site." })}
      {" · "}
      <button type="button" className="app-link-button" onClick={onClear}>
        {intl.formatMessage({ id: "cddpzu1g", defaultMessage: "Use detected", description: "Link-style button under a Site settings field: drop the change and use what was found in the site." })}
      </button>
    </>
  );
}

function PublishModeChoice({ value, detected, onChange }: { value: PublishMode | undefined; detected: PublishMode; onChange: (mode: PublishMode | undefined) => void }) {
  const intl = useIntl();
  const current = value ?? detected;
  const options: Array<{ mode: PublishMode; title: string; body: string }> = [
    {
      mode: "commit",
      title: intl.formatMessage({ id: "a5hi8cii", defaultMessage: "Publish directly", description: "Publishing choice in Site settings: the Publish button puts changes live at once. Publish is a glossary term." }),
      body: intl.formatMessage({ id: "tqyzcpgp", defaultMessage: "Pressing Publish makes changes live straight away.", description: "Explains the Publish directly choice in Site settings." }),
    },
    {
      mode: "pull-request",
      title: intl.formatMessage({ id: "f5uk3b8p", defaultMessage: "Send for review", description: "Publishing choice in Site settings: the Publish button sends changes to a developer to approve (a pull request)." }),
      body: intl.formatMessage({ id: "sw88emg9", defaultMessage: "Pressing Publish sends the changes to a developer, who approves them before they go live.", description: "Explains the Send for review choice in Site settings." }),
    },
  ];
  return (
    <fieldset className="app-fieldset app-choice-list">
      <legend className="g-label">
        {intl.formatMessage({ id: "sk2cr0zj", defaultMessage: "When someone presses Publish", description: "Heading of the publishing choice in Site settings. Publish is the button's name (glossary term)." })}
      </legend>
      {options.map((option) => (
        <label key={option.mode} className={cx("app-model", current === option.mode && "app-model--checked")}>
          <input type="radio" name="publish-mode" className="app-model__radio" checked={current === option.mode} onChange={() => onChange(option.mode === detected ? undefined : option.mode)} />
          <span className="app-model__text">
            <span className="app-model__name">
              {option.title}
              {option.mode === detected && value === undefined ? (
                <span className="g-faint">
                  {" · "}
                  {intl.formatMessage({ id: "frgbjhnl", defaultMessage: "detected", description: "Beside the publishing choice that Galley found the site uses, when nobody has chosen one." })}
                </span>
              ) : null}
            </span>
            <span className="app-model__blurb">{option.body}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The form's id, for the Save button that sits outside it, below the scrolling part of the screen. */
const SETTINGS_FORM = "site-settings-form";

/** Sections in the Advanced fold that other screens link to (…/settings#connections): such a link opens it. */
const ADVANCED = new Set(["preview", "connections", "site-usage"]);

function SettingsForm({ siteId, model, config, hash, foot, advanced }: { siteId: string; model: SiteModel; config: GalleyConfig | null; hash: string | null; foot: HTMLElement | null; advanced: ReactNode }) {
  const intl = useIntl();
  // `model` is what detection found, before the settings file is applied.
  const initial = useMemo<Draft>(() => config ?? {}, [config]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [portText, setPortText] = useState(initial.dev?.port?.toString() ?? "");
  // Whether the port typed isn't one; its words are made where it shows, so they follow the language.
  const [portInvalid, setPortInvalid] = useState(false);
  const { hash: linkedTo } = useLocation();
  const [advancedOpen, setAdvancedOpen] = useState(() => ADVANCED.has(decodeURIComponent(linkedTo.slice(1))));
  const inProof = useChanges((s) => Boolean(s.changes?.files.some((file) => file.path === PRODUCT.configFile)));
  useEffect(() => {
    setDraft(initial);
    setPortText(initial.dev?.port?.toString() ?? "");
  }, [initial]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const set = (path: string[], value: string | number | boolean | string[] | undefined) => setDraft((current) => withValue(current, path, value));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (portInvalid) return;
    setSaving(true);
    setSaveError(null);
    try {
      // With the version these settings were opened with: if someone else (or the assistant) saved them since, nothing is saved and the answer says so.
      const next = await api("PUT /api/sites/:siteId/config", { params: { siteId }, body: { config: draft, baseHash: hash } });
      // The saved file's new version comes with the settings read back; until it has, the form keeps the Save button busy.
      setQueryData(keys.config(siteId), await api("GET /api/sites/:siteId/config", { params: { siteId } }).catch(() => ({ config: draft, detected: model, hash: null })));
      void useSite.getState().refresh();
      notify({
        tone: "success",
        title: intl.formatMessage({ id: "k81p3xtm", defaultMessage: "Settings saved", description: "Toast title after saving Site settings." }),
        body: intl.formatMessage(
          {
            id: "hb7olqwl",
            defaultMessage: "The site now has {count, plural, one {# collection} other {# collections}}. The settings file waits in Proof like any other change.",
            description: "Toast after saving Site settings. A collection is a kind of content (pages, posts, products). The settings file is galley.config.json; Proof lists changes waiting to be published.",
          },
          { count: next.collections.length },
        ),
      });
    } catch (caught) {
      setSaveError(caught);
    } finally {
      setSaving(false);
    }
  };

  const instructions = draft.ai?.instructions;
  const savingLabel = intl.formatMessage({ id: "ogwvm4lf", defaultMessage: "Saving", description: "The Save settings button while Site settings are being saved." });
  return (
    <>
      <form id={SETTINGS_FORM} className="app-settings__sections" onSubmit={save}>
        <Group
          title={intl.formatMessage({ id: "sb3ipix7", defaultMessage: "Addresses", description: "Site settings section with the site's web addresses." })}
          description={intl.formatMessage({
            id: "bs2t13am",
            defaultMessage: "Where the site is published. The staging address powers the side-by-side comparison in the editor and in Proof: your changes beside what’s on staging now.",
            description: "Under the Addresses heading in Site settings. Staging is a test copy of the site; Proof lists changes waiting to be published.",
          })}
        >
          <Field
            label={intl.formatMessage({ id: "crg11fie", defaultMessage: "Live site", description: "Site settings field: the address of the published site." })}
            hint={
              <OverrideHint
                overridden={draft.urls?.production !== undefined}
                detected={model.urls.production}
                onClear={() => set(["urls", "production"], undefined)}
                hint={intl.formatMessage({ id: "ohywqxwq", defaultMessage: "The address visitors use", description: "Hint under the Live site field in Site settings." })}
              />
            }
          >
            <Input type="url" mono value={draft.urls?.production ?? ""} /* i18n-ignore */ placeholder={model.urls.production ?? "https://www.example.com"} onChange={(event) => set(["urls", "production"], event.target.value.trim())} />
          </Field>
          <Field
            label={intl.formatMessage({ id: "anz0hlwz", defaultMessage: "Staging site", description: "Site settings field: the address of the site's test copy." })}
            hint={
              <OverrideHint
                overridden={draft.urls?.staging !== undefined}
                detected={model.urls.staging}
                onClear={() => set(["urls", "staging"], undefined)}
                hint={intl.formatMessage({ id: "jv91wem7", defaultMessage: "Optional. Used for comparisons when present; otherwise the live site is used", description: "Hint under the Staging site field in Site settings." })}
              />
            }
          >
            <Input type="url" mono value={draft.urls?.staging ?? ""} /* i18n-ignore */ placeholder={model.urls.staging ?? "https://staging.example.com"} onChange={(event) => set(["urls", "staging"], event.target.value.trim())} />
          </Field>
        </Group>

        <Group title={intl.formatMessage({ id: "sk7n50cd", defaultMessage: "Publishing", description: "Site settings section: what pressing Publish does." })}>
          <PublishModeChoice value={draft.publish?.mode} detected={model.publish.mode} onChange={(mode) => set(["publish", "mode"], mode)} />
        </Group>

        <Group id="assistant" title={intl.formatMessage({ id: "u1u6ej2i", defaultMessage: "Assistant", description: "Site settings section about what the AI assistant may do on this site." })}>
          <Toggle
            checked={draft.ai?.allowBuild ?? model.ai.allowBuild}
            onChange={(checked) => set(["ai", "allowBuild"], checked === model.ai.allowBuild && draft.ai?.allowBuild === undefined ? undefined : checked)}
            label={intl.formatMessage({ id: "a7zao9y2", defaultMessage: "Allow build mode", description: "Switch in Site settings. Build mode is a glossary term: the assistant may change the site's design and code." })}
            description={intl.formatMessage({
              id: "evvoemfn",
              defaultMessage: "Lets the assistant change the site’s design and code — layouts, components, styles — not just pages and images. Off, nobody can turn a script on or add custom code to a form, owners included.",
              description: "Explains the Allow build mode switch in Site settings. Owners is a role.",
            })}
          />
        </Group>
      </form>

      {saveError ? <ErrorState compact title={intl.formatMessage({ id: "n8mxcs6x", defaultMessage: "Couldn’t save the settings", description: "Error title when saving Site settings fails." })} error={saveError} /> : null}

      <details className="app-details app-settings__advanced" open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
        <summary>{intl.formatMessage({ id: "oheo5mzz", defaultMessage: "Advanced", description: "Folded part of Site settings with the preview, media, instructions and settings file sections." })}</summary>
        {/* A second form for the fields folded away: Enter in any of them saves, like the fields above. */}
        <form className="app-settings__sections" onSubmit={save}>
          <Group
            id="preview"
            title={intl.formatMessage({ id: "gy3x87er", defaultMessage: "Preview", description: "Site settings section about how the site's preview (its own dev server) is started. A noun." })}
            description={intl.formatMessage({ id: "udxi6yrj", defaultMessage: "How the site’s own dev server is started for the preview.", description: "Under the Preview heading in Site settings." })}
          >
            <div className="app-form-row app-form-row--wide-first">
              <Field
                label={intl.formatMessage({ id: "bgtvnc41", defaultMessage: "Start command", description: "Site settings field: the command that starts the site's dev server, such as npm run dev." })}
                hint={<OverrideHint overridden={draft.dev?.command !== undefined} detected={model.dev?.command} onClear={() => set(["dev", "command"], undefined)} />}
              >
                    <Input mono value={draft.dev?.command ?? ""} /* i18n-ignore */ placeholder={model.dev?.command ?? "npm run dev"} onChange={(event) => set(["dev", "command"], event.target.value)} />
              </Field>
              <Field
                label={intl.formatMessage({ id: "pfucl4o0", defaultMessage: "Port", description: "Site settings field: the network port the site's dev server listens on." })}
                error={portInvalid ? intl.formatMessage({ id: "lhfjavr6", defaultMessage: "Ports are whole numbers from 1 to 65535.", description: "Error under the Port field in Site settings." }) : undefined}
                hint={
                  <OverrideHint
                    overridden={draft.dev?.port !== undefined}
                    detected={model.dev?.port?.toString()}
                    onClear={() => {
                      setPortText("");
                      setPortInvalid(false);
                      set(["dev", "port"], undefined);
                    }}
                  />
                }
              >
                <Input
                  mono
                  inputMode="numeric"
                  value={portText}
                  placeholder={model.dev?.port?.toString() ?? intl.formatMessage({ id: "ehxr0q6r", defaultMessage: "auto", description: "Placeholder of the empty Port field in Site settings: a port is chosen automatically." })}
                  onChange={(event) => {
                    const raw = event.target.value.trim();
                    setPortText(event.target.value);
                    const port = Number(raw);
                    if (raw && (!Number.isInteger(port) || port < 1 || port > 65535)) {
                      setPortInvalid(true);
                      return;
                    }
                    setPortInvalid(false);
                    set(["dev", "port"], raw ? port : undefined);
                  }}
                />
              </Field>
            </div>
          </Group>

          <Group title={intl.formatMessage({ id: "chgxspc0", defaultMessage: "Media", description: "Site settings section about where new images are kept." })}>
            <div className="app-form-row">
              <Field
                label={intl.formatMessage({ id: "lcqadodm", defaultMessage: "Folder for new images", description: "Site settings field: the folder in the site where uploaded images go." })}
                hint={<OverrideHint overridden={draft.media?.dir !== undefined} detected={model.media.dir} onClear={() => set(["media", "dir"], undefined)} />}
              >
                <Input mono value={draft.media?.dir ?? ""} placeholder={model.media.dir} onChange={(event) => set(["media", "dir"], event.target.value.trim())} />
              </Field>
              <Field
                label={intl.formatMessage({ id: "yzh9l0n3", defaultMessage: "Served from", description: "Site settings field: the web address path the image folder has on the site." })}
                hint={
                  <OverrideHint
                    overridden={draft.media?.publicPath !== undefined}
                    detected={model.media.publicPath}
                    onClear={() => set(["media", "publicPath"], undefined)}
                    hint={intl.formatMessage({ id: "vdqkcqil", defaultMessage: "The address that folder has on the site", description: "Hint under the Served from field in Site settings." })}
                  />
                }
              >
                <Input mono value={draft.media?.publicPath ?? ""} placeholder={model.media.publicPath} onChange={(event) => set(["media", "publicPath"], event.target.value.trim())} />
              </Field>
            </div>
          </Group>

          <Group
            title={intl.formatMessage({ id: "pr2wvbsm", defaultMessage: "Assistant instructions", description: "Site settings section: files the AI assistant reads first, such as a style guide." })}
            description={intl.formatMessage({
              id: "c8w92s83",
              defaultMessage: "Files the assistant reads before every request, such as a style guide or brand voice. One path per line, from the site’s folder.",
              description: "Under the Assistant instructions heading in Site settings.",
            })}
          >
            <Field
              label={intl.formatMessage({ id: "yei1201y", defaultMessage: "Instructions files", description: "Site settings field: paths of the files the assistant reads first." })}
              hint={<OverrideHint overridden={instructions !== undefined} detected={model.ai.instructions.join(", ") || null} onClear={() => set(["ai", "instructions"], undefined)} />}
            >
              <Textarea
                mono
                rows={2}
                value={(instructions ?? []).join("\n")}
                // i18n-ignore
                placeholder={model.ai.instructions.join("\n") || "CONTENT-GUIDE.md"}
                onChange={(event) =>
                  set(
                    ["ai", "instructions"],
                    event.target.value
                      .split("\n")
                      .map((line) => line.trim())
                      .filter(Boolean),
                  )
                }
              />
            </Field>
          </Group>

          <Group
            title={intl.formatMessage({ id: "b0eg15fc", defaultMessage: "Settings file", description: "Site settings section showing the site's settings file (galley.config.json) as it will be saved." })}
            description={intl.formatMessage({
              id: "ktzax8c6",
              defaultMessage: "What’s saved: only what differs from what was detected. It lives at the root of the site and is published with it.",
              description: "Under the Settings file heading in Site settings.",
            })}
          >
            <div className="app-config-file">
              <div className="app-config-file__head">
                <span className="g-mono">{PRODUCT.configFile}</span>
                {dirty ? (
                  <Badge tone="change">{intl.formatMessage({ id: "v822jvqp", defaultMessage: "Not saved", description: "Badge beside the settings file's name: the form has changes not saved yet." })}</Badge>
                ) : inProof ? (
                  <Badge tone="change">{intl.formatMessage({ id: "ham8t1lu", defaultMessage: "In Proof", description: "Badge beside the settings file's name: its saved change waits in Proof to be published. Proof is a glossary term." })}</Badge>
                ) : config ? null : (
                  <Badge mark={null}>{intl.formatMessage({ id: "nnrkyn4o", defaultMessage: "Not created yet", description: "Badge beside the settings file's name: the site has no settings file yet." })}</Badge>
                )}
              </div>
              <pre className="app-config-file__body" tabIndex={0} aria-label={intl.formatMessage({ id: "wagkwy2x", defaultMessage: "Settings file contents", description: "Screen reader name of the box showing the settings file's JSON." })}>
                {Object.keys(draft).length > 0
                  ? JSON.stringify(draft, null, 2)
                  : intl.formatMessage(
                      {
                        id: "brsrayr2",
                        defaultMessage: "{empty}  — everything comes from what was detected",
                        description: "Shown in place of the settings file's JSON when nothing differs from what was detected. {empty} is an empty JSON object, “{}”, shown as is.",
                      },
                      { empty: "{}" },
                    )}
              </pre>
            </div>
          </Group>

          {model.notes.length > 0 ? (
            <Group title={intl.formatMessage({ id: "fbxwlqq5", defaultMessage: "How this site was read", description: "Site settings section listing notes on how Galley worked out the site's settings." })}>
              <div className="app-notes">
                <ul>
                  {model.notes.map((note) => (
                    <li key={note} className="g-margin-note">
                      <ProofMark kind="stet" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Group>
          ) : null}
        </form>
        {advanced}
      </details>

      {/* The bar lives below the scrolling part, not over it (see .app-screen-frame): no heading ever rests under it. */}
      {foot
        ? createPortal(
            <div className="app-savebar" role="region" aria-label={intl.formatMessage({ id: "jak4tsyh", defaultMessage: "Save the site settings", description: "Screen reader name of the bar at the foot of Site settings with Reset and Save settings." })}>
              <div className="app-savebar__inner">
                <span className="g-hint">
                  {dirty
                    ? intl.formatMessage({ id: "qlp6dfok", defaultMessage: "You have unsaved settings.", description: "In the save bar of Site settings." })
                    : inProof
                      ? intl.formatMessage({ id: "v3ki7clf", defaultMessage: "Saved settings wait in Proof.", description: "In the save bar of Site settings: the saved settings file is a change in Proof, waiting to be published." })
                      : intl.formatMessage({ id: "augsieja", defaultMessage: "Everything is saved.", description: "In the save bar of Site settings." })}
                </span>
                <Button
                  variant="quiet"
                  disabled={!dirty || saving}
                  onClick={() => {
                    setDraft(initial);
                    setPortText(initial.dev?.port?.toString() ?? "");
                    setPortInvalid(false);
                  }}
                >
                  {intl.formatMessage({ id: "lcmrcsd1", defaultMessage: "Reset", description: "Button in the save bar of Site settings: forget the unsaved changes." })}
                </Button>
                <Button type="submit" form={SETTINGS_FORM} variant="secondary" disabled={!dirty || portInvalid} busy={saving} busyLabel={savingLabel}>
                  {intl.formatMessage({ id: "qgjgg20c", defaultMessage: "Save settings", description: "Button in the save bar of Site settings." })}
                </Button>
              </div>
            </div>,
            foot,
          )
        : null}
    </>
  );
}

/** /sites/:siteId/settings — overrides on top of detection, written to the site's settings file. */
export function SiteSettingsScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const title = intl.formatMessage({ id: "l2mvkxmg", defaultMessage: "Site settings", description: "Name of the screen with one site's settings, worked out from the site and saved to its settings file. Breadcrumb, window title and heading." });
  useTopBar({ crumbs: [{ label: title }] });
  const detail = useSite((s) => s.detail);
  const config = useQuery(keys.config(siteId), () => api("GET /api/sites/:siteId/config", { params: { siteId } }));
  useScrollToHash(Boolean(config.data));
  const [detecting, setDetecting] = useState(false);
  const [foot, setFoot] = useState<HTMLDivElement | null>(null);

  const detect = async () => {
    setDetecting(true);
    try {
      const model = await api("POST /api/sites/:siteId/refresh", { params: { siteId } });
      await useSite.getState().refresh();
      invalidate(keys.site(siteId));
      notify({
        tone: "success",
        title: intl.formatMessage({ id: "x2wnoaoh", defaultMessage: "Site read again", description: "Toast title after Detect again in Site settings: Galley looked through the site's files again." }),
        body: intl.formatMessage(
          {
            id: "igza3m5g",
            defaultMessage: "Found {collections, plural, one {# collection} other {# collections}} with {pages, plural, one {# page} other {# pages}}.",
            description: "Toast after Detect again in Site settings. A collection is a kind of content (pages, posts, products).",
          },
          { collections: model.collections.length, pages: model.collections.reduce((sum, c) => sum + (c.kind === "entries" ? c.count : 0), 0) },
        ),
      });
    } catch (caught) {
      notify({
        tone: "danger",
        title: intl.formatMessage({ id: "kl69rcok", defaultMessage: "Couldn’t read the site again", description: "Toast title when Detect again in Site settings fails." }),
        body: errorShape(caught).message,
        detail: errorShape(caught).detail,
      });
    } finally {
      setDetecting(false);
    }
  };

  return (
    <div className="app-screen-frame">
      <div className="app-screen">
        <div className="app-screen__inner">
          <PageHeader
            title={title}
            description={intl.formatMessage({
              id: "f4xyst78",
              defaultMessage: "Everything here was worked out from the site itself. Change only what needs correcting; empty fields keep the detected value shown in gray.",
              description: "Under the Site settings heading.",
            })}
            actions={
              <Button
                variant="secondary"
                icon="refresh"
                busy={detecting}
                busyLabel={intl.formatMessage({ id: "xaicws1e", defaultMessage: "Reading the site", description: "The Detect again button in Site settings while Galley reads the site's files." })}
                onClick={() => void detect()}
              >
                {intl.formatMessage({ id: "gk592xiu", defaultMessage: "Detect again", description: "Button in Site settings: read the site's files again to work out its settings." })}
              </Button>
            }
          />
          {!detail || config.loading ? (
            <div aria-busy="true">
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} height={120} style={{ marginBlockEnd: "var(--space-6)" }} />
              ))}
            </div>
          ) : config.status === "error" && !config.data ? (
            <ErrorState
              title={intl.formatMessage({ id: "vki8sgam", defaultMessage: "Couldn’t read the site’s settings file", description: "Error in Site settings when the settings file can't be loaded." })}
              error={config.error}
              onRetry={() => void config.refetch()}
            />
          ) : (
            // Older servers send no `detected`; the site's model is the closest stand-in.
            <SettingsForm
              siteId={siteId}
              model={config.data?.detected ?? detail.model}
              config={config.data?.config ?? null}
              hash={config.data?.hash ?? null}
              foot={foot}
              advanced={
                // Saved as it changes, outside the settings file: keys never go into the site.
                <>
                  <ConnectionsSection siteId={siteId} />
                  <div className="app-settings__sections">
                    <SitePluginsSummary siteId={siteId} />
                  </div>
                </>
              }
            />
          )}
        </div>
      </div>
      <div className="app-screen-frame__foot" ref={setFoot} />
    </div>
  );
}
