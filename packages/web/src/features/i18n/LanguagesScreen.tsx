import { useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate, useParams } from "react-router-dom";
import type {
  GlossaryFile,
  GlossaryTerm,
  I18nLocaleSummary,
  I18nOverview,
  I18nPageRow,
  TranslationMemoryEntry,
  TranslationMemoryFile,
  TranslationState,
} from "@galley/core/i18n/types";
import type { I18nLocaleConfig, I18nStrategy } from "@galley/core/types";
import { useTopBar } from "@/app/chrome";
import { api } from "@/lib/api";
import { message, type Descriptor } from "@/lib/intl";
import { useMay } from "@/lib/may";
import { invalidate } from "@/lib/query";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  TabPanel,
  Tabs,
  Tag,
  Toggle,
} from "@/ui";
import { TranslateDialog } from "./TranslateDialog";
import { i18nKeys, useI18nGlossary, useI18nMemory, useI18nOverview } from "./useI18n";
import "./i18n.css";

type TabId = "pages" | "memory" | "glossary" | "setup";
type PageFilter = "all" | "needs" | "outdated" | "translated";

/** Each language named in itself (an endonym), as a site would label it. */
const QUICK_LOCALES: I18nLocaleConfig[] = [
  { code: "es", label: /* i18n-ignore: a language's own name */ "Español", direction: "ltr" },
  { code: "fr", label: /* i18n-ignore: a language's own name */ "Français", direction: "ltr" },
  { code: "de", label: /* i18n-ignore: a language's own name */ "Deutsch", direction: "ltr" },
  { code: "it", label: /* i18n-ignore: a language's own name */ "Italiano", direction: "ltr" },
  { code: "pt-BR", label: /* i18n-ignore: a language's own name */ "Português (Brasil)", prefix: "pt-br", direction: "ltr" },
  { code: "ja", label: /* i18n-ignore: a language's own name */ "日本語", direction: "ltr" },
  { code: "nl", label: /* i18n-ignore: a language's own name */ "Nederlands", direction: "ltr" },
  { code: "ar", label: /* i18n-ignore: a language's own name */ "العربية", direction: "rtl" },
];

const STATE_BADGE: Record<TranslationState, { label: Descriptor; tone: "success" | "warning" | "neutral" }> = {
  translated: { label: /* i18n: Status badge of a page on the Languages screen: its translation into the chosen language is up to date. Keep it short. */ message({ id: "pz3e60gi", defaultMessage: "Translated" }), tone: "success" },
  outdated: { label: /* i18n: Status badge of a page on the Languages screen: its translation was made from an older version of the original. Keep it short. */ message({ id: "u43oaxo0", defaultMessage: "Outdated" }), tone: "warning" },
  missing: { label: /* i18n: Status badge of a page on the Languages screen: it has no translation into the chosen language yet. Keep it short. */ message({ id: "jyeek5wm", defaultMessage: "Missing" }), tone: "neutral" },
};

function AddLanguageDialog({
  open,
  onClose,
  existingCodes,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  existingCodes: Set<string>;
  onAdd: (locale: I18nLocaleConfig) => Promise<void>;
}) {
  const intl = useIntl();
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [prefix, setPrefix] = useState("");
  const [direction, setDirection] = useState<"ltr" | "rtl">("ltr");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCode("");
    setLabel("");
    setPrefix("");
    setDirection("ltr");
    setError(null);
  }, [open]);

  const pickQuick = (item: I18nLocaleConfig) => {
    setCode(item.code);
    setLabel(item.label);
    setPrefix(item.prefix ?? "");
    setDirection(item.direction ?? "ltr");
    setError(null);
  };

  const submit = async () => {
    const cleanCode = code.trim();
    const cleanLabel = label.trim();

    if (!cleanCode || !cleanLabel) {
      // i18n: Error in the Add a language dialog when the code or the label is empty. “es” and “fr-CA” are language codes: keep them.
      setError(intl.formatMessage({ id: "e2mfwve3", defaultMessage: "Enter both a language code (like “es” or “fr-CA”) and a label." }));
      return;
    }
    if (existingCodes.has(cleanCode.toLowerCase())) {
      // i18n: Error in the Add a language dialog when the site already has that language. {code} is the code typed (for example “es”).
      setError(intl.formatMessage({ id: "pubhr3b0", defaultMessage: "“{code}” is already configured on this site." }, { code: cleanCode }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onAdd({
        code: cleanCode,
        label: cleanLabel,
        ...(prefix.trim() ? { prefix: prefix.trim().toLowerCase() } : {}),
        ...(direction === "rtl" ? { direction: "rtl" } : {}),
      });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const suggestions = QUICK_LOCALES.filter((item) => !existingCodes.has(item.code.toLowerCase()));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      // i18n: Title of the dialog that adds a content language to the site (Languages screen).
      title={intl.formatMessage({ id: "cjgiz1pb", defaultMessage: "Add a language" })}
      description={intl.formatMessage(
        // i18n: Under the Add a language dialog's title. {file} is the site's settings file name, galley.config.json. Proof is the screen of changes waiting to be published (glossary term).
        { id: "lpz5gqnb", defaultMessage: "Adds the language to {file} in Proof. Nothing is published until you publish." },
        { file: /* i18n-ignore: a file name */ "galley.config.json" },
      )}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Button that closes the Add a language dialog without adding. */ intl.formatMessage({ id: "buwlblbt", defaultMessage: "Cancel" })}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            // i18n: The Add a language dialog's button while the language is being added.
            busyLabel={intl.formatMessage({ id: "u36e72pk", defaultMessage: "Adding…" })}
            onClick={() => void submit()}
          >
            {/* i18n: The Add a language dialog's button that adds the language to the site. */ intl.formatMessage({ id: "tphn7zce", defaultMessage: "Add language" })}
          </Button>
        </>
      }
    >
      <div className="i18n-inline-stack">
        {error ? <ErrorState compact title={/* i18n: Error title in the Add a language dialog. */ intl.formatMessage({ id: "ilhp5wij", defaultMessage: "Couldn’t add language" })} error={error} /> : null}
        {suggestions.length > 0 ? (
          <Field label={/* i18n: Label of the Add a language dialog's row of quick picks, each a language named in itself. */ intl.formatMessage({ id: "cxi6d9nl", defaultMessage: "Common languages" })}>
            <div className="i18n-quick-picks">
              {suggestions.map((item) => (
                <Button key={item.code} variant="secondary" size="sm" onClick={() => pickQuick(item)}>
                  {item.label} ({item.code})
                </Button>
              ))}
            </div>
          </Field>
        ) : null}
        <div className="i18n-setup-grid">
          <Field
            // i18n: Label of the Add a language dialog's code field. BCP-47 is the standard for language codes: keep it.
            label={intl.formatMessage({ id: "ohow4wgg", defaultMessage: "Language code (BCP-47)" })}
            // i18n: Under the Add a language dialog's code field. The codes are language codes: keep them.
            hint={intl.formatMessage({ id: "k4pt0w6u", defaultMessage: "For example: es, fr, de, pt-BR, ja, ar." })}
          >
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder={/* i18n-ignore: a sample language code */ "es"} />
          </Field>
          <Field
            // i18n: Label of the Add a language dialog's field for the language's name, as the site shows it.
            label={intl.formatMessage({ id: "eo1mi0gg", defaultMessage: "Display label" })}
            // i18n: Under the Add a language dialog's name field. The editor is this app.
            hint={intl.formatMessage({ id: "c60xekwk", defaultMessage: "Shown in language selectors and the editor." })}
          >
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={/* i18n-ignore: a sample language name, in that language */ "Español"} />
          </Field>
        </div>
        <div className="i18n-setup-grid">
          <Field
            // i18n: Label of the Add a language dialog's field for the part of the address before that language's pages (for example /es/).
            label={intl.formatMessage({ id: "xm05sq4u", defaultMessage: "URL prefix (optional)" })}
            // i18n: Under the Add a language dialog's URL prefix field.
            hint={intl.formatMessage({ id: "x4ywijhp", defaultMessage: "Defaults to the lowercase language code." })}
          >
            <Input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder={code ? code.toLowerCase() : /* i18n-ignore: a sample language code */ "es"} />
          </Field>
          <Field label={/* i18n: Label of the Add a language dialog's menu: which way the language's text runs. */ intl.formatMessage({ id: "hv6vrvvd", defaultMessage: "Text direction" })}>
            <Select
              aria-label={/* i18n: Screen reader name of the Add a language dialog's menu: which way the language's text runs. */ intl.formatMessage({ id: "lr3txc8e", defaultMessage: "Text direction" })}
              options={[
                { value: "ltr", label: /* i18n: Option of the Add a language dialog's text direction menu. LTR stays as it is. */ intl.formatMessage({ id: "xm5uceag", defaultMessage: "Left to right (LTR)" }) },
                { value: "rtl", label: /* i18n: Option of the Add a language dialog's text direction menu. RTL stays as it is. */ intl.formatMessage({ id: "kz8gvoj9", defaultMessage: "Right to left (RTL)" }) },
              ]}
              value={direction}
              onChange={(value) => setDirection(value as "ltr" | "rtl")}
            />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

function PagesMatrixTab({
  siteId,
  overview,
  onTranslatePage,
}: {
  siteId: string;
  overview: I18nOverview;
  onTranslatePage: (page: I18nPageRow, localeCode: string) => void;
}) {
  const intl = useIntl();
  const navigate = useNavigate();
  const targetLocales = overview.locales.filter((l) => !l.isDefault);
  const [selectedLocale, setSelectedLocale] = useState<string>(targetLocales[0]?.code ?? "");
  const [filter, setFilter] = useState<PageFilter>("all");
  const [search, setSearch] = useState("");
  const [scaffoldingKey, setScaffoldingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  useEffect(() => {
    if (targetLocales.length > 0 && !targetLocales.some((l) => l.code === selectedLocale)) {
      setSelectedLocale(targetLocales[0]!.code);
    }
  }, [targetLocales, selectedLocale]);

  const openManual = async (page: I18nPageRow, localeCode: string) => {
    const variant = page.variants[localeCode];

    if (variant?.path) {
      navigate(`/sites/${encodeURIComponent(siteId)}/edit?path=${encodeURIComponent(variant.path)}&original=1`);
      return;
    }
    setScaffoldingKey(`${page.sourcePath}:${localeCode}`);
    setActionError(null);
    try {
      const created = await api("POST /api/sites/:siteId/i18n/entry/create", {
        params: { siteId },
        body: { sourcePath: page.sourcePath, targetLocale: localeCode, applyMemory: true },
      });

      invalidate(i18nKeys.overview(siteId));
      navigate(`/sites/${encodeURIComponent(siteId)}/edit?path=${encodeURIComponent(created.path)}&original=1`);
    } catch (reason) {
      setActionError(reason);
    } finally {
      setScaffoldingKey(null);
    }
  };

  const activeLocale = targetLocales.find((l) => l.code === selectedLocale) ?? targetLocales[0]!;
  const query = search.trim().toLowerCase();
  const rows = overview.pages.filter((page) => {
    const variant = page.variants[activeLocale.code];
    const st: TranslationState = variant?.state ?? "missing";

    if (filter === "needs" && st === "translated") return false;
    if (filter === "outdated" && st !== "outdated") return false;
    if (filter === "translated" && st !== "translated") return false;
    if (query) {
      const hay = `${page.title} ${page.sourceUrl ?? ""} ${variant?.url ?? ""} ${page.collectionLabel}`.toLowerCase();

      if (!hay.includes(query)) return false;
    }
    return true;
  });

  return (
    <div className="i18n-inline-stack">
      {actionError ? <ErrorState compact title={/* i18n: Error on the Languages screen's Pages tab when a page's translation can't be opened or made. */ intl.formatMessage({ id: "xxnv7c9x", defaultMessage: "Couldn’t open translation" })} error={actionError} /> : null}
      <div className="i18n-toolbar">
        <Select
          // i18n: Screen reader name of the Pages tab's menu of the site's content languages to translate into.
          aria-label={intl.formatMessage({ id: "ofuw2wn4", defaultMessage: "Target language" })}
          options={targetLocales.map((l) => ({ value: l.code, label: `${l.label} (${l.code})` }))}
          value={activeLocale.code}
          onChange={(value) => setSelectedLocale(value)}
        />
        <Select
          // i18n: Screen reader name of the Pages tab's menu that filters pages by translation status.
          aria-label={intl.formatMessage({ id: "empx1at1", defaultMessage: "Status filter" })}
          options={[
            { value: "all", label: /* i18n: Option of the Languages screen's status filter: every page. */ intl.formatMessage({ id: "t7v5g5t8", defaultMessage: "All pages" }) },
            { value: "needs", label: /* i18n: Option of the Languages screen's status filter: pages whose translation is missing or outdated. */ intl.formatMessage({ id: "o0k6lmy9", defaultMessage: "Needs translation" }) },
            { value: "outdated", label: /* i18n: Option of the Languages screen's status filter: pages whose translation was made from an older version of the original. */ intl.formatMessage({ id: "s657a0fb", defaultMessage: "Outdated" }) },
            { value: "translated", label: /* i18n: Option of the Languages screen's status filter: pages whose translation is up to date. */ intl.formatMessage({ id: "jnhvjbiy", defaultMessage: "Translated" }) },
          ]}
          value={filter}
          onChange={(value) => setFilter(value as PageFilter)}
        />
        <div className="i18n-toolbar__search">
          <Input
            type="search"
            // i18n: Screen reader name of the Pages tab's search box.
            aria-label={intl.formatMessage({ id: "z8bwf178", defaultMessage: "Filter pages" })}
            // i18n: Placeholder of the Pages tab's search box. URLs are page addresses.
            placeholder={intl.formatMessage({ id: "fw7fgn7x", defaultMessage: "Search pages or URLs…" })}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          compact
          // i18n: Empty state of the Languages screen's Pages tab when the filter and search leave no page.
          title={intl.formatMessage({ id: "odzb2ods", defaultMessage: "No pages match this filter" })}
          // i18n: Empty state of the Languages screen's Pages tab when the filter and search leave no page.
          body={intl.formatMessage({ id: "a5bl50rc", defaultMessage: "Try switching the status filter or clearing the search box." })}
        />
      ) : (
        <div className="i18n-table-wrap">
          <table className="i18n-table">
            <thead>
              <tr>
                <th>{/* i18n: Column heading of the Languages screen's Pages table: the page. */ intl.formatMessage({ id: "t87m44k3", defaultMessage: "Page" })}</th>
                <th>
                  {intl.formatMessage(
                    // i18n: Column heading of the Languages screen's Pages table: the page's address in the default language. {code} is that language's code (for example “en”).
                    { id: "pa7ztmia", defaultMessage: "Default URL ({code})" },
                    { code: overview.config.defaultLocale },
                  )}
                </th>
                <th>
                  {intl.formatMessage(
                    // i18n: Column heading of the Languages screen's Pages table: the page's address in the chosen language. {code} is that language's code (for example “es”).
                    { id: "y50rra1v", defaultMessage: "Localized URL ({code})" },
                    { code: activeLocale.code },
                  )}
                </th>
                <th>{/* i18n: Column heading of the Languages screen's Pages table: the translation's status. */ intl.formatMessage({ id: "g2yzg1vc", defaultMessage: "Status" })}</th>
                <th aria-label={/* i18n: Screen reader name of the column of buttons in a table on the Languages screen. */ intl.formatMessage({ id: "x5ixrj4c", defaultMessage: "Actions" })} />
              </tr>
            </thead>
            <tbody>
              {rows.map((page) => {
                const variant = page.variants[activeLocale.code];
                const state: TranslationState = variant?.state ?? "missing";
                const badge = STATE_BADGE[state];
                const rowKey = `${page.sourcePath}:${activeLocale.code}`;

                return (
                  <tr key={page.sourcePath}>
                    <td>
                      <div className="i18n-page-cell">
                        <span className="i18n-page-cell__title">{page.title}</span>
                        <span className="i18n-page-cell__col">{page.collectionLabel}</span>
                      </div>
                    </td>
                    <td>
                      <span className="i18n-url">{page.sourceUrl ?? page.sourceSlug}</span>
                    </td>
                    <td>
                      <span className="i18n-url">
                        {variant?.url ?? `/${activeLocale.prefix}/${page.sourceSlug === "index" ? "" : `${page.sourceSlug}/`}`}
                      </span>
                    </td>
                    <td>
                      <Badge tone={badge.tone}>{intl.formatMessage(badge.label)}</Badge>
                    </td>
                    <td>
                      <div className="i18n-row-actions">
                        <Button
                          variant="secondary"
                          size="sm"
                          busy={scaffoldingKey === rowKey}
                          // i18n: A page's Edit manually button on the Languages screen while its translation opens.
                          busyLabel={intl.formatMessage({ id: "d81kte4w", defaultMessage: "Opening…" })}
                          onClick={() => void openManual(page, activeLocale.code)}
                        >
                          {/* i18n: Button on a page's row on the Languages screen: open its translation to write by hand, beside the original. */ intl.formatMessage({ id: "wohka3ea", defaultMessage: "Edit manually" })}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onTranslatePage(page, activeLocale.code)}
                        >
                          {/* i18n: Button on a page's row on the Languages screen: translate it with AI. */ intl.formatMessage({ id: "caaeo07p", defaultMessage: "Translate" })}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TranslationMemoryTab({ siteId, overview }: { siteId: string; overview: I18nOverview }) {
  const intl = useIntl();
  const { data, loading, error, refetch } = useI18nMemory(siteId, true);
  const targetLocales = overview.locales.filter((l) => !l.isDefault);
  const [search, setSearch] = useState("");
  const [localeFilter, setLocaleFilter] = useState("all");
  const [newTargetLocale, setNewTargetLocale] = useState(targetLocales[0]?.code ?? "es");
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    if (targetLocales.length && !targetLocales.some((l) => l.code === newTargetLocale)) {
      setNewTargetLocale(targetLocales[0]!.code);
    }
  }, [targetLocales, newTargetLocale]);

  const persist = async (entries: TranslationMemoryEntry[]) => {
    setSaving(true);
    setSaveError(null);
    try {
      const payload: TranslationMemoryFile = { version: 1, entries };

      await api("PUT /api/sites/:siteId/i18n/memory", { params: { siteId }, body: payload });
      invalidate(i18nKeys.memory(siteId));
      invalidate(i18nKeys.overview(siteId));
      await refetch();
    } catch (reason) {
      setSaveError(reason);
    } finally {
      setSaving(false);
    }
  };

  const addEntry = async () => {
    if (!newSource.trim() || !newTarget.trim()) return;
    const current = data?.entries ?? [];
    const next: TranslationMemoryEntry = {
      id: `tm-${Date.now().toString(36)}`,
      sourceLocale: overview.config.defaultLocale,
      targetLocale: newTargetLocale,
      source: newSource.trim(),
      target: newTarget.trim(),
      updatedAt: new Date().toISOString(),
    };

    await persist([next, ...current]);
    setNewSource("");
    setNewTarget("");
  };

  const removeEntry = async (id: string) => {
    await persist((data?.entries ?? []).filter((item) => item.id !== id));
  };

  if (loading && !data) return <Skeleton lines={5} />;
  if (error && !data) return <ErrorState compact title={/* i18n: Error on the Languages screen's Translation memory tab (glossary term: saved translations). */ intl.formatMessage({ id: "d0e0hv3z", defaultMessage: "Couldn’t load Translation Memory" })} error={error} onRetry={() => void refetch()} />;

  const entries = data?.entries ?? [];
  const q = search.trim().toLowerCase();
  const visible = entries.filter((item) => {
    if (localeFilter !== "all" && item.targetLocale.toLowerCase() !== localeFilter.toLowerCase()) return false;
    if (q && !item.source.toLowerCase().includes(q) && !item.target.toLowerCase().includes(q)) return false;
    return true;
  });

  return (
    <div className="i18n-inline-stack">
      {saveError ? <ErrorState compact title={/* i18n: Error on the Languages screen's Translation memory tab (glossary term: saved translations). */ intl.formatMessage({ id: "gbgrhi9j", defaultMessage: "Couldn’t save Translation Memory" })} error={saveError} /> : null}
      <p className="i18n-panel__lede">
        {intl.formatMessage(
          /* i18n: At the top of the Languages screen's Translation memory tab (glossary term: saved translations). {file}
             is a file name in code type; <strong> is bold. “Pills” are the small buttons that insert a saved translation. */
          { id: "dl1q7s7t", defaultMessage: "Stored in <code>{file}</code>. Exact matches are reused automatically for <strong>0 AI credits ($0.00)</strong> and offered as one-click pills while editing manually." },
          {
            file: /* i18n-ignore: a file name */ "galley/i18n/memory.json",
            code: (chunks) => <span className="g-mono">{chunks}</span>,
            strong: (chunks) => <strong>{chunks}</strong>,
          },
        )}
      </p>

      <div className="i18n-add-form">
        <Field
          label={intl.formatMessage(
            // i18n: Label of the Translation memory tab's field for the original text. {code} is the default language's code (for example “en”).
            { id: "i8ezht4t", defaultMessage: "Source ({code})" },
            { code: overview.config.defaultLocale },
          )}
        >
          <Input
            value={newSource}
            onChange={(e) => setNewSource(e.target.value)}
            // i18n: Placeholder of the Translation memory tab's original text field: a sample phrase from a site, in the site's default language.
            placeholder={intl.formatMessage({ id: "o9ju82b8", defaultMessage: "Get in touch" })}
          />
        </Field>
        <Field label={/* i18n: Label of the Translation memory tab's menu of the site's content languages. */ intl.formatMessage({ id: "iip50qc7", defaultMessage: "Target language" })}>
          <Select
            // i18n: Screen reader name of the Translation memory tab's menu: the language of the saved translation being added.
            aria-label={intl.formatMessage({ id: "dj936gua", defaultMessage: "Target language for new memory entry" })}
            options={(targetLocales.length ? targetLocales : overview.locales).map((l) => ({ value: l.code, label: `${l.label} (${l.code})` }))}
            value={newTargetLocale}
            onChange={(value) => setNewTargetLocale(value)}
          />
        </Field>
        <Field label={/* i18n: Label of the Translation memory tab's field for the translated text. */ intl.formatMessage({ id: "vb9v23cw", defaultMessage: "Translation" })}>
          <Input
            value={newTarget}
            onChange={(e) => setNewTarget(e.target.value)}
            // i18n: Placeholder of the Translation memory tab's translated text field: the sample “Get in touch” in another language (Spanish here). Use a language other than yours.
            placeholder={intl.formatMessage({ id: "qbr2tktx", defaultMessage: "Ponte en contacto" })}
          />
        </Field>
        <Button
          variant="secondary"
          busy={saving}
          // i18n: A Translation memory or Glossary add button while it saves.
          busyLabel={intl.formatMessage({ id: "pdhdvu4k", defaultMessage: "Saving…" })}
          disabled={!newSource.trim() || !newTarget.trim()}
          onClick={() => void addEntry()}
        >
          {/* i18n: Button on the Translation memory tab that saves a pair of original and translated text (a segment). */ intl.formatMessage({ id: "n87s13x6", defaultMessage: "Add segment" })}
        </Button>
      </div>

      <div className="i18n-toolbar">
        <Select
          // i18n: Screen reader name of the Translation memory tab's language filter.
          aria-label={intl.formatMessage({ id: "oqoks80n", defaultMessage: "Filter memory by language" })}
          options={[
            { value: "all", label: /* i18n: Option of the Translation memory tab's language filter: every content language of the site. */ intl.formatMessage({ id: "n411sjqx", defaultMessage: "All languages" }) },
            ...targetLocales.map((l) => ({ value: l.code, label: `${l.label} (${l.code})` })),
          ]}
          value={localeFilter}
          onChange={(value) => setLocaleFilter(value)}
        />
        <div className="i18n-toolbar__search">
          <Input
            type="search"
            // i18n: Screen reader name of the Translation memory tab's search box.
            aria-label={intl.formatMessage({ id: "acn8e6qs", defaultMessage: "Search memory" })}
            // i18n: Placeholder of the Translation memory tab's search box. Segments are saved pairs of original and translated text.
            placeholder={intl.formatMessage({ id: "dcquq21v", defaultMessage: "Search saved segments…" })}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Tag variant="outline">
          {intl.formatMessage(
            // i18n: Tag on the Translation memory tab: how many pairs of original and translated text (segments) are saved. {count} is the number. English says “segments” for any number.
            { id: "wpyjt0h7", defaultMessage: "{count, plural, one {# saved segments} other {# saved segments}}" },
            { count: entries.length },
          )}
        </Tag>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          compact
          // i18n: Empty state of the Translation memory tab (glossary term: saved translations).
          title={intl.formatMessage({ id: "wz35cx5w", defaultMessage: "No saved memory segments yet" })}
          // i18n: Empty state of the Translation memory tab. Translation Memory is a glossary term.
          body={intl.formatMessage({ id: "po5i9qss", defaultMessage: "Automatic translations fill Translation Memory automatically, or add recurring phrases above." })}
        />
      ) : (
        <div className="i18n-table-wrap">
          <table className="i18n-table">
            <thead>
              <tr>
                <th>{/* i18n: Column heading of the Translation memory table: the two language codes, from and to. */ intl.formatMessage({ id: "awhoamr7", defaultMessage: "Pair" })}</th>
                <th>{/* i18n: Column heading of the Translation memory table: the original text. */ intl.formatMessage({ id: "vw847a1i", defaultMessage: "Source" })}</th>
                <th>{/* i18n: Column heading of the Translation memory table: the translated text. */ intl.formatMessage({ id: "nvj6ukjo", defaultMessage: "Translation" })}</th>
                <th aria-label={/* i18n: Screen reader name of the column of buttons in a table on the Languages screen. */ intl.formatMessage({ id: "fa56h08k", defaultMessage: "Actions" })} />
              </tr>
            </thead>
            <tbody>
              {visible.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    <Tag variant="mono">
                      {entry.sourceLocale} → {entry.targetLocale}
                    </Tag>
                  </td>
                  <td>{entry.source}</td>
                  <td>{entry.target}</td>
                  <td>
                    <div className="i18n-row-actions">
                      <Button variant="quiet" size="sm" icon="trash" disabled={saving} onClick={() => void removeEntry(entry.id)}>
                        {/* i18n: Button on a Translation memory row that deletes that saved translation. */ intl.formatMessage({ id: "v3b8ys0j", defaultMessage: "Remove" })}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function GlossaryTab({ siteId, overview }: { siteId: string; overview: I18nOverview }) {
  const intl = useIntl();
  const { data, loading, error, refetch } = useI18nGlossary(siteId, true);
  const targetLocales = overview.locales.filter((l) => !l.isDefault);
  const [term, setTerm] = useState("");
  const [doNotTranslate, setDoNotTranslate] = useState(true);
  const [note, setNote] = useState("");
  const [preferredLocale, setPreferredLocale] = useState(targetLocales[0]?.code ?? "es");
  const [preferredText, setPreferredText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const persist = async (terms: GlossaryTerm[]) => {
    setSaving(true);
    setSaveError(null);
    try {
      const payload: GlossaryFile = { version: 1, terms };

      await api("PUT /api/sites/:siteId/i18n/glossary", { params: { siteId }, body: payload });
      invalidate(i18nKeys.glossary(siteId));
      invalidate(i18nKeys.overview(siteId));
      await refetch();
    } catch (reason) {
      setSaveError(reason);
    } finally {
      setSaving(false);
    }
  };

  const addTerm = async () => {
    if (!term.trim()) return;
    const next: GlossaryTerm = {
      id: `term-${Date.now().toString(36)}`,
      term: term.trim(),
      ...(doNotTranslate ? { doNotTranslate: true } : {}),
      ...(!doNotTranslate && preferredText.trim() ? { translations: { [preferredLocale]: preferredText.trim() } } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    };

    await persist([...(data?.terms ?? []), next]);
    setTerm("");
    setPreferredText("");
    setNote("");
  };

  const toggleDnt = async (id: string) => {
    await persist(
      (data?.terms ?? []).map((item) => (item.id === id ? { ...item, doNotTranslate: !item.doNotTranslate } : item))
    );
  };

  const removeTerm = async (id: string) => {
    await persist((data?.terms ?? []).filter((item) => item.id !== id));
  };

  if (loading && !data) return <Skeleton lines={4} />;
  if (error && !data) return <ErrorState compact title={/* i18n: Error on the Languages screen's Glossary tab (glossary term: the site's terms for translation). */ intl.formatMessage({ id: "vs2hiz8g", defaultMessage: "Couldn’t load glossary" })} error={error} onRetry={() => void refetch()} />;

  const terms = data?.terms ?? [];

  return (
    <div className="i18n-inline-stack">
      {saveError ? <ErrorState compact title={/* i18n: Error on the Languages screen's Glossary tab (glossary term: the site's terms for translation). */ intl.formatMessage({ id: "rb8iva2c", defaultMessage: "Couldn’t save glossary" })} error={saveError} /> : null}
      <p className="i18n-panel__lede">
        {intl.formatMessage(
          /* i18n: At the top of the Languages screen's Glossary tab (glossary term: the site's terms for translation).
             {file} is a file name in code type. A prompt is what is sent to the AI. */
          { id: "zuhwofx0", defaultMessage: "Stored in <code>{file}</code>. Brand names and preferred translations are injected into every automatic translation prompt." },
          { file: /* i18n-ignore: a file name */ "galley/i18n/glossary.json", code: (chunks) => <span className="g-mono">{chunks}</span> },
        )}
      </p>

      <div className="i18n-add-form">
        <Field label={/* i18n: Label of the Glossary tab's field for a word or name the site's translations treat a set way. */ intl.formatMessage({ id: "o0n9vp1e", defaultMessage: "Term" })}>
          <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder={/* i18n-ignore: a sample product name */ "Galley"} />
        </Field>
        <Field label={/* i18n: Label of the Glossary tab's choice of how a term is translated. */ intl.formatMessage({ id: "bfwaq2rq", defaultMessage: "Rule" })}>
          <Checkbox
            checked={doNotTranslate}
            onChange={setDoNotTranslate}
            // i18n: Checkbox on the Glossary tab: the term stays as it is in every translation.
            label={intl.formatMessage({ id: "aovt753s", defaultMessage: "Do not translate" })}
          />
        </Field>
        {!doNotTranslate && targetLocales.length > 0 ? (
          <>
            <Field label={/* i18n: Label of the Glossary tab's menu of the site's content languages (not this app's language). */ intl.formatMessage({ id: "rpegmyhd", defaultMessage: "Language" })}>
              <Select
                // i18n: Screen reader name of the Glossary tab's menu: the site's content language the preferred translation is for.
                aria-label={intl.formatMessage({ id: "glbs1vgx", defaultMessage: "Glossary preferred language" })}
                options={targetLocales.map((l) => ({ value: l.code, label: `${l.label} (${l.code})` }))}
                value={preferredLocale}
                onChange={(value) => setPreferredLocale(value)}
              />
            </Field>
            <Field label={/* i18n: Label of the Glossary tab's field for how the term should be translated into the chosen language. */ intl.formatMessage({ id: "ulvbgeti", defaultMessage: "Preferred translation" })}>
              <Input
                value={preferredText}
                onChange={(e) => setPreferredText(e.target.value)}
                // i18n: Placeholder of the Glossary tab's preferred translation field: a sample word in another language (Spanish here, “Prueba”, a test). Use a language other than yours.
                placeholder={intl.formatMessage({ id: "qoq4re3y", defaultMessage: "Prueba" })}
              />
            </Field>
          </>
        ) : null}
        <Field label={/* i18n: Label of the Glossary tab's field for a note about the term, sent to the AI with it. */ intl.formatMessage({ id: "kvvqfyus", defaultMessage: "Note (optional)" })}>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            // i18n: Placeholder of the Glossary tab's note field: a sample note about a term.
            placeholder={intl.formatMessage({ id: "acce8vjs", defaultMessage: "Product name" })}
          />
        </Field>
        <Button
          variant="secondary"
          busy={saving}
          // i18n: A Translation memory or Glossary add button while it saves.
          busyLabel={intl.formatMessage({ id: "ksgjqg1p", defaultMessage: "Saving…" })}
          disabled={!term.trim()}
          onClick={() => void addTerm()}
        >
          {/* i18n: Button on the Glossary tab that adds the term. */ intl.formatMessage({ id: "ziufb2yw", defaultMessage: "Add term" })}
        </Button>
      </div>

      {terms.length === 0 ? (
        <EmptyState
          compact
          // i18n: Empty state of the Glossary tab (glossary term: the site's terms for translation).
          title={intl.formatMessage({ id: "stv7uq82", defaultMessage: "No glossary terms yet" })}
          // i18n: Empty state of the Glossary tab.
          body={intl.formatMessage({ id: "u3cqle0w", defaultMessage: "Add brand names, product names, or terminology rules to keep translations consistent." })}
        />
      ) : (
        <div className="i18n-table-wrap">
          <table className="i18n-table">
            <thead>
              <tr>
                <th>{/* i18n: Column heading of the Glossary table: the word or name. */ intl.formatMessage({ id: "ep6fyi79", defaultMessage: "Term" })}</th>
                <th>{/* i18n: Column heading of the Glossary table: how the term is translated. */ intl.formatMessage({ id: "jd9s868u", defaultMessage: "Rule" })}</th>
                <th>{/* i18n: Column heading of the Glossary table: the note about the term. */ intl.formatMessage({ id: "sci8fvg5", defaultMessage: "Note" })}</th>
                <th aria-label={/* i18n: Screen reader name of the column of buttons in a table on the Languages screen. */ intl.formatMessage({ id: "e6j7d34b", defaultMessage: "Actions" })} />
              </tr>
            </thead>
            <tbody>
              {terms.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.term}</strong>
                  </td>
                  <td>
                    {item.doNotTranslate ? (
                      <Badge tone="info">{/* i18n: Badge in the Glossary table: the term stays as it is in every translation. Keep it short. */ intl.formatMessage({ id: "ww0teesb", defaultMessage: "Do not translate" })}</Badge>
                    ) : item.translations && Object.keys(item.translations).length > 0 ? (
                      <div className="i18n-quick-picks">
                        {Object.entries(item.translations).map(([loc, val]) => (
                          <Tag key={loc} variant="mono">
                            {loc}: {val}
                          </Tag>
                        ))}
                      </div>
                    ) : (
                      <Badge tone="neutral">{/* i18n: Badge in the Glossary table: the term has only a note for the AI, no set translation. Keep it short. */ intl.formatMessage({ id: "wzrehg27", defaultMessage: "Context note" })}</Badge>
                    )}
                  </td>
                  <td>{item.note ?? "—"}</td>
                  <td>
                    <div className="i18n-row-actions">
                      <Button variant="secondary" size="sm" disabled={saving} onClick={() => void toggleDnt(item.id)}>
                        {item.doNotTranslate
                          ? /* i18n: Button on a Glossary row: let translations translate the term. */ intl.formatMessage({ id: "i6sm6ou3", defaultMessage: "Allow translation" })
                          : /* i18n: Button on a Glossary row: keep the term exactly as written in every translation. */ intl.formatMessage({ id: "bt1bke3e", defaultMessage: "Keep verbatim" })}
                      </Button>
                      <Button variant="quiet" size="sm" icon="trash" disabled={saving} onClick={() => void removeTerm(item.id)}>
                        {/* i18n: Button on a Glossary row that deletes the term. */ intl.formatMessage({ id: "grlw3dvv", defaultMessage: "Remove" })}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function RoutingSetupTab({
  siteId,
  overview,
  canManage,
  onSaved,
}: {
  siteId: string;
  overview: I18nOverview;
  canManage: boolean;
  onSaved: () => void;
}) {
  const intl = useIntl();
  const [strategy, setStrategy] = useState<I18nStrategy>(overview.config.strategy ?? "folder");
  const [prefixDefault, setPrefixDefault] = useState(Boolean(overview.config.prefixDefaultLocale));
  const [localizeSlugs, setLocalizeSlugs] = useState(overview.config.localizeSlugs !== false);
  const [saving, setSaving] = useState(false);
  const [syncingAstro, setSyncingAstro] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setStrategy(overview.config.strategy ?? "folder");
    setPrefixDefault(Boolean(overview.config.prefixDefaultLocale));
    setLocalizeSlugs(overview.config.localizeSlugs !== false);
  }, [overview.config]);

  const save = async (syncAstroConfig: boolean) => {
    if (syncAstroConfig) setSyncingAstro(true);
    else setSaving(true);
    setError(null);
    try {
      await api("PUT /api/sites/:siteId/i18n/config", {
        params: { siteId },
        body: {
          defaultLocale: overview.config.defaultLocale,
          locales: overview.config.locales,
          strategy,
          prefixDefaultLocale: prefixDefault,
          localizeSlugs,
          syncAstroConfig,
        },
      });
      onSaved();
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
      setSyncingAstro(false);
    }
  };

  // i18n-ignore: code
  const snippet = `---\nimport { LocaleHead, LanguageSelector } from "@galleycms/astro/components";\n---\n<head>\n  <LocaleHead />\n</head>\n<header>\n  <LanguageSelector />\n</header>`;

  const copySnippet = () => {
    void navigator.clipboard?.writeText(snippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="i18n-setup-grid">
      <section className="i18n-panel">
        <h2 className="i18n-panel__title">{/* i18n: Heading on the Languages screen's “Language selector & URLs” tab. Slugs are the last part of a page's address. */ intl.formatMessage({ id: "fkxfzq3e", defaultMessage: "URL slugs & file layout" })}</h2>
        <p className="i18n-panel__lede">
          {/* i18n: Under the “URL slugs & file layout” heading on the Languages screen. Git stays as it is; Proof is the screen of changes waiting to be published (glossary term). */ intl.formatMessage({ id: "yc2efvl4", defaultMessage: "Controls how translated files are stored in Git and how localized URLs are built. Changes land in Proof." })}
        </p>
        {error ? <ErrorState compact title={/* i18n: Error on the Languages screen when its address and file settings can't be saved. */ intl.formatMessage({ id: "lxgsmafl", defaultMessage: "Couldn’t update language settings" })} error={error} /> : null}
        <Field label={/* i18n: Label of the menu of how translated pages' files are laid out in the site. */ intl.formatMessage({ id: "wzgh5f6u", defaultMessage: "File organization" })}>
          <Select
            // i18n: Screen reader name of the menu of how translated pages' files are laid out in the site.
            aria-label={intl.formatMessage({ id: "gp3248q3", defaultMessage: "File organization strategy" })}
            disabled={!canManage}
            options={[
              { value: "folder", label: /* i18n: Option of the file organization menu: one folder per language. The file path is an example: keep it, or use a translated page name. */ intl.formatMessage({ id: "yhjrvty1", defaultMessage: "Folder per language (es/precios.md)" }) },
              { value: "suffix", label: /* i18n: Option of the file organization menu: the language code in each file's name. The file name is an example: keep it, or use a translated page name. */ intl.formatMessage({ id: "t53zvgxd", defaultMessage: "Filename suffix (precios.es.md)" }) },
            ]}
            value={strategy}
            onChange={(value) => setStrategy(value as I18nStrategy)}
          />
        </Field>
        <Toggle
          checked={localizeSlugs}
          disabled={!canManage}
          onChange={setLocalizeSlugs}
          // i18n: Switch on the Languages screen: give each language's pages addresses in that language.
          label={intl.formatMessage({ id: "oc4693ie", defaultMessage: "Localize URL slugs" })}
          description={intl.formatMessage(
            /* i18n: Under the “Localize URL slugs” switch. The addresses are an English one and its Spanish one; you may use an
               example in your language. {home} is the address pattern of a language's home page, /<locale>/, in code. */
            { id: "kzr9wwwo", defaultMessage: "Translate page slugs per language (/pricing/ ↔ /es/precios/). Home pages always stay at {home}." },
            { home: /* i18n-ignore: an address pattern */ "/<locale>/" },
          )}
        />
        <Toggle
          checked={prefixDefault}
          disabled={!canManage}
          onChange={setPrefixDefault}
          label={intl.formatMessage(
            // i18n: Switch on the Languages screen: put the default language's pages under its own prefix too. {code} is that language's code (for example “en”).
            { id: "j3p68z0d", defaultMessage: "Prefix default language (/{code}/…)" },
            { code: overview.config.defaultLocale },
          )}
          // i18n: Under the “Prefix default language” switch. /pricing/ is a sample address.
          description={intl.formatMessage({ id: "ckyti1u5", defaultMessage: "Off keeps the default language at the root (/pricing/); on puts every language under its own prefix." })}
        />
        {canManage ? (
          <div className="i18n-quick-picks">
            <Button
              variant="secondary"
              busy={saving}
              // i18n: The Save URL settings button while it saves.
              busyLabel={intl.formatMessage({ id: "kqzgae4t", defaultMessage: "Saving…" })}
              onClick={() => void save(false)}
            >
              {/* i18n: Button on the Languages screen that saves the address and file settings. */ intl.formatMessage({ id: "tqfjs4b7", defaultMessage: "Save URL settings" })}
            </Button>
            {overview.hasAstroConfig ? (
              <Button
                variant="secondary"
                busy={syncingAstro}
                // i18n: The Sync Astro i18n config button while it writes.
                busyLabel={intl.formatMessage({ id: "f5fx8v5v", defaultMessage: "Syncing…" })}
                onClick={() => void save(true)}
              >
                {/* i18n: Button on the Languages screen that writes these language settings into the site's Astro config file too. Astro stays as it is; i18n is the usual short form of internationalization. */ intl.formatMessage({ id: "pqvdvnnu", defaultMessage: "Sync Astro i18n config" })}
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="i18n-panel">
        <h2 className="i18n-panel__title">{/* i18n: Heading on the Languages screen: adding a language menu and hreflang tags (code that tells search engines about each language's version of a page) to the site. hreflang stays as it is. */ intl.formatMessage({ id: "asrvfdlc", defaultMessage: "Language selector & hreflang tags" })}</h2>
        <p className="i18n-panel__lede">
          {intl.formatMessage(
            /* i18n: Under the “Language selector & hreflang tags” heading. Each <code> shows code, kept as it is: {localeHead}
               and {languageSelector} are components to add to the site, {head} is the page's head element, {hreflang} and
               {xDefault} are link attributes, {manifest} is a file name. */
            {
              id: "gw4cgpuq",
              defaultMessage:
                "Drop <code>{localeHead}</code> into your layout <code>{head}</code> for automatic <code>{hreflang}</code> links (including <code>{xDefault}</code>) and <code>{languageSelector}</code> into your header or footer. Both read <code>{manifest}</code> so translated slugs link directly to their counterparts.",
            },
            {
              localeHead: /* i18n-ignore: code */ "<LocaleHead />",
              head: /* i18n-ignore: code */ "<head>",
              hreflang: /* i18n-ignore: code */ "hreflang",
              xDefault: /* i18n-ignore: code */ "x-default",
              languageSelector: /* i18n-ignore: code */ "<LanguageSelector />",
              manifest: /* i18n-ignore: a file name */ "galley/i18n/manifest.json",
              code: (chunks) => <span className="g-mono">{chunks}</span>,
            },
          )}
        </p>
        <pre className="i18n-code">
          <code>{snippet}</code>
        </pre>
        <div>
          <Button variant="secondary" size="sm" icon="copy" onClick={copySnippet}>
            {copied
              ? /* i18n: The Copy Astro snippet button for a moment after it copied. */ intl.formatMessage({ id: "ktyz94th", defaultMessage: "Copied" })
              : /* i18n: Button that copies the code above (for an Astro site; Astro stays as it is). */ intl.formatMessage({ id: "uboe3lgx", defaultMessage: "Copy Astro snippet" })}
          </Button>
        </div>
      </section>
    </div>
  );
}

/** /sites/:siteId/languages — Languages, coverage matrix, TM, Glossary & Astro selector setup. */
export function LanguagesScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const may = useMay();
  const canManage = may("PUT /api/sites/:siteId/i18n/config");
  const { data: overview, loading, error, refetch } = useI18nOverview(siteId);
  const [tab, setTab] = useState<TabId>("pages");
  const [addOpen, setAddOpen] = useState(false);
  const [translateState, setTranslateState] = useState<{
    open: boolean;
    locales?: string[];
    paths?: string[];
    scopeLabel?: string;
  }>({ open: false });

  // i18n: Heading, breadcrumb and window title of Languages, the screen for the site's content languages (glossary term; not this app's Language setting).
  const screenName = intl.formatMessage({ id: "dr3bqmmr", defaultMessage: "Languages" });
  useTopBar({ crumbs: [{ label: screenName }] });

  const refreshAll = () => {
    invalidate(i18nKeys.overview(siteId));
    void refetch();
  };

  const handleAddLocale = async (locale: I18nLocaleConfig) => {
    if (!overview) return;
    await api("PUT /api/sites/:siteId/i18n/config", {
      params: { siteId },
      body: {
        ...overview.config,
        locales: [...overview.config.locales, locale],
      },
    });
    refreshAll();
  };

  const handleRemoveLocale = async (code: string) => {
    if (!overview) return;
    await api("PUT /api/sites/:siteId/i18n/config", {
      params: { siteId },
      body: {
        ...overview.config,
        locales: overview.config.locales.filter((l) => l.code.toLowerCase() !== code.toLowerCase()),
      },
    });
    refreshAll();
  };

  if (loading && !overview) {
    return (
      <div className="app-screen" aria-busy="true">
        <div className="app-screen__inner">
          <PageHeader title={screenName} />
          <Skeleton lines={6} />
        </div>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="app-screen">
        <div className="app-screen__inner">
          <PageHeader title={screenName} />
          <ErrorState title={/* i18n: Error on the Languages screen when the site's content languages can't be read. */ intl.formatMessage({ id: "lj5d7215", defaultMessage: "Couldn’t load languages" })} error={error} onRetry={() => void refetch()} />
        </div>
      </div>
    );
  }

  if (!overview) return null;

  const targetLocales = overview.locales.filter((l) => !l.isDefault);
  const existingCodes = new Set(overview.locales.map((l) => l.code.toLowerCase()));
  const needsAttentionCount = targetLocales.reduce((sum, l) => sum + l.missing + l.outdated, 0);

  const addLanguage = canManage ? (
    <Button variant="secondary" icon="plus" onClick={() => setAddOpen(true)}>
      {/* i18n: Button on the Languages screen that opens the Add a language dialog (a content language of the site). */ intl.formatMessage({ id: "agcz8rd1", defaultMessage: "Add language" })}
    </Button>
  ) : null;

  return (
    <div className="app-screen">
      <div className="app-screen__inner">
        <PageHeader
          title={screenName}
          // i18n: Under the Languages screen's heading.
          description={intl.formatMessage({ id: "pqbmyhlz", defaultMessage: "Translate pages, edit them beside the original, and keep each language’s addresses in step." })}
          actions={
            targetLocales.length ? (
              <>
                {addLanguage}
                <Button variant="secondary" icon="languages" onClick={() => setTranslateState({ open: true })}>
                  {/* i18n: Button on the Languages screen that opens the dialog to translate the whole site with AI. */ intl.formatMessage({ id: "esyxdfe0", defaultMessage: "Translate site…" })}
                </Button>
              </>
            ) : null
          }
        />

        <div className="i18n-screen">
          {overview.astroDetected ? (
            <p className="i18n-panel__lede">
              {intl.formatMessage(
                /* i18n: On the Languages screen when the site's languages were read from its Astro config. {count} is how many;
                   English says “languages” for any number. {file} is the config file's name pattern, in code type. */
                { id: "y6iiwc8s", defaultMessage: "{count, plural, one {Detected # languages automatically from <code>{file}</code>.} other {Detected # languages automatically from <code>{file}</code>.}}" },
                { count: overview.locales.length, file: /* i18n-ignore: a file name pattern */ "astro.config.*", code: (chunks) => <span className="g-mono">{chunks}</span> },
              )}
            </p>
          ) : null}

          <section className="i18n-cards" aria-label={/* i18n: Screen reader name of the Languages screen's cards, one per content language of the site. */ intl.formatMessage({ id: "zkoslnz0", defaultMessage: "Configured languages" })}>
            {overview.locales.map((locale: I18nLocaleSummary) => {
              const translatedPct = locale.total > 0 ? Math.round((locale.translated / locale.total) * 100) : 100;
              const outdatedPct = locale.total > 0 ? Math.round((locale.outdated / locale.total) * 100) : 0;
              const pendingCount = locale.missing + locale.outdated;

              return (
                <article key={locale.code} className={`i18n-card ${locale.isDefault ? "i18n-card--default" : ""}`}>
                  <div className="i18n-card__head">
                    <div className="i18n-card__title">
                      <span className="i18n-card__label">{locale.label}</span>
                      <div className="i18n-card__meta">
                        <span className="g-mono">{locale.code}</span>
                        <span>·</span>
                        <span className="g-mono">{locale.urlPattern}</span>
                        {locale.direction === "rtl" ? <Tag variant="outline">{/* i18n-ignore: an acronym kept in every language (right to left) */}RTL</Tag> : null}
                      </div>
                    </div>
                    {locale.isDefault ? (
                      <Badge tone="info">{/* i18n: Badge on the Languages screen's card for the site's default content language. Keep it short. */ intl.formatMessage({ id: "fqr86nap", defaultMessage: "Default" })}</Badge>
                    ) : (
                      <Badge tone={pendingCount === 0 ? "success" : "neutral"}>{locale.percent}%</Badge>
                    )}
                  </div>

                  {locale.isDefault ? null : (
                    <>
                      <div className="i18n-card__bar" aria-hidden="true">
                        <span className="i18n-card__bar-fill" style={{ inlineSize: `${translatedPct}%` }} />
                        {outdatedPct > 0 ? <span className="i18n-card__bar-outdated" style={{ inlineSize: `${outdatedPct}%` }} /> : null}
                      </div>

                      <div className="i18n-card__stats">
                        <span>
                          {intl.formatMessage(
                            // i18n: On a language's card on the Languages screen. {count} is how many pages have an up-to-date translation.
                            { id: "si1wmlfp", defaultMessage: "{count, plural, one {# translated} other {# translated}}" },
                            { count: locale.translated },
                          )}
                        </span>
                        {locale.outdated > 0 ? (
                          <span>
                            ·{" "}
                            {intl.formatMessage(
                              // i18n: On a language's card on the Languages screen. {count} is how many pages have a translation made from an older version of the original.
                              { id: "ynaeu0in", defaultMessage: "{count, plural, one {# outdated} other {# outdated}}" },
                              { count: locale.outdated },
                            )}
                          </span>
                        ) : null}
                        {locale.missing > 0 ? (
                          <span>
                            ·{" "}
                            {intl.formatMessage(
                              // i18n: On a language's card on the Languages screen. {count} is how many pages have no translation yet.
                              { id: "qxvjp4n0", defaultMessage: "{count, plural, one {# missing} other {# missing}}" },
                              { count: locale.missing },
                            )}
                          </span>
                        ) : null}
                      </div>

                      <div className="i18n-card__actions">
                        <Button variant="secondary" size="sm" onClick={() => setTranslateState({ open: true, locales: [locale.code] })}>
                          {pendingCount > 0
                            ? intl.formatMessage(
                                // i18n: Button on a language's card that opens the translate dialog for that language. {count} is how many pages are missing or outdated.
                                { id: "oa6xu2xb", defaultMessage: "{count, plural, one {Translate # missing…} other {Translate # missing…}}" },
                                { count: pendingCount },
                              )
                            : /* i18n: Button on a language's card, when every page is translated: opens the translate dialog to translate again. */ intl.formatMessage({ id: "doy6amfh", defaultMessage: "Re-translate…" })}
                        </Button>
                        {canManage ? (
                          <Button variant="quiet" size="sm" onClick={() => void handleRemoveLocale(locale.code)}>
                            {/* i18n: Button on a language's card that removes the language from the site's settings. */ intl.formatMessage({ id: "bwjyd04b", defaultMessage: "Remove" })}
                          </Button>
                        ) : null}
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </section>

          {targetLocales.length === 0 ? (
            <EmptyState
              // i18n: Empty state of the Languages screen while the site has only one content language.
              title={intl.formatMessage({ id: "wk9cc8r6", defaultMessage: "Add a second language to start translating" })}
              // i18n: Empty state of the Languages screen while the site has only one content language.
              body={intl.formatMessage({ id: "szctv3n4", defaultMessage: "Every page then appears here with its translation and its address in that language." })}
              actions={addLanguage}
            />
          ) : (
            <div>
              <Tabs
                // i18n: Screen reader name of the Languages screen's tabs.
                label={intl.formatMessage({ id: "tt0tozz2", defaultMessage: "Language workspace" })}
                idBase="i18n"
                value={tab}
                onChange={(next) => setTab(next as TabId)}
                items={[
                  {
                    id: "pages",
                    // i18n: Tab on the Languages screen: every page and its translation. Keep it short.
                    label: intl.formatMessage({ id: "rrxzcu7l", defaultMessage: "Pages" }),
                    count: needsAttentionCount > 0 ? needsAttentionCount : overview.totalSourcePages,
                    quietCount: needsAttentionCount === 0,
                  },
                  { id: "memory", label: /* i18n: Tab on the Languages screen. Glossary term (saved pairs of original and translated text). Keep it short. */ intl.formatMessage({ id: "j0qswfyy", defaultMessage: "Translation memory" }), count: overview.memoryCount, quietCount: true },
                  { id: "glossary", label: /* i18n: Tab on the Languages screen. Glossary term (the site's terms that translations keep or render a set way). Keep it short. */ intl.formatMessage({ id: "onixflbs", defaultMessage: "Glossary" }), count: overview.glossaryCount, quietCount: true },
                  { id: "setup", label: /* i18n: Tab on the Languages screen: the site's language menu and the addresses of each language's pages. Keep it short. */ intl.formatMessage({ id: "m0lnqnl2", defaultMessage: "Language selector & URLs" }) },
                ]}
              />

              <TabPanel idBase="i18n" id="pages" value={tab}>
                <PagesMatrixTab
                  siteId={siteId}
                  overview={overview}
                  onTranslatePage={(page, localeCode) =>
                    setTranslateState({
                      open: true,
                      locales: [localeCode],
                      paths: [page.sourcePath],
                      scopeLabel: page.title,
                    })
                  }
                />
              </TabPanel>

              <TabPanel idBase="i18n" id="memory" value={tab}>
                <TranslationMemoryTab siteId={siteId} overview={overview} />
              </TabPanel>

              <TabPanel idBase="i18n" id="glossary" value={tab}>
                <GlossaryTab siteId={siteId} overview={overview} />
              </TabPanel>

              <TabPanel idBase="i18n" id="setup" value={tab}>
                <RoutingSetupTab siteId={siteId} overview={overview} canManage={canManage} onSaved={refreshAll} />
              </TabPanel>
            </div>
          )}
        </div>
      </div>

      <AddLanguageDialog open={addOpen} onClose={() => setAddOpen(false)} existingCodes={existingCodes} onAdd={handleAddLocale} />

      <TranslateDialog
        siteId={siteId}
        open={translateState.open}
        onClose={() => setTranslateState({ open: false })}
        locales={overview.locales}
        initialLocales={translateState.locales}
        paths={translateState.paths}
        scopeLabel={translateState.scopeLabel}
        defaultTranslateSlugs={overview.config.localizeSlugs !== false}
        onFinished={refreshAll}
      />
    </div>
  );
}
