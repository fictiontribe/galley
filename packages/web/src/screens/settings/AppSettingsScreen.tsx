import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useIntl, type IntlShape } from "react-intl";
import type { Effort, SecretName, SecretStatus, Settings, SettingsPatch, UsageSummary, UsageTotals } from "@galley/core/types";
import { Link, useNavigate } from "react-router-dom";
import { useTopBar } from "@/app/chrome";
import { chooseTheme, followSettingsTheme } from "@/app/theme";
import { THEME_OPTIONS, themeKeeper, type ThemeSetting } from "@/lib/theme";
import { useScrollToHash } from "@/lib/hashScroll";
import { signOut } from "@/lib/auth";
import { useHostedInstall, useMeta } from "@/lib/stores/meta";
import { useAccount } from "@/lib/may";
import { api, errorShape } from "@/lib/api";
import { formatUsdAsCredits, usdToCredits, useManagedAi } from "@/lib/credits";
import { compactNumber, dateText, listPrice, money, numberText } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { getQueryState, setQueryData, useQuery } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { useUi } from "@/lib/stores/ui";
import { keys } from "@/lib/sync";
import { Badge, Button, ErrorState, Field, Input, PageHeader, ProofMark, SegmentedControl, Select, Skeleton, buttonClass, cx } from "@/ui";
import { PreviewsSection } from "./PreviewsSection";
import { useSavedMark } from "./SavedMark";
import { refreshThemes, useServerThemes, useThemeList } from "@/app/look";
import { ThemeField } from "@/features/themes/ThemeField";
import { VideoSettingsSection } from "@/features/media/video/VideoSettingsSection";
import { InstallLanguageSection, LanguageSection } from "@/features/language/LanguageField";
import { imageModelFacts, modelOptionLabel } from "@/features/media/video/cost";

const SECTIONS = [
  { id: "assistant", label: /* i18n: App settings: link to the Assistant section, in the list of sections beside the screen. Keep it short. */ message({ id: "o6dl77g2", defaultMessage: "Assistant" }) },
  { id: "images", label: /* i18n: App settings: link to the Images section (making images), in the list of sections. Keep it short. */ message({ id: "suoo7lzm", defaultMessage: "Images" }) },
  { id: "videos", label: /* i18n: App settings: link to the Videos section (making videos), in the list of sections. Keep it short. */ message({ id: "qv3m7er6", defaultMessage: "Videos" }) },
  { id: "search-data", label: /* i18n: App settings: link to the Search data section, in the list of sections. Search data is a glossary term. Keep it short. */ message({ id: "bc21fmdf", defaultMessage: "Search data" }) },
  { id: "you", label: /* i18n: App settings: link to the You section (the name versions are published under), in the list of sections. Keep it short. */ message({ id: "f390gjsh", defaultMessage: "You" }) },
  { id: "appearance", label: /* i18n: App settings: link to the Theme and appearance section (this app's colors, light or dark), in the list of sections. Keep it short. */ message({ id: "gm3scsb5", defaultMessage: "Theme and appearance" }) },
  { id: "language", label: /* i18n: App settings: link to the Language section (the language this app is shown in), in the list of sections. Keep it short. */ message({ id: "uyirppyo", defaultMessage: "Language" }) },
  { id: "previews", label: /* i18n: App settings: link to the Previews section, in the list of sections. Preview is a glossary term. Keep it short. */ message({ id: "hdo5d9pq", defaultMessage: "Previews" }) },
  { id: "usage", label: /* i18n: App settings: link to the Usage section (what AI has used or cost), in the list of sections. Usage is a glossary term. Keep it short. */ message({ id: "xzgte47p", defaultMessage: "Usage" }) },
] as const;

/** Shown first in the list of sections when AI is paid for with Galley AI credits. */
const CREDITS_SECTION = { id: "credits", label: /* i18n: App settings: link to the AI credits section, in the list of sections. Keep it short. */ message({ id: "oihyzqzm", defaultMessage: "AI credits" }) } as const;

/**
 * Where keys and generated work are kept: this computer, or — on a hosted
 * install — the server it runs on. Messages say it with a select on this value.
 */
type Place = "server" | "computer";

function usePlace(): Place {
  return useHostedInstall() ? "server" : "computer";
}

const EFFORTS: Array<{ value: Effort; label: Descriptor; title: Descriptor }> = [
  {
    value: "low",
    // i18n: App settings › Assistant: one of four effort choices in a row of buttons; how much the assistant reads and thinks before it edits. Keep it short.
    label: message({ id: "pbqo1pjf", defaultMessage: "Quick" }),
    // i18n: App settings › Assistant: what the Quick effort choice means, under the row of choices.
    title: message({ id: "k2jci50v", defaultMessage: "Fastest, cheapest; fine for small text changes" }),
  },
  {
    value: "medium",
    // i18n: App settings › Assistant: one of four effort choices in a row of buttons, between Quick and Thorough. Keep it short.
    label: message({ id: "zfd4llge", defaultMessage: "Balanced" }),
    // i18n: App settings › Assistant: what the Balanced effort choice means, under the row of choices.
    title: message({ id: "g8r2mv2r", defaultMessage: "Good for most requests" }),
  },
  {
    value: "high",
    // i18n: App settings › Assistant: one of four effort choices in a row of buttons. Keep it short.
    label: message({ id: "zqt3cltu", defaultMessage: "Thorough" }),
    // i18n: App settings › Assistant: what the Thorough effort choice means, under the row of choices.
    title: message({ id: "orfuw4oy", defaultMessage: "Reads more before editing" }),
  },
  {
    value: "xhigh",
    // i18n: App settings › Assistant: the last of four effort choices in a row of buttons, more than Thorough. Keep it short.
    label: message({ id: "tftcaztw", defaultMessage: "Most thorough" }),
    // i18n: App settings › Assistant: what the Most thorough effort choice means, under the row of choices.
    title: message({ id: "dpjv6rkk", defaultMessage: "Best for large or tricky changes; slowest" }),
  },
];

/** A key's name over its row, and its field's name for screen readers (whole, so each language says it its own way). */
const SECRET_LABEL: Record<SecretName, { name: Descriptor; field: Descriptor }> = {
  anthropic: {
    // i18n: App settings › Assistant: name of the key the assistant uses, over its row. API is kept as is.
    name: message({ id: "zl4bcpl2", defaultMessage: "Assistant API key" }),
    // i18n: App settings › Assistant: screen reader name of the field for a new assistant key. API is kept as is, written as your language usually writes it.
    field: message({ id: "bv8u9xrm", defaultMessage: "New assistant api key" }),
  },
  openai: {
    // i18n: App settings › Images: name of the OpenAI key, over its row. OpenAI is a company name.
    name: message({ id: "w57molaa", defaultMessage: "OpenAI API key" }),
    // i18n: App settings › Images: screen reader name of the field for a new OpenAI key. OpenAI is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "zcdjjb7b", defaultMessage: "New openai api key" }),
  },
  google: {
    // i18n: App settings › Images: name of the Google key, over its row. Google is a company name.
    name: message({ id: "l2fd1ubx", defaultMessage: "Google API key" }),
    // i18n: App settings › Images: screen reader name of the field for a new Google key. Google is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "a57j5ahy", defaultMessage: "New google api key" }),
  },
  cloudflare: {
    // i18n: App settings: name of the Cloudflare key, over its row. Cloudflare is a company name and a host.
    name: message({ id: "a2f84jq5", defaultMessage: "Cloudflare access key" }),
    // i18n: App settings: screen reader name of the field for a new Cloudflare key. Cloudflare is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "ux8wmz9q", defaultMessage: "New cloudflare access key" }),
  },
  vercel: {
    // i18n: App settings: name of the Vercel key, over its row. Vercel is a company name and a host.
    name: message({ id: "tt8l5o1r", defaultMessage: "Vercel access key" }),
    // i18n: App settings: screen reader name of the field for a new Vercel key. Vercel is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "ri279u0k", defaultMessage: "New vercel access key" }),
  },
  fly: {
    // i18n: App settings: name of the Fly.io key, over its row. Fly.io is a company name.
    name: message({ id: "y8xfvqzf", defaultMessage: "Fly.io access key" }),
    // i18n: App settings: screen reader name of the field for a new Fly.io key. Fly.io is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "zwiuxfxf", defaultMessage: "New fly.io access key" }),
  },
  gcp: {
    // i18n: App settings: name of the Google Cloud key file, over its row. Google Cloud is a product name.
    name: message({ id: "l2657fi2", defaultMessage: "Google Cloud key file" }),
    // i18n: App settings: screen reader name of the field for a new Google Cloud key file. Google Cloud is a product name: write it as the product does, whatever the case of the English.
    field: message({ id: "p03fjs46", defaultMessage: "New google cloud key file" }),
  },
  search_data: {
    // i18n: App settings › Search data: name of the search data key, over its row. Search data is a glossary term.
    name: message({ id: "mz5qxkz2", defaultMessage: "Search data" }),
    // i18n: App settings › Search data: screen reader name of the field for a new search data key (the key for the search data service), shown as “New search data”.
    field: message({ id: "w8uzvx6p", defaultMessage: "New search data" }),
  },
};

async function patchSettings(patch: SettingsPatch): Promise<Settings> {
  const settings = await api("PATCH /api/settings", { body: patch });
  setQueryData(keys.settings(), settings);
  return settings;
}

function updateSecretInCache(status: SecretStatus): void {
  const current = getQueryState<Settings>(keys.settings()).data;
  if (!current) return;
  setQueryData(keys.settings(), { ...current, secrets: current.secrets.map((secret) => (secret.name === status.name ? status : secret)) });
}

/** Rich-text tag for a value in code type inside a message: `<mono>{hint}</mono>`. */
function mono(chunks: ReactNode[]) {
  return <span className="g-mono">{chunks}</span>;
}

function SettingsSection({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="app-settings__section" id={id} aria-labelledby={`${id}-title`}>
      <header className="app-settings__section-head">
        <h2 className="app-section__title" id={`${id}-title`}>
          {title}
        </h2>
        {description ? <p className="app-settings__section-text">{description}</p> : null}
      </header>
      <div className="app-settings__section-body">{children}</div>
    </section>
  );
}

/** One secret: masked status, and — unless the environment provides it — set / replace / remove. */
function SecretRow({ secret, hint }: { secret: SecretStatus; hint?: string }) {
  const intl = useIntl();
  const place = usePlace();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) {
      // i18n: App settings: error under a key's field when Save key is pressed with the field empty.
      setError(intl.formatMessage({ id: "g5lvz5nj", defaultMessage: "Paste the key first." }));
      return;
    }
    setBusy("save");
    setError(null);
    try {
      updateSecretInCache(await api("PUT /api/secrets/:name", { params: { name: secret.name }, body: { value: value.trim() } }));
      setValue("");
      setEditing(false);
      notify({
        tone: "success",
        // i18n: App settings: toast title after an API key is saved.
        title: intl.formatMessage({ id: "eu0l5et9", defaultMessage: "Key saved" }),
        /* i18n: App settings: toast after an API key is saved, saying where it is kept. {place} is “server” on a hosted
           editor (kept on the server the editor runs on) and “computer” otherwise (kept on this computer). */
        body: intl.formatMessage({ id: "ipifojwd", defaultMessage: "It’s stored {place, select, server {on the server} other {on this computer}} only." }, { place }),
      });
    } catch (caught) {
      setError(errorShape(caught).message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("remove");
    try {
      updateSecretInCache(await api("PUT /api/secrets/:name", { params: { name: secret.name }, body: { value: null } }));
      notify({
        tone: "neutral",
        // i18n: App settings: toast title after an API key is removed.
        title: intl.formatMessage({ id: "n5corrwb", defaultMessage: "Key removed" }),
      });
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: App settings: toast title when removing an API key fails; the body is the server's reason.
        title: intl.formatMessage({ id: "ttk1asid", defaultMessage: "Couldn’t remove the key" }),
        body: errorShape(caught).message,
      });
    } finally {
      setBusy(null);
    }
  };

  const status = secret.configured ? (
    <span className="app-secret__status">
      <ProofMark kind="reg" className="app-secret__ok" />
      <span>
        {secret.source === "env"
          ? intl.formatMessage(
              /* i18n: App settings: status of an API key that is set. {hint} is the key's last four characters, in code type. The key
                 was given when the app was started (an environment variable), so it can't be changed here. */
              { id: "lg00i4js", defaultMessage: "Connected · key ending <mono>{hint}</mono> · set when the app was started" },
              { hint: secret.hint ?? "····", mono },
            )
          : intl.formatMessage(
              /* i18n: App settings: status of an API key that is set. {hint} is the key's last four characters, in code type.
                 {place} is “server” on a hosted editor (kept on the server the editor runs on) and “computer” otherwise. */
              { id: "czz5a2bp", defaultMessage: "Connected · key ending <mono>{hint}</mono> · stored {place, select, server {on the server} other {on this computer}}" },
              { hint: secret.hint ?? "····", place, mono },
            )}
      </span>
    </span>
  ) : (
    <span className="app-secret__status g-faint">{/* i18n: App settings: status of an API key that isn't set. */ intl.formatMessage({ id: "z3iz9nm4", defaultMessage: "Not connected" })}</span>
  );

  return (
    <div className="app-secret">
      <div className="app-secret__row">
        <div className="app-secret__text">
          <span className="g-label">{intl.formatMessage(SECRET_LABEL[secret.name].name)}</span>
          {status}
        </div>
        {secret.source === "env" ? (
          <Badge mark={null}>{/* i18n: App settings: badge on an API key that can't be changed here (it was given when the app was started). Keep it short. */ intl.formatMessage({ id: "mdp6htvs", defaultMessage: "Read-only" })}</Badge>
        ) : editing ? null : (
          <div className="app-secret__actions">
            {secret.configured ? (
              <Button
                size="sm"
                variant="danger-quiet"
                busy={busy === "remove"}
                // i18n: App settings: the Remove button while an API key is being removed.
                busyLabel={intl.formatMessage({ id: "hrvsqm1m", defaultMessage: "Removing" })}
                onClick={() => void remove()}
              >
                {/* i18n: App settings: button that removes an API key. Keep it short. */ intl.formatMessage({ id: "ibipvnuc", defaultMessage: "Remove" })}
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" icon="key" onClick={() => setEditing(true)}>
              {secret.configured
                ? /* i18n: App settings: button that opens a field to paste a new API key in place of the one set. Keep it short. */ intl.formatMessage({ id: "u49qv7i0", defaultMessage: "Replace…" })
                : /* i18n: App settings: button that opens a field to paste an API key. Keep it short. */ intl.formatMessage({ id: "xmpbv5l7", defaultMessage: "Add key…" })}
            </Button>
          </div>
        )}
      </div>
      {secret.source === "env" ? (
        <p className="g-hint">
          {/* i18n: App settings: under an API key given when the app was started (an environment variable). */ intl.formatMessage({
            id: "ayv26634",
            defaultMessage: "This key comes from the environment the app was started in, so it can’t be changed here. Change it there and restart the app.",
          })}
        </p>
      ) : null}
      {editing ? (
        <form className="app-secret__form" onSubmit={save}>
          <Field label={intl.formatMessage(SECRET_LABEL[secret.name].field)} hideLabel error={error ?? undefined} hint={hint}>
            <Input
              type="password"
              mono
              autoComplete="off"
              spellCheck={false}
              // i18n: App settings: placeholder of the empty field for an API key.
              placeholder={intl.formatMessage({ id: "mrc0w3g4", defaultMessage: "Paste the key" })}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              data-autofocus
              autoFocus
            />
          </Field>
          <div className="app-secret__actions">
            <Button size="sm" variant="quiet" onClick={() => { setEditing(false); setValue(""); setError(null); }}>
              {/* i18n: App settings: button that closes an API key's field without saving. Keep it short. */ intl.formatMessage({ id: "x8s8m7sm", defaultMessage: "Cancel" })}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              type="submit"
              busy={busy === "save"}
              // i18n: App settings: the Save key button while an API key is being saved.
              busyLabel={intl.formatMessage({ id: "tkc5pru8", defaultMessage: "Saving" })}
            >
              {/* i18n: App settings: button that saves the API key pasted in the field. Keep it short. */ intl.formatMessage({ id: "fohr7c9c", defaultMessage: "Save key" })}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function formatRenewDate(iso: string): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return iso;
  return dateText(date, { day: "numeric", month: "long", year: "numeric" });
}

function AiCreditsSection() {
  const intl = useIntl();
  const { managed, disabled, manageUrl } = useManagedAi();
  const credits = useQuery(["ai", "credits"], () => api("GET /api/ai/credits"), { enabled: managed && !disabled });

  if (!managed) return null;
  const effectiveDisabled = disabled || Boolean(credits.data?.disabled);
  const linkUrl = credits.data?.manageUrl ?? manageUrl;
  const balance = credits.data?.balance ?? null;

  return (
    <SettingsSection
      id="credits"
      // i18n: App settings section heading: the Galley AI credits that pay for AI on Galley Cloud.
      title={intl.formatMessage({ id: "zo6qy9kq", defaultMessage: "AI credits" })}
      description={
        effectiveDisabled
          ? /* i18n: Under the AI credits heading in App settings, when a workspace manager has switched AI off. */ intl.formatMessage({
              id: "wesdeo3z",
              defaultMessage: "AI features are currently switched off for this site.",
            })
          : /* i18n: Under the AI credits heading in App settings. Galley Cloud is a product name: keep it in English. */ intl.formatMessage({
              id: "gdbpmu16",
              defaultMessage: "Included with your Galley Cloud plan and shared across assistant, image, and video tools.",
            })
      }
    >
      {effectiveDisabled ? (
        <div className="app-secret" role="status">
          <div className="app-secret__row">
            <div className="app-secret__text">
              <span className="g-label">{/* i18n: App settings › AI credits: heading of the row shown while AI is switched off. */ intl.formatMessage({ id: "e0qaehzd", defaultMessage: "AI is switched off for this site" })}</span>
              <span className="app-secret__status">
                <ProofMark kind="stet" className="g-faint" />
                <span>
                  {/* i18n: App settings › AI credits, while AI is switched off. Workspace manager is a glossary term (a Galley Cloud workspace owner or admin); Galley Cloud is a product name. */ intl.formatMessage({
                    id: "rnh4uiji",
                    defaultMessage: "A workspace manager can turn AI back on in Galley Cloud.",
                  })}
                </span>
              </span>
            </div>
            {linkUrl ? (
              <a className={buttonClass("secondary", "sm")} href={linkUrl} target="_blank" rel="noopener noreferrer">
                {/* i18n: App settings › AI credits: link styled as a button that opens Galley Cloud in a new tab. Galley Cloud is a product name. Keep it short. */ intl.formatMessage({ id: "r76gc0fr", defaultMessage: "Open Galley Cloud" })}
              </a>
            ) : null}
          </div>
        </div>
      ) : credits.loading && !credits.data ? (
        <Skeleton height={110} />
      ) : balance ? (
        <>
          {balance.state === "paused" ? (
            <p className="g-margin-note" role="alert">
              <ProofMark kind="bang" />
              <span>
                {/* i18n: App settings › AI credits: alert when this period's credits are all used. */ intl.formatMessage({
                  id: "fe2v73bb",
                  defaultMessage: "Your AI credits for this period are used up, so AI is paused until credits renew or more are added.",
                })}
                {linkUrl ? (
                  <>
                    {" "}
                    <a className="g-link" href={linkUrl} target="_blank" rel="noopener noreferrer">
                      {/* i18n: App settings › AI credits: link after the credits-used-up alert, opens Galley Cloud in a new tab. Galley Cloud is a product name. */ intl.formatMessage({ id: "c8a90fvu", defaultMessage: "Add credits in Galley Cloud" })}
                    </a>
                  </>
                ) : null}
              </span>
            </p>
          ) : balance.state === "warn80" ? (
            <p className="g-margin-note" role="status">
              <ProofMark kind="bang" />
              <span>
                {/* i18n: App settings › AI credits: warning when most of this period's credits are used. */ intl.formatMessage({ id: "hfu4s12f", defaultMessage: "You’ve used 80% or more of this period’s AI credits." })}
                {linkUrl ? (
                  <>
                    {" "}
                    <a className="g-link" href={linkUrl} target="_blank" rel="noopener noreferrer">
                      {/* i18n: App settings › AI credits: link after the 80% warning, opens Galley Cloud in a new tab. Galley Cloud is a product name. */ intl.formatMessage({ id: "crfy8n6w", defaultMessage: "Manage credits in Galley Cloud" })}
                    </a>
                  </>
                ) : null}
              </span>
            </p>
          ) : null}
          <div className="app-usage__totals">
            <div className="app-usage__total">
              <span className="g-eyebrow">{/* i18n: App settings › AI credits: small label over the number of credits left. Keep it short. */ intl.formatMessage({ id: "y3tfj02r", defaultMessage: "Left" })}</span>
              <span className="app-usage__cost">{numberText(balance.leftCredits)}</span>
              <span className="app-usage__sub">
                {intl.formatMessage(
                  // i18n: App settings › AI credits: under the credits left, about how many ordinary edits by the assistant they pay for. “~” means about.
                  { id: "ectvnlt4", defaultMessage: "~{count, plural, one {# typical change} other {# typical changes}} left" },
                  { count: balance.changesLeft },
                )}
              </span>
            </div>
            <div className="app-usage__total">
              <span className="g-eyebrow">{/* i18n: App settings › AI credits: small label over the number of credits used. Keep it short. */ intl.formatMessage({ id: "cx12julx", defaultMessage: "Used" })}</span>
              <span className="app-usage__cost">{numberText(balance.usedCredits)}</span>
              <span className="app-usage__sub">{/* i18n: App settings › AI credits: under the credits used: in the current billing period. Keep it short. */ intl.formatMessage({ id: "gjbw19kn", defaultMessage: "this period" })}</span>
            </div>
            <div className="app-usage__total">
              <span className="g-eyebrow">{/* i18n: App settings › AI credits: small label over the number of credits the plan includes. Keep it short. */ intl.formatMessage({ id: "wn7ro3bw", defaultMessage: "Included" })}</span>
              <span className="app-usage__cost">{numberText(balance.includedCredits)}</span>
              <span className="app-usage__sub">{/* i18n: App settings › AI credits: under the credits included: they come with the Galley Cloud plan. Keep it short. */ intl.formatMessage({ id: "c4b8ea0t", defaultMessage: "with your plan" })}</span>
            </div>
            <div className="app-usage__total">
              <span className="g-eyebrow">{/* i18n: App settings › AI credits: small label over the number of credits bought on top of the plan. Keep it short. */ intl.formatMessage({ id: "uk3glzwg", defaultMessage: "Top-up" })}</span>
              <span className="app-usage__cost">{numberText(balance.topUpCredits)}</span>
              <span className="app-usage__sub">{/* i18n: App settings › AI credits: under the top-up number: credits bought on top of the plan. Keep it short. */ intl.formatMessage({ id: "fg6wa6c8", defaultMessage: "added credits" })}</span>
            </div>
          </div>
          <div className="app-secret__row">
            <span className="g-hint" style={{ flex: 1 }}>
              {balance.renewsAt
                ? intl.formatMessage(
                    // i18n: App settings › AI credits: when the credits start again. {date} is a date, such as “7 December 2026”.
                    { id: "qfvaw908", defaultMessage: "Renews on {date}." },
                    { date: formatRenewDate(balance.renewsAt) },
                  )
                : /* i18n: App settings › AI credits: trial credits are given once and don't come back each period. */ intl.formatMessage({ id: "oaavj52n", defaultMessage: "Trial credits don’t renew." })}
              {balance.siteLimit
                ? ` ${intl.formatMessage(
                    /* i18n: App settings › AI credits: how much of this site's own credit limit is used. {used} is a number
                       of Galley AI credits, already formatted; {limit} is the limit, a number of credits. */
                    { id: "s7m3v3la", defaultMessage: "Site limit: {used} of {limit, plural, one {# credit} other {# credits}} used." },
                    { used: numberText(balance.siteLimit.usedCredits), limit: balance.siteLimit.limitCredits },
                  )}`
                : ""}
            </span>
            {linkUrl ? (
              <a className={buttonClass("secondary", "sm")} href={linkUrl} target="_blank" rel="noopener noreferrer">
                {/* i18n: App settings › AI credits: link styled as a button that opens Galley Cloud's credits and AI page in a new tab. Keep it short. */ intl.formatMessage({ id: "k157xozj", defaultMessage: "Manage credits & AI" })}
              </a>
            ) : null}
          </div>
        </>
      ) : (
        <div className="app-secret">
          <div className="app-secret__row">
            <div className="app-secret__text">
              <span className="g-label">{/* i18n: App settings › AI credits: name of the row about the credits. Galley AI credits is a product name: keep “Galley”. */ intl.formatMessage({ id: "ceqatphg", defaultMessage: "Galley AI credits" })}</span>
              <span className="app-secret__status">
                <ProofMark kind="reg" className="app-secret__ok" />
                <span>{/* i18n: App settings › AI credits: the credits come with the Galley Cloud workspace. Galley Cloud is a product name. */ intl.formatMessage({ id: "w8yndcdm", defaultMessage: "Included with your Galley Cloud workspace." })}</span>
              </span>
            </div>
            {linkUrl ? (
              <a className={buttonClass("secondary", "sm")} href={linkUrl} target="_blank" rel="noopener noreferrer">
                {/* i18n: App settings › AI credits: link styled as a button that opens Galley Cloud in a new tab. Galley Cloud is a product name. Keep it short. */ intl.formatMessage({ id: "n7epcmc9", defaultMessage: "Manage in Galley Cloud" })}
              </a>
            ) : null}
          </div>
        </div>
      )}
    </SettingsSection>
  );
}

function AssistantSection({ settings }: { settings: Settings }) {
  const intl = useIntl();
  const place = usePlace();
  const { managed, creditMillicents, disabled: aiDisabled } = useManagedAi();
  const [saving, setSaving] = useState<string | null>(null);
  const [modelMark, modelSaved] = useSavedMark();
  const [limitMark, limitSaved] = useSavedMark();
  const [effortMark, effortSaved] = useSavedMark();
  const anthropic = settings.secrets.find((secret) => secret.name === "anthropic");
  const [serviceMark, serviceSaved] = useSavedMark();
  // The built-in service, and each other one whose key is there. Without one of those there is no choice to show.
  const services = settings.ai.providers.filter((provider, index) => index === 0 || provider.configured).map((provider) => ({ value: provider.id, label: provider.label }));
  /* i18n: App settings › Assistant: name of the setting for which AI company's models the assistant runs on, over a row of
     choices such as Anthropic and Gemini (and their name for screen readers). Keep it short. */
  const serviceLabel = intl.formatMessage({ id: "ft7y5hxr", defaultMessage: "Service" });
  /* i18n: App settings › Assistant: name of the setting for how much the assistant reads and thinks before it edits, over
     a row of four choices (and their name for screen readers). Keep it short. */
  const effortLabel = intl.formatMessage({ id: "qioniwr2", defaultMessage: "Effort" });
  const efforts = EFFORTS.map((effort) => ({ value: effort.value, label: intl.formatMessage(effort.label), title: intl.formatMessage(effort.title) }));
  const set = async (patch: SettingsPatch, what: string, saved: () => void) => {
    setSaving(what);
    try {
      await patchSettings(patch);
      saved();
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: App settings › Assistant: toast title when the model or effort chosen fails to save; the body is the server's reason.
        title: intl.formatMessage({ id: "nbrh947j", defaultMessage: "Couldn’t save the setting" }),
        body: errorShape(caught).message,
      });
    } finally {
      setSaving(null);
    }
  };
  return (
    <SettingsSection
      id="assistant"
      // i18n: App settings section heading: the AI assistant's key, model and effort. The assistant is a glossary term.
      title={intl.formatMessage({ id: "hxkwfnuj", defaultMessage: "Assistant" })}
      description={
        managed
          ? aiDisabled
            ? /* i18n: Under an App settings heading (Assistant, Search data), when a workspace manager has switched it off. */ intl.formatMessage({ id: "vt8mejqi", defaultMessage: "Switched off for this site." })
            : /* i18n: Under the Assistant heading in App settings, when AI is paid for with credits. Galley AI credits is a product name: keep “Galley”. */ intl.formatMessage({
                id: "bn2rrk74",
                defaultMessage: "Included with your Galley AI credits.",
              })
          : intl.formatMessage(
              /* i18n: Under the Assistant heading in App settings. {place} is “server” on a hosted editor (the key is kept on the
                 server the editor runs on) and “computer” otherwise (kept on this computer). */
              { id: "lrmhgeoq", defaultMessage: "Connect the assistant with your own API key. It’s stored {place, select, server {on the server} other {on this computer}} and never sent to the browser." },
              { place },
            )
      }
    >
      {managed ? (
        <div className="app-secret">
          <div className="app-secret__row">
            <div className="app-secret__text">
              <span className="g-label">{/* i18n: App settings › Assistant: name of the row saying whether the assistant may be used, when AI is paid for with credits. */ intl.formatMessage({ id: "xsnxic5j", defaultMessage: "Assistant access" })}</span>
              <span className="app-secret__status">
                <ProofMark kind={aiDisabled ? "stet" : "reg"} className={aiDisabled ? "g-faint" : "app-secret__ok"} />
                <span>
                  {aiDisabled
                    ? /* i18n: App settings › Assistant: status when a workspace manager has switched AI off. */ intl.formatMessage({ id: "rflrawbi", defaultMessage: "Switched off for this site" })
                    : /* i18n: App settings › Assistant: status when the assistant is paid for with credits. Galley AI credits is a product name: keep “Galley”. */ intl.formatMessage({
                        id: "ubhwiec6",
                        defaultMessage: "Included with your Galley AI credits",
                      })}
                </span>
              </span>
            </div>
          </div>
        </div>
      ) : anthropic ? (
        <SecretRow
          secret={anthropic}
          // i18n: App settings › Assistant: hint under the field for the assistant's key. Anthropic is a company name; “API keys” is the name of a page in its console.
          hint={intl.formatMessage({ id: "r90qj082", defaultMessage: "Find it in your Anthropic console under API keys" })}
        />
      ) : null}
      {services.length > 1 ? (
        <Field
          label={serviceLabel}
          group
          aside={serviceMark}
          hint={
            managed
              ? intl.formatMessage({ id: "nxuhbekr", defaultMessage: "Translation and search descriptions always use Anthropic." })
              : /* i18n: App settings › Assistant: hint under the choice of service the assistant runs on. Anthropic is a company name. */ intl.formatMessage({
                  id: "l1cuscxf",
                  defaultMessage: "The assistant runs on one service at a time, billed to that service’s key. Translation and search descriptions always use Anthropic.",
                })
          }
        >
          <SegmentedControl label={serviceLabel} options={services} value={settings.ai.provider} onChange={(provider) => void set({ ai: { provider } }, "service", serviceSaved)} />
        </Field>
      ) : null}
      <fieldset className="app-fieldset app-models" aria-busy={saving === "model"} aria-describedby="model-prices">
        <legend className="g-label">
          {/* i18n: App settings › Assistant: heading over the choice of AI model the assistant uses. Keep it short. */ intl.formatMessage({ id: "dvme2qah", defaultMessage: "Model" })}
          {modelMark}
        </legend>
        {settings.ai.models.map((model) => {
          const checked = model.id === settings.ai.model;
          return (
            <label key={model.id} className={cx("app-model", checked && "app-model--checked")}>
              <input type="radio" name="model" className="app-model__radio" checked={checked} onChange={() => void set({ ai: { model: model.id } }, "model", modelSaved)} />
              <span className="app-model__text">
                <span className="app-model__name">{model.label}</span>
                <span className="app-model__blurb">{model.blurb}</span>
              </span>
              <span className="app-model__price">
                {managed
                  ? intl.formatMessage(
                      /* i18n: App settings › Assistant: beside a model, what it costs per million tokens (see the hint below the
                         list) for what it reads and what it writes. {input} and {output} are numbers of Galley AI credits, already
                         formatted; {inputCount} and {outputCount} are the same numbers, for the plurals. */
                      { id: "kde7qfan", defaultMessage: "{inputCount, plural, other {{input} credits}} to read · {outputCount, plural, other {{output} credits}} to write" },
                      {
                        input: numberText(usdToCredits(model.inputPrice, creditMillicents)),
                        inputCount: usdToCredits(model.inputPrice, creditMillicents),
                        output: numberText(usdToCredits(model.outputPrice, creditMillicents)),
                        outputCount: usdToCredits(model.outputPrice, creditMillicents),
                      },
                    )
                  : intl.formatMessage(
                      /* i18n: App settings › Assistant: beside a model, its price per million tokens (see the hint below the list) for
                         what it reads and what it writes. {input} and {output} are prices in US dollars, such as “$4” and “$0.10”. */
                      { id: "cokvp7s9", defaultMessage: "{input} to read · {output} to write" },
                      { input: listPrice(model.inputPrice), output: listPrice(model.outputPrice) },
                    )}
              </span>
            </label>
          );
        })}
      </fieldset>
      <p className="g-hint" id="model-prices">
        {managed
          ? /* i18n: App settings › Assistant: under the list of models, how their prices are shown. Galley AI credits is a product name; a token is the unit AI services count text in. */ intl.formatMessage({
              id: "v1d3l6nq",
              defaultMessage: "Shown in Galley AI credits per million tokens for what the assistant reads and what it writes.",
            })
          : /* i18n: App settings › Assistant: under the list of models, how their prices are shown. A token is the unit AI services count text in. */ intl.formatMessage({
              id: "kk9cbmbr",
              defaultMessage: "Prices are in US dollars per million tokens — the units the AI service bills in — for what the assistant reads and what it writes.",
            })}
      </p>
      <Field
        label={/* i18n: Assistant setting in megabytes. */ intl.formatMessage({ id: "xys4iw13", defaultMessage: "Maximum size per attachment (MB)" })}
        hint={/* i18n: Assistant file limits for a single message. */ intl.formatMessage({ id: "uvqcx4oj", defaultMessage: "Choose 1 to 25 MB per file. A message can include up to six files totaling 25 MB." })}
        aside={limitMark}
      >
        <Input type="number" min={1} max={25} required disabled={saving === "limit"}
          key={settings.ai.attachmentLimitMB} defaultValue={settings.ai.attachmentLimitMB ?? 10}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          onBlur={(event) => {
            const input = event.currentTarget;
            const attachmentLimitMB = input.valueAsNumber;
            if (input.reportValidity() && attachmentLimitMB !== (settings.ai.attachmentLimitMB ?? 10)) {
              void set({ ai: { attachmentLimitMB } }, "limit", limitSaved);
            }
            input.value = String(settings.ai.attachmentLimitMB ?? 10);
          }}
        />
      </Field>
      <Field label={effortLabel} group aside={effortMark} hint={efforts.find((effort) => effort.value === settings.ai.effort)?.title}>
        <SegmentedControl label={effortLabel} options={efforts} value={settings.ai.effort} onChange={(effort) => void set({ ai: { effort } }, "effort", effortSaved)} />
      </Field>
    </SettingsSection>
  );
}

/** The built-in generator: labelled placeholder images, no key, always there. */
const PLACEHOLDER_PROVIDER = "mock";
const IMAGE_SECRETS: ReadonlySet<SecretName> = new Set<SecretName>(["openai", "google"]);

function ImagesSection({ settings }: { settings: Settings }) {
  const intl = useIntl();
  const place = usePlace();
  const { managed, creditMillicents, disabled: aiDisabled } = useManagedAi();
  const services = settings.images.providers.filter((p) => p.id !== PLACEHOLDER_PROVIDER);
  // `null` (or the placeholder generator itself) means the built-in placeholders are used.
  const chosen = settings.images.provider && settings.images.provider !== PLACEHOLDER_PROVIDER ? settings.images.provider : "";
  const provider = services.find((candidate) => candidate.id === chosen);
  const [providerMark, providerSaved] = useSavedMark();
  const [modelMark, modelSaved] = useSavedMark();
  const save = (patch: SettingsPatch, saved: () => void) =>
    patchSettings(patch)
      .then(saved)
      .catch((caught: unknown) =>
        notify({
          tone: "danger",
          // i18n: App settings › Images: toast title when the image service or model chosen fails to save; the body is the server's reason.
          title: intl.formatMessage({ id: "xr99a1he", defaultMessage: "Couldn’t save the setting" }),
          body: errorShape(caught).message,
        }),
      );
  const imageSecrets = settings.secrets.filter((secret) => IMAGE_SECRETS.has(secret.name));

  return (
    <SettingsSection
      id="images"
      // i18n: App settings section heading: the service that makes images from a description.
      title={intl.formatMessage({ id: "zhhkeu7c", defaultMessage: "Images" })}
      // i18n: Under the Images heading in App settings. Media is a screen name (glossary term).
      description={intl.formatMessage({
        id: "hazkqask",
        defaultMessage: "Generate images from a description in Media. Without a service, labeled placeholder images are made so layouts can still be tried.",
      })}
    >
      <div className="app-form-row">
        <Field label={/* i18n: App settings › Images: menu of the services that make images. Keep it short. */ intl.formatMessage({ id: "r02tz18u", defaultMessage: "Provider" })} aside={providerMark}>
          <Select
            value={chosen}
            onChange={(id) => void save({ images: id ? { provider: id, model: services.find((p) => p.id === id)?.defaultModel ?? null } : { provider: null, model: null } }, providerSaved)}
            options={[
              {
                value: "",
                // i18n: App settings › Images: choice in the Provider menu: no service, plain labeled placeholder images made here.
                label: intl.formatMessage({ id: "pdy17joz", defaultMessage: "Built-in placeholders" }),
              },
              ...services.map((p) => ({
                value: p.id,
                label: p.configured
                  ? p.label
                  : managed
                    ? aiDisabled
                      ? intl.formatMessage(
                          // i18n: App settings › Images: choice in the Provider menu while AI is switched off. {provider} is the service's name, such as OpenAI.
                          { id: "glv3j3pr", defaultMessage: "{provider} (switched off)" },
                          { provider: p.label },
                        )
                      : p.label
                    : intl.formatMessage(
                        // i18n: App settings › Images: choice in the Provider menu for a service with no API key yet. {provider} is the service's name, such as OpenAI.
                        { id: "qv5qlypo", defaultMessage: "{provider} (no key)" },
                        { provider: p.label },
                      ),
              })),
            ]}
          />
        </Field>
        {provider ? (
          <Field label={/* i18n: App settings › Images: menu of the chosen service's image models. Keep it short. */ intl.formatMessage({ id: "msgvtod2", defaultMessage: "Model" })} aside={modelMark} hint={imageModelFacts(provider, provider.models.find((model) => model.id === (settings.images.model ?? provider.defaultModel))) || undefined}>
            <Select
              value={settings.images.model ?? provider.defaultModel}
              onChange={(model) => void save({ images: { model } }, modelSaved)}
              options={provider.models.map((model) => ({ value: model.id, label: modelOptionLabel(model, managed ? creditMillicents : undefined) }))}
            />
          </Field>
        ) : null}
      </div>
      {provider ? (
        managed ? (
          <p className="app-images-note">
            <ProofMark kind={aiDisabled ? "stet" : "reg"} className={aiDisabled ? "g-faint" : "app-secret__ok"} />
            <span>
              {aiDisabled
                ? /* i18n: App settings › Images: under the chosen service, when a workspace manager has switched AI off. */ intl.formatMessage({ id: "fi5f1dx4", defaultMessage: "Switched off for this site." })
                : /* i18n: App settings › Images: under the chosen service, when images are paid for with credits. Galley AI credits is a product name: keep “Galley”. */ intl.formatMessage({
                    id: "apjdt3bo",
                    defaultMessage: "Included with your Galley AI credits.",
                  })}
            </span>
          </p>
        ) : provider.configured ? (
          IMAGE_SECRETS.has(provider.id as SecretName) ? null : (
            <p className="app-images-note">
              <ProofMark kind="reg" className="app-secret__ok" />
              <span>
                {intl.formatMessage(
                  /* i18n: App settings › Images: under a service added by a plugin. {provider} is the service's name, such as
                     OpenRouter. <link> is a link to the Plugins screen (glossary term). */
                  { id: "wsoh0naq", defaultMessage: "{provider}’s key is kept with its plugin, on the <link>Plugins</link> screen." },
                  {
                    provider: provider.label,
                    link: (chunks) => (
                      <Link className="g-link" to="/plugins">
                        {chunks}
                      </Link>
                    ),
                  },
                )}
              </span>
            </p>
          )
        ) : (
          <p className="app-images-note">
            <ProofMark kind="stet" className="g-faint" />
            {/* The app's own image keys are below; a plugin's provider (OpenRouter) keeps its key with the plugin. */}
            {IMAGE_SECRETS.has(provider.id as SecretName) ? (
              <span>
                {intl.formatMessage(
                  // i18n: App settings › Images: under a service that has no API key yet; its key field is below. {provider} is the service's name, such as OpenAI.
                  { id: "rdil30ka", defaultMessage: "{provider} needs a key before it can make images. Add one below." },
                  { provider: provider.label },
                )}
              </span>
            ) : (
              <span>
                {intl.formatMessage(
                  /* i18n: App settings › Images: under a service added by a plugin that has no key yet. {provider} is the
                     service's name, such as OpenRouter. <link> is a link to the Plugins screen (glossary term). */
                  { id: "x9c3wxkc", defaultMessage: "{provider} needs its key before it can make images. <link>Add it in Plugins</link>" },
                  {
                    provider: provider.label,
                    link: (chunks) => (
                      <Link className="g-link" to="/plugins">
                        {chunks}
                      </Link>
                    ),
                  },
                )}
              </span>
            )}
          </p>
        )
      ) : (
        <p className="app-images-note">
          <ProofMark kind="reg" className="app-secret__ok" />
          <span>
            {intl.formatMessage(
              /* i18n: App settings › Images, when no service is chosen. {place} is “server” on a hosted editor (images are made on
                 the server the editor runs on) and “computer” otherwise (made on this computer). */
              { id: "g2lfjiy0", defaultMessage: "Images you generate are placeholders: plain artwork labeled with your description, made {place, select, server {on the server} other {on this computer}}. Choose a service to make real images." },
              { place },
            )}
          </span>
        </p>
      )}
      {managed ? null : imageSecrets.map((secret) => <SecretRow key={secret.name} secret={secret} />)}
    </SettingsSection>
  );
}

function SearchDataSettingsSection({ settings }: { settings: Settings }) {
  const intl = useIntl();
  const place = usePlace();
  const searchDataMeta = useMeta((s) => s.meta?.searchData);
  const managed = Boolean(searchDataMeta?.managed);
  const disabled = Boolean(searchDataMeta?.managed && searchDataMeta?.disabled);
  const secret = settings.secrets.find((item) => item.name === "search_data");

  return (
    <SettingsSection
      id="search-data"
      // i18n: App settings section heading: rankings, keywords and AI citations fetched for the site. Search data is a glossary term.
      title={intl.formatMessage({ id: "nrpf4t5q", defaultMessage: "Search data" })}
      description={
        managed
          ? disabled
            ? /* i18n: Under an App settings heading (Assistant, Search data), when a workspace manager has switched it off. */ intl.formatMessage({ id: "g7eoq1o8", defaultMessage: "Switched off for this site." })
            : /* i18n: Under the Search data heading in App settings, on Galley Cloud. Galley Cloud is a product name. */ intl.formatMessage({
                id: "ymoxmaw6",
                defaultMessage: "Live rankings, keyword research, competitor gaps, backlinks, and AI answer citations are included with your Galley Cloud plan.",
              })
          : intl.formatMessage(
              /* i18n: Under the Search data heading in App settings. {place} is “server” on a hosted editor (kept on the server
                 the editor runs on) and “computer” otherwise (kept on this computer). */
              { id: "jgfmho6p", defaultMessage: "Connect your own search data credentials for rankings, keyword research, competitor gaps, backlinks, and AI citations. Stored {place, select, server {on the server} other {on this computer}} only." },
              { place },
            )
      }
    >
      {managed ? (
        <div className="app-secret">
          <div className="app-secret__row">
            <div className="app-secret__text">
              <span className="g-label">{/* i18n: App settings › Search data: name of the row on Galley Cloud. Search data is a glossary term. */ intl.formatMessage({ id: "e4ghqaov", defaultMessage: "Search data" })}</span>
              <span className="app-secret__status">
                <ProofMark kind={disabled ? "stet" : "reg"} className={disabled ? "g-faint" : "app-secret__ok"} />
                <span>
                  {disabled
                    ? /* i18n: App settings › Search data: status when a workspace manager has switched it off. */ intl.formatMessage({ id: "rcv76jgk", defaultMessage: "Switched off for this site" })
                    : /* i18n: App settings › Search data: status on Galley Cloud: it comes with the plan. */ intl.formatMessage({ id: "v95rrx6f", defaultMessage: "Included in plan" })}
                </span>
              </span>
            </div>
            {disabled ? null : <Badge tone="success">{/* i18n: App settings › Search data: badge: it comes with the Galley Cloud plan. Keep it short. */ intl.formatMessage({ id: "vyg3otx1", defaultMessage: "Included in plan" })}</Badge>}
          </div>
        </div>
      ) : secret ? (
        <SecretRow
          secret={secret}
          // i18n: App settings › Search data: hint under the field for the key. “login:password” and “base64” are the two forms the key can be written in.
          hint={intl.formatMessage({ id: "rey2r6ea", defaultMessage: "API key (login:password or base64) for rankings, keyword research, competitor gaps, backlinks, and AI citations" })}
        />
      ) : null}
    </SettingsSection>
  );
}

/**
 * A hosted install's publishing name: one site, so no site-level author to
 * defer to — and when whoever runs the server set it, it can't change here.
 */
function useAuthorFixed(): boolean {
  const hosted = useHostedInstall();
  const install = useQuery(keys.install(), () => api("GET /api/install"), { enabled: hosted });
  return hosted && Boolean(install.data?.fixed.includes("author"));
}

/** With accounts, each person publishes under their own name: it lives in Your account, not here. */
function AccountAuthor() {
  const intl = useIntl();
  const account = useAccount();
  if (!account) return null;
  const parts = {
    name: account.name,
    email: account.email,
    mono,
    link: (chunks: ReactNode[]) => (
      <Link className="g-link" to="/account">
        {chunks}
      </Link>
    ),
  };
  return (
    <SettingsSection
      id="you"
      // i18n: App settings section heading: the name and e-mail versions are published under. Keep it short.
      title={intl.formatMessage({ id: "iglkvv80", defaultMessage: "You" })}
      /* i18n: Under the You heading in App settings, on an editor where each person signs in. Version history and Site settings are screen
         names (glossary terms). The publishing author is one name and e-mail an owner can set for everyone's versions. */
      description={intl.formatMessage({ id: "bey0w85j", defaultMessage: "Version history shows who published each version. Their name and email are recorded with it, unless Site settings has one publishing author for everyone." })}
    >
      <p>
        {account.name
          ? account.email
            ? intl.formatMessage(
                /* i18n: App settings › You: the name the person signed in publishes under. {name} is their name; {email} their e-mail
                   address, in code type between angle brackets. <link> is a link to the Your account screen (glossary term). */
                { id: "rznbqjrt", defaultMessage: "Yours is {name}<mono> '<'{email}></mono>. Change it in <link>Your account</link>." },
                parts,
              )
            : intl.formatMessage(
                // i18n: App settings › You: the name the person signed in publishes under. {name} is their name. <link> is a link to the Your account screen (glossary term).
                { id: "w3vztuto", defaultMessage: "Yours is {name}. Change it in <link>Your account</link>." },
                parts,
              )
          : account.email
            ? intl.formatMessage(
                /* i18n: App settings › You, when the person signed in has no name set. {email} is their e-mail address, in code type
                   between angle brackets. <link> is a link to the Your account screen (glossary term). */
                { id: "oucxglpr", defaultMessage: "Yours is not set yet<mono> '<'{email}></mono>. Change it in <link>Your account</link>." },
                parts,
              )
            : intl.formatMessage(
                // i18n: App settings › You, when the person signed in has no name set. <link> is a link to the Your account screen (glossary term).
                { id: "z7wju9cg", defaultMessage: "Yours is not set yet. Change it in <link>Your account</link>." },
                parts,
              )}
      </p>
    </SettingsSection>
  );
}

function YouSection({ settings }: { settings: Settings }) {
  const intl = useIntl();
  const hosted = useHostedInstall();
  const account = useAccount();
  const fixed = useAuthorFixed();
  // Nothing saved here yet: the fields start empty, with the computer's own identity as the example — it isn't a choice made here.
  const saved = settings.authorSaved === false ? { name: "", email: "" } : settings.author;
  const machine = settings.authorSaved === false ? settings.author : null;
  const [name, setName] = useState(saved.name);
  const [email, setEmail] = useState(saved.email);
  const [error, setError] = useState<string | null>(null);
  const [mark, markSaved] = useSavedMark();
  useEffect(() => {
    setName(saved.name);
    setEmail(saved.email);
  }, [saved.name, saved.email]);
  const dirty = name !== saved.name || email !== saved.email;
  if (account) return <AccountAuthor />;

  /**
   * Saves the pair when it is left or Enter is pressed, once it is whole: both filled, or both cleared (versions then
   * use the computer's own name, which the line above says). Half a pair isn't saved; it says what is missing.
   */
  const save = async () => {
    const next = { name: name.trim(), email: email.trim() };
    if (Boolean(next.name) !== Boolean(next.email)) {
      setError(
        next.name
          ? /* i18n: App settings › You: error when a name is typed but no e-mail. Version is a glossary term. */ intl.formatMessage({ id: "cxet35c8", defaultMessage: "Add your email too. Versions record both." })
          : /* i18n: App settings › You: error when an e-mail is typed but no name. Version is a glossary term. */ intl.formatMessage({ id: "r2n62l0l", defaultMessage: "Add your name too. Versions record both." }),
      );
      return;
    }
    if (next.email && !/^\S+@\S+\.\S+$/.test(next.email)) {
      // i18n: App settings › You: error under the Email field when what was typed isn't an e-mail address. name@example.com is a sample address: keep it as is.
      setError(intl.formatMessage({ id: "yg1r7ydl", defaultMessage: "That email address is missing something. It should look like name@example.com." }));
      return;
    }
    setError(null);
    if (!dirty) return;
    try {
      await patchSettings({ author: next });
      if (next.name) markSaved();
    } catch (caught) {
      setError(errorShape(caught).message);
    }
  };

  return (
    <SettingsSection
      id="you"
      // i18n: App settings section heading: the name and e-mail versions are published under. Keep it short.
      title={intl.formatMessage({ id: "iuxnvmnr", defaultMessage: "You" })}
      description={
        hosted
          ? /* i18n: Under the You heading in App settings, on a hosted editor. Version history is a screen name (glossary term). */ intl.formatMessage({
              id: "ip3swrlc",
              defaultMessage: "The name and email recorded with each version published from this editor, shown in Version history.",
            })
          : /* i18n: Under the You heading in App settings. Version history and Site settings › Connections are places in the app. */ intl.formatMessage({
              id: "etv6a6jp",
              defaultMessage: "Your name and email appear beside each version you publish, in Version history. A site’s own author (Site settings › Connections) or its own version settings come first.",
            })
      }
    >
      {fixed ? (
        <div className="app-form-stack">
          <span>
            {saved.name || settings.author.name} <span className="g-mono">&lt;{saved.email || settings.author.email}&gt;</span>
          </span>
          <span className="g-hint">{/* i18n: App settings › You, on a hosted editor whose publishing name was set by the server's operator. */ intl.formatMessage({ id: "zmvqdp49", defaultMessage: "Set by whoever runs the server, so it can’t be changed here." })}</span>
        </div>
      ) : (
      <form
        className="app-form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) void save();
        }}
        onKeyDown={(event) => {
          // Two fields and no Save button: browsers don't submit such a form on Enter by themselves.
          if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }}
      >
        {machine ? (
          <p className="g-hint">
            {machine.name.trim() && machine.email.trim()
              ? intl.formatMessage(
                  /* i18n: App settings › You, before a name is saved here. {place} is “server” on a hosted editor (the server's own
                     git name) and “computer” otherwise (this computer's). {name} and {email} are that name and e-mail address. */
                  { id: "eix325wg", defaultMessage: "Not set here yet, so versions use {place, select, server {the server’s} other {this computer’s}} name: {name} ({email})." },
                  { place: hosted ? "server" : "computer", name: machine.name, email: machine.email },
                )
              : intl.formatMessage(
                  /* i18n: App settings › You, before a name is saved here, when the git settings of the server (on a hosted editor)
                     or of this computer lack a name, an e-mail address or both. {place} is “server” or “computer”. */
                  { id: "tuc9p5lg", defaultMessage: "Not set here yet, and {place, select, server {the server’s} other {this computer’s}} git settings don’t have both a name and an e-mail address, so versions get a placeholder name." },
                  { place: hosted ? "server" : "computer" },
                )}
          </p>
        ) : null}
        <div className="app-form-row">
          <Field label={/* i18n: App settings › You: field for the name versions are published under. */ intl.formatMessage({ id: "h68nyekt", defaultMessage: "Name" })} aside={error ? null : mark}>
            <Input value={name} placeholder={machine?.name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
          </Field>
          <Field label={/* i18n: App settings › You: field for the e-mail address versions are published under. */ intl.formatMessage({ id: "pu9g1g3k", defaultMessage: "Email" })} error={error ?? undefined}>
            <Input type="email" value={email} placeholder={machine?.email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
          </Field>
        </div>
      </form>
      )}
    </SettingsSection>
  );
}

/**
 * The theme (Quiet, Plate, Desk or one made here) and the appearance (light,
 * dark or the system's). In local mode and the desktop app both are the
 * computer's, saved with these settings so every window agrees. On a hosted
 * install each person keeps their own, in their browser; what is saved here
 * is what someone starts with until they choose (lib/theme.ts, lib/themes).
 */
function AppearanceSection({ settings }: { settings: Settings }) {
  const intl = useIntl();
  const theme = useUi((s) => s.theme);
  const hosted = useMeta((s) => themeKeeper(s.meta) === "browser");
  const [savingDefault, setSavingDefault] = useState(false);
  const [savingLook, setSavingLook] = useState(false);
  const [lookMark, lookSaved] = useSavedMark();
  const [defaultMark, defaultSaved] = useSavedMark();
  const themes = useThemeList().filter((entry) => entry.origin === "builtin" || entry.origin === "saved" || entry.origin === "plugin");
  const defaultId = useServerThemes().data.defaultId;
  /* i18n: App settings › Theme and appearance: name of the light / dark / match my system choice, over a row of three
     choices (and their name for screen readers). Keep it short. */
  const appearanceLabel = intl.formatMessage({ id: "q3jvmulv", defaultMessage: "Appearance" });
  /* i18n: App settings › Theme and appearance, on a hosted editor: the light / dark / match my system choice a person starts
     with before choosing their own, over a row of three choices (and their name for screen readers). */
  const newcomerAppearanceLabel = intl.formatMessage({ id: "f5c9n4ek", defaultMessage: "Appearance for someone new" });
  return (
    <SettingsSection
      id="appearance"
      // i18n: App settings section heading: this app's colors (its theme) and light or dark (its appearance). Theme is a glossary term.
      title={intl.formatMessage({ id: "btxapbo4", defaultMessage: "Theme and appearance" })}
      description={
        hosted
          ? /* i18n: Under the Theme and appearance heading in App settings, on a hosted editor. The two switches are the theme and light/dark buttons at the bottom of the sidebar. */ intl.formatMessage({
              id: "rrlbne1r",
              defaultMessage: "Each person chooses their own theme and appearance, kept in their browser. The two switches at the foot of the sidebar change them too.",
            })
          : /* i18n: Under the Theme and appearance heading in App settings. The two switches are the theme and light/dark buttons at the bottom of the sidebar. */ intl.formatMessage({
              id: "an15jheb",
              defaultMessage: "The two switches at the foot of the sidebar change them too.",
            })
      }
    >
      <ThemeField
        hint={
          hosted
            ? /* i18n: App settings › Theme and appearance: hint under the Theme menu on a hosted editor: the choice is this person's, kept in this browser. */ intl.formatMessage({ id: "ylq8zrnu", defaultMessage: "Yours, kept in this browser" })
            : /* i18n: App settings › Theme and appearance: hint under the Theme menu: the choice is for this whole app. */ intl.formatMessage({ id: "i5bugxbd", defaultMessage: "For this app" })
        }
      />
      <Field
        label={appearanceLabel}
        group
        hint={
          hosted
            ? /* i18n: App settings › Theme and appearance: hint under the Appearance choices on a hosted editor. Match my system is the name of one of the choices. */ intl.formatMessage({
                id: "hqntf2gw",
                defaultMessage: "Kept in this browser. Match my system follows your computer’s light or dark setting",
              })
            : /* i18n: App settings › Theme and appearance: hint under the Appearance choices. Match my system is the name of one of the choices. */ intl.formatMessage({
                id: "atq0bqby",
                defaultMessage: "Match my system follows your computer’s light or dark setting",
              })
        }
      >
        <SegmentedControl<ThemeSetting> label={appearanceLabel} value={theme} options={[...THEME_OPTIONS]} onChange={chooseTheme} />
      </Field>
      {hosted ? (
        <>
          <Field
            // i18n: App settings › Theme and appearance, on a hosted editor: menu of the theme a person starts with before choosing their own.
            label={intl.formatMessage({ id: "yle7e6x3", defaultMessage: "Theme for someone new" })}
            aside={lookMark}
            // i18n: App settings › Theme and appearance: hint under the Theme for someone new menu.
            hint={intl.formatMessage({ id: "j16ta4gt", defaultMessage: "What a person sees until they choose their own, the sign-in screen included" })}
          >
            <Select
              value={defaultId}
              disabled={savingLook}
              options={themes.map((entry) => ({ value: entry.theme.id, label: entry.theme.name }))}
              onChange={(next) => {
                setSavingLook(true);
                patchSettings({ appearance: { look: next } })
                  .then(() => refreshThemes())
                  .then(lookSaved)
                  .catch((caught: unknown) =>
                    notify({
                      tone: "danger",
                      // i18n: App settings › Theme and appearance: toast title when the Theme for someone new fails to save; the body is the server's reason.
                      title: intl.formatMessage({ id: "fepsal83", defaultMessage: "Couldn’t change the default theme" }),
                      body: errorShape(caught).message,
                    }),
                  )
                  .finally(() => setSavingLook(false));
              }}
            />
          </Field>
          <Field
            label={newcomerAppearanceLabel}
            group
            aside={defaultMark}
            // i18n: App settings › Theme and appearance: hint under the Appearance for someone new choices.
            hint={intl.formatMessage({ id: "ahsx4ihh", defaultMessage: "What a person sees until they choose their own" })}
          >
            <SegmentedControl<ThemeSetting>
              label={newcomerAppearanceLabel}
              value={settings.appearance.theme}
              options={THEME_OPTIONS.map((option) => ({ ...option, disabled: savingDefault }))}
              onChange={(next) => {
                setSavingDefault(true);
                patchSettings({ appearance: { theme: next } })
                  .then(followSettingsTheme)
                  .then(defaultSaved)
                  .catch((caught: unknown) =>
                    notify({
                      tone: "danger",
                      // i18n: App settings › Theme and appearance: toast title when the Appearance for someone new fails to save; the body is the server's reason.
                      title: intl.formatMessage({ id: "cul7hwo6", defaultMessage: "Couldn’t save the appearance" }),
                      body: errorShape(caught).message,
                    }),
                  )
                  .finally(() => setSavingDefault(false));
              }}
            />
          </Field>
        </>
      ) : null}
    </SettingsSection>
  );
}

/** "3 images, $0.04" (or "3 images, 16 credits" in managed mode). */
function mediaLine(intl: IntlShape, kind: "image" | "video", made: number, cost: number | undefined, managed: boolean, creditMillicents: number): string {
  if (!cost) {
    return kind === "image"
      ? /* i18n: App settings › Usage: how many images were made in the period, after the count of requests. Keep it short. */ intl.formatMessage(
          { id: "i601us77", defaultMessage: "{count, plural, one {# image} other {# images}}" },
          { count: made },
        )
      : /* i18n: App settings › Usage: how many videos were made in the period, after the count of requests. Keep it short. */ intl.formatMessage(
          { id: "qzuq8u3a", defaultMessage: "{count, plural, one {# video} other {# videos}}" },
          { count: made },
        );
  }
  const price = managed ? formatUsdAsCredits(cost, creditMillicents) : money(cost);
  return kind === "image"
    ? /* i18n: App settings › Usage: how many images were made in the period and what they cost. {cost} is an amount, such as “$0.04” or “16 credits”. Keep it short. */ intl.formatMessage(
        { id: "aeabvzxh", defaultMessage: "{count, plural, one {# image} other {# images}}, {cost}" },
        { count: made, cost: price },
      )
    : /* i18n: App settings › Usage: how many videos were made in the period and what they cost. {cost} is an amount, such as “$0.04” or “16 credits”. Keep it short. */ intl.formatMessage(
        { id: "k4d5no5c", defaultMessage: "{count, plural, one {# video} other {# videos}}, {cost}" },
        { count: made, cost: price },
      );
}

function Totals({ label, totals, managed, creditMillicents }: { label: string; totals: UsageTotals; managed: boolean; creditMillicents: number }) {
  const intl = useIntl();
  const unpriced = totals.media?.unpriced ?? 0;
  return (
    <div className="app-usage__total">
      <span className="g-eyebrow">{label}</span>
      <span className="app-usage__cost">{managed ? formatUsdAsCredits(totals.cost, creditMillicents) : money(totals.cost)}</span>
      <span className="app-usage__sub">
        {intl.formatMessage(
          // i18n: App settings › Usage: how many requests were made of the assistant in the period above it. Keep it short.
          { id: "qwffjsd4", defaultMessage: "{count, plural, one {# request} other {# requests}}" },
          { count: totals.turns },
        )}
        {totals.images ? ` · ${mediaLine(intl, "image", totals.images, totals.media?.images, managed, creditMillicents)}` : ""}
        {totals.videos ? ` · ${mediaLine(intl, "video", totals.videos, totals.media?.videos, managed, creditMillicents)}` : ""}
      </span>
      {unpriced > 0 ? (
        <span className="app-usage__sub g-faint">
          {intl.formatMessage(
            // i18n: App settings › Usage: images or videos whose service didn't say what they cost, so they are left out of the total above.
            { id: "pc5aoai7", defaultMessage: "{count, plural, one {# generation with no price reported, not counted} other {# generations with no price reported, not counted}}" },
            { count: unpriced },
          )}
        </span>
      ) : null}
    </div>
  );
}

function DayBars({ days, managed, creditMillicents }: { days: UsageSummary["days"]; managed: boolean; creditMillicents: number }) {
  const intl = useIntl();
  const max = Math.max(0.0001, ...days.map((day) => day.cost ?? 0));
  const label = (date: string) => dateText(new Date(`${date}T12:00:00`), { day: "numeric", month: "short" });
  return (
    <figure className="app-bars">
      <figcaption className="g-eyebrow">{/* i18n: App settings › Usage: small label over a bar chart of the last 14 days. Keep it short. */ intl.formatMessage({ id: "q2lmt2bc", defaultMessage: "Last 14 days" })}</figcaption>
      <div
        className="app-bars__plot"
        role="list"
        aria-label={
          managed
            ? /* i18n: App settings › Usage: screen reader name of the bar chart of credits used each day. */ intl.formatMessage({ id: "jv77tb5m", defaultMessage: "Credits per day" })
            : /* i18n: App settings › Usage: screen reader name of the bar chart of money spent each day. */ intl.formatMessage({ id: "w1dkimwz", defaultMessage: "Spend per day" })
        }
      >
        {days.map((day) => {
          const height = day.cost ? Math.max(3, (day.cost / max) * 100) : 0;
          const formatted = managed ? formatUsdAsCredits(day.cost, creditMillicents) : money(day.cost);
          const barText = day.cost ? (managed ? numberText(usdToCredits(day.cost, creditMillicents)) : money(day.cost)) : "";
          return (
            <div
              key={day.date}
              className="app-bars__col"
              role="listitem"
              aria-label={intl.formatMessage(
                /* i18n: App settings › Usage: screen reader name of one day's bar in the chart. {date} is a short date, such as
                   “12 Mar”; {cost} an amount, such as “$0.04” or “16 credits”; then the number of requests that day. */
                { id: "rbe1ez8g", defaultMessage: "{date}: {cost}, {count, plural, one {# request} other {# requests}}" },
                { date: label(day.date), cost: formatted, count: day.requests },
              )}
            >
              <span className="app-bars__value">{barText}</span>
              <span className="app-bars__bar" style={{ blockSize: `${height}%` }} data-empty={height === 0 || undefined} />
            </div>
          );
        })}
      </div>
      <div className="app-bars__axis" aria-hidden="true">
        <span>{days[0] ? label(days[0].date) : ""}</span>
        <span>{days.at(-1) ? label(days.at(-1)?.date ?? "") : ""}</span>
      </div>
    </figure>
  );
}

/** Nothing asked of the assistant and nothing made: totals and a chart of zeros would say only that. */
function unused(totals: UsageTotals): boolean {
  return totals.turns === 0 && totals.requests === 0 && !totals.images && !totals.videos && !totals.cost;
}

function UsageSection() {
  const intl = useIntl();
  const hosted = useHostedInstall();
  const { managed, creditMillicents } = useManagedAi();
  const usage = useQuery(keys.usage(), () => api("GET /api/usage"));
  return (
    <SettingsSection
      id="usage"
      // i18n: App settings section heading: what AI has used or cost. Usage is a glossary term.
      title={intl.formatMessage({ id: "eknxojk8", defaultMessage: "Usage" })}
      description={
        managed
          ? intl.formatMessage(
              /* i18n: Under the Usage heading in App settings, when AI is paid for with credits. Galley AI credits is a product
                 name. {place} is “server” on a hosted editor (in this editor) and “computer” otherwise (on this computer). */
              { id: "xi3vn4ju", defaultMessage: "What the assistant, image, and video tools have used in Galley AI credits, {place, select, server {in this editor} other {on this computer}}." },
              { place: hosted ? "server" : "computer" },
            )
          : intl.formatMessage(
              /* i18n: Under the Usage heading in App settings. List prices are the AI services' published prices. {place} is
                 “server” on a hosted editor (in this editor) and “computer” otherwise (on this computer). */
              { id: "xxb6zzrg", defaultMessage: "What the assistant has cost at list prices, with what image and video services reported for their work, {place, select, server {in this editor} other {on this computer}}." },
              { place: hosted ? "server" : "computer" },
            )
      }
    >
      {usage.loading ? (
        <Skeleton height={160} />
      ) : usage.status === "error" && !usage.data ? (
        <ErrorState
          compact
          // i18n: Error title in App settings › Usage when what AI used can't be loaded.
          title={intl.formatMessage({ id: "q3pcz0be", defaultMessage: "Couldn’t load usage" })}
          error={usage.error}
          onRetry={() => void usage.refetch()}
        />
      ) : usage.data && unused(usage.data.allTime) ? (
        <p className="app-settings__section-text">{/* i18n: App settings › Usage, before the assistant has been used at all. */ intl.formatMessage({ id: "z68rerv4", defaultMessage: "No assistant use yet." })}</p>
      ) : usage.data ? (
        <>
          <div className="app-usage__totals">
            <Totals
              // i18n: App settings › Usage: small label over today's totals. Keep it short.
              label={intl.formatMessage({ id: "ocetlrou", defaultMessage: "Today" })}
              totals={usage.data.today}
              managed={managed}
              creditMillicents={creditMillicents}
            />
            <Totals
              // i18n: App settings › Usage: small label over the totals of the last 7 days. Keep it short.
              label={intl.formatMessage({ id: "tzhygm1k", defaultMessage: "7 days" })}
              totals={usage.data.last7}
              managed={managed}
              creditMillicents={creditMillicents}
            />
            <Totals
              // i18n: App settings › Usage: small label over the totals of the last 30 days. Keep it short.
              label={intl.formatMessage({ id: "w0dkqqef", defaultMessage: "30 days" })}
              totals={usage.data.last30}
              managed={managed}
              creditMillicents={creditMillicents}
            />
            <Totals
              // i18n: App settings › Usage: small label over the totals of everything so far. Keep it short.
              label={intl.formatMessage({ id: "hzix7is4", defaultMessage: "All time" })}
              totals={usage.data.allTime}
              managed={managed}
              creditMillicents={creditMillicents}
            />
          </div>
          <DayBars days={usage.data.days} managed={managed} creditMillicents={creditMillicents} />
          {usage.data.byModel.length > 0 ? (
            <table className="app-table">
              <caption className="g-sr">{/* i18n: App settings › Usage: screen reader caption of the table of use per AI model. */ intl.formatMessage({ id: "vhbx0v7o", defaultMessage: "Usage by model" })}</caption>
              <thead>
                <tr>
                  <th scope="col">{/* i18n: App settings › Usage: column heading in the table of use per AI model: the model's name. Keep it short. */ intl.formatMessage({ id: "xu79r119", defaultMessage: "Model" })}</th>
                  <th scope="col">{/* i18n: App settings › Usage: column heading: how many requests were sent to the model. Keep it short. */ intl.formatMessage({ id: "roda53yt", defaultMessage: "Requests" })}</th>
                  <th scope="col">{/* i18n: App settings › Usage: column heading: how many tokens the model read. Keep it short. */ intl.formatMessage({ id: "ydh9bt6w", defaultMessage: "Read" })}</th>
                  <th scope="col">{/* i18n: App settings › Usage: column heading: how many tokens the model wrote. Keep it short. */ intl.formatMessage({ id: "il7m7iva", defaultMessage: "Written" })}</th>
                  <th scope="col">
                    {managed
                      ? /* i18n: App settings › Usage: column heading: Galley AI credits used per model. Keep it short. */ intl.formatMessage({ id: "rml6rlii", defaultMessage: "Credits" })
                      : /* i18n: App settings › Usage: column heading: what each model cost. Keep it short. */ intl.formatMessage({ id: "bp0xe486", defaultMessage: "Cost" })}
                  </th>
                </tr>
              </thead>
              <tbody>
                {usage.data.byModel.map((row) => (
                  <tr key={row.model}>
                    <th scope="row" className="g-mono">
                      {row.model}
                    </th>
                    <td>{numberText(row.requests)}</td>
                    <td>{compactNumber(row.inputTokens)}</td>
                    <td>{compactNumber(row.outputTokens)}</td>
                    <td>{managed ? formatUsdAsCredits(row.cost, creditMillicents) : money(row.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {usage.data.byModel.length > 0 ? (
            <p className="g-hint">
              {managed
                ? /* i18n: App settings › Usage: under the table of use per model. Read and Written are its column headings; a token is the unit AI services count text in. */ intl.formatMessage({
                    id: "jopxxm3d",
                    defaultMessage: "Read and written are counted in tokens.",
                  })
                : /* i18n: App settings › Usage: under the table of use per model. Read and Written are its column headings; a token is the unit AI services count text in. */ intl.formatMessage({
                    id: "ugf7jvno",
                    defaultMessage: "Read and written are counted in tokens, the units the AI service bills in.",
                  })}
            </p>
          ) : null}
        </>
      ) : null}
    </SettingsSection>
  );
}

/** /settings — assistant, images, author identity, appearance, usage. */
export function AppSettingsScreen() {
  const intl = useIntl();
  /* i18n: Name of the screen with this app's own settings (assistant, images, theme, language, usage). Breadcrumb, window
     title and heading. App settings is a glossary term. */
  const title = intl.formatMessage({ id: "so5em73a", defaultMessage: "App settings" });
  useTopBar({ crumbs: [{ label: title }] });
  const settings = useQuery(keys.settings(), () => api("GET /api/settings"));
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const install = useHostedInstall();
  const { managed } = useManagedAi();
  // Preview limits share a computer between many sites' previews; a hosted install runs one.
  const baseSections = install ? SECTIONS.filter((section) => section.id !== "previews") : SECTIONS;
  const sections = managed ? [CREDITS_SECTION, ...baseSections] : baseSections;
  useScrollToHash(Boolean(settings.data));
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  return (
    <div className="app-screen">
      <div className="app-screen__inner app-settings">
        <PageHeader
          title={title}
          description={
            install
              ? /* i18n: Under the App settings heading on a hosted editor (one site). */ intl.formatMessage({ id: "ksa3r59x", defaultMessage: "These apply to this editor." })
              : /* i18n: Under the App settings heading. */ intl.formatMessage({ id: "jr40b7qy", defaultMessage: "These apply to every site you open here." })
          }
          actions={
            hosted ? (
              <Button
                variant="secondary"
                busy={signingOut}
                // i18n: App settings: the Sign out button while signing out.
                busyLabel={intl.formatMessage({ id: "boudt4g7", defaultMessage: "Signing out" })}
                onClick={() => {
                  setSigningOut(true);
                  signOut()
                    .then(() => navigate("/login", { replace: true }))
                    .catch((caught: unknown) =>
                      notify({
                        tone: "danger",
                        // i18n: App settings: toast title when signing out fails; the body is the server's reason.
                        title: intl.formatMessage({ id: "u1npxbiu", defaultMessage: "Couldn’t sign out" }),
                        body: errorShape(caught).message,
                      }),
                    )
                    .finally(() => setSigningOut(false));
                }}
              >
                {/* i18n: App settings: button at the top of the screen that signs this person out of a hosted editor. Keep it short. */ intl.formatMessage({ id: "ftqlx8y6", defaultMessage: "Sign out" })}
              </Button>
            ) : null
          }
        />
        <div className="app-settings__layout">
          <nav className="app-settings__nav" aria-label={/* i18n: App settings: screen reader name of the list of links to the screen's sections. */ intl.formatMessage({ id: "xwyg3fus", defaultMessage: "Settings sections" })}>
            {sections.map((section) => (
              <a key={section.id} className="g-nav__item" href={`#${section.id}`}>
                {intl.formatMessage(section.label)}
              </a>
            ))}
          </nav>
          <div className="app-settings__sections" aria-busy={settings.loading}>
            {settings.loading ? (
              [0, 1, 2].map((index) => <Skeleton key={index} height={140} style={{ marginBlockEnd: "var(--space-6)" }} />)
            ) : settings.status === "error" && !settings.data ? (
              <ErrorState
                // i18n: Error title on App settings when the settings can't be loaded.
                title={intl.formatMessage({ id: "wwz0nn6e", defaultMessage: "Couldn’t load settings" })}
                error={settings.error}
                onRetry={() => void settings.refetch()}
              />
            ) : settings.data ? (
              <>
                <AiCreditsSection />
                <AssistantSection settings={settings.data} />
                <ImagesSection settings={settings.data} />
                <VideoSettingsSection />
                <SearchDataSettingsSection settings={settings.data} />
                <YouSection settings={settings.data} />
                <AppearanceSection settings={settings.data} />
                {/* On a hosted install each person chooses their own in Your account; this is the default for those who haven't. */}
                {hosted ? <InstallLanguageSection settings={settings.data} /> : <LanguageSection />}
                {install ? null : <PreviewsSection settings={settings.data} />}
                <UsageSection />
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
