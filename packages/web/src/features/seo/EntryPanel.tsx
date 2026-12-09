import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { FieldPath } from "@galley/core/types";
import type { Finding, WriteKind } from "@galley/core/seo/types";
import "./seo.css";
import { api } from "@/lib/api";
import { message } from "@/lib/intl";
import { useShows } from "@/lib/may";
import { useQuery } from "@/lib/query";
import { useSite } from "@/lib/stores/site";
import { useForm, useFormState, useFormValue } from "@/features/content/form/context";
import { Badge, Field, Icon, Input, Skeleton, Textarea } from "@/ui";
import { BatchDialog } from "./BatchDialog";
import { FindingRow } from "./FindingRow";
import { SEVERITY } from "./logic";
import { ResultPreview } from "./ResultPreview";
import { useFixes, visibilityKeys } from "./useVisibility";

const OPEN_KEY = "galley.seo-panel-open";

/** For screen readers, after a count on the panel's badges ("2 must fix"): what the findings counted are. */
const COUNTED = {
  // i18n: Screen reader text after a number on a badge in the editor's Search & AI panel: how many findings must be fixed (“2 must fix”).
  must: message({ id: "l5dp2sn2", defaultMessage: "{count, plural, other {must fix}}" }),
  // i18n: Screen reader text after a number on a badge in the editor's Search & AI panel: how many findings should be fixed (“2 should fix”).
  should: message({ id: "ulwk2w8l", defaultMessage: "{count, plural, other {should fix}}" }),
  // i18n: Screen reader text after a number on a badge in the editor's Search & AI panel: how many suggestions there are. English keeps “idea” for any number (“3 idea”).
  idea: message({ id: "gpjdvkcg", defaultMessage: "{count, plural, other {idea}}" }),
} as const;

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** A field of the entry as plain text, edited through the form's normal saving. */
function useTextField(path: FieldPath | undefined) {
  const { store } = useForm();
  const value = useFormValue(path ?? ["\u0000none"]);

  return {
    value: typeof value === "string" ? value : "",
    set: (next: string) => path && store.actions.edit(path, next, { required: false }),
    commit: () => path && store.actions.commit(path),
  };
}

/**
 * The editor's compact Search & AI panel: how this page would likely show in
 * search results (editable in place, saved like any field), and this page's
 * findings with their fixes. No scores, no keyword meters.
 */
export function EntryPanel() {
  const intl = useIntl();
  const showsVisibility = useShows()("visibility");
  const { siteId, entryPath } = useForm();
  const hash = useFormState((state) => state.hash);
  const [open, setOpen] = useState(readOpen);
  const [batch, setBatch] = useState<WriteKind | null>(null);
  const production = useSite((s) => s.detail?.model.urls.production);
  const connected = useQuery(["settings"], () => api("GET /api/settings")).data?.secrets.some((secret) => secret.name === "anthropic" && secret.configured) ?? false;
  const audit = useQuery(visibilityKeys.entry(siteId, entryPath), () => api("GET /api/sites/:siteId/visibility/entry", { params: { siteId }, query: { path: entryPath } }), { enabled: open });
  const { fix, busy } = useFixes(siteId, audit.refetch);
  const preview = audit.data?.preview;
  const title = useTextField(preview?.titleField);
  const description = useTextField(preview?.descriptionField);

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_KEY, open ? "1" : "0");
    } catch {
      // Private mode: the panel just doesn't remember.
    }
  }, [open]);
  // Saved edits change the file: check this page again once they land.
  useEffect(() => {
    if (open && audit.data) void audit.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the stored file changes
  }, [hash]);

  const counts = audit.data?.counts;
  const total = counts ? counts.must + counts.should + counts.idea : 0;
  // The site may wrap the title ("{title} · Site"): show the typed title inside the same wrapper.
  const storedTitle = audit.data && preview?.titleFrom === "rendered" ? audit.data.title : null;
  const shownTitle = preview ? (storedTitle && preview.title.includes(storedTitle) ? preview.title.replace(storedTitle, title.value) : preview.titleField ? title.value : preview.title) : "";
  const shownDescription = preview?.descriptionField ? description.value || (preview.descriptionFrom === "rendered" ? preview.description : "") : (preview?.description ?? "");
  // i18n-ignore: the stand-in host the server writes into a sample address when the site has no address of its own.
  const placeholderHost = "your-site";
  const address = preview?.address.replace(/^your-site/, (() => {
    try {
      return production ? new URL(production).host.replace(/^www\./, "") : placeholderHost;
    } catch {
      return placeholderHost;
    }
  })());

  return (
    <section className="app-card seo-entry" aria-labelledby="seo-entry-title">
      <h3 className="seo-entry__heading">
        <button type="button" className="seo-entry__toggle" aria-expanded={open} onClick={() => setOpen(!open)} id="seo-entry-title">
          <Icon name={open ? "chevron-down" : "chevron-right"} />
          <span className="seo-entry__label">{/* i18n: Title of the Search & AI panel in the editor, beside a page's fields. Glossary term (the Search & AI screen). */ intl.formatMessage({ id: "zvh5zhlw", defaultMessage: "Search & AI" })}</span>
          {counts && total ? (
            <span className="seo-entry__counts">
              {(["must", "should", "idea"] as const)
                .filter((severity) => counts[severity])
                .map((severity) => (
                  <Badge key={severity} tone={SEVERITY[severity].tone}>
                    {counts[severity]}
                    <span className="g-sr"> {intl.formatMessage(COUNTED[severity], { count: counts[severity] })}</span>
                  </Badge>
                ))}
            </span>
          ) : counts ? (
            <Badge tone="success">{/* i18n: Badge in the editor's Search & AI panel when the page has no findings. Keep it short. */ intl.formatMessage({ id: "ysjnn1lt", defaultMessage: "In good shape" })}</Badge>
          ) : null}
        </button>
      </h3>
      {open ? (
        <div className="seo-entry__body">
          {audit.loading ? (
            <Skeleton lines={4} />
          ) : !audit.data ? (
            <p className="g-error-text">
              {intl.formatMessage(
                // i18n: Error in the editor's Search & AI panel. {error} is the error's own text (it may be empty, and may be in English).
                { id: "i82buzmj", defaultMessage: "Couldn’t check this page. {error}" },
                { error: audit.error instanceof Error ? audit.error.message : "" },
              )}
            </p>
          ) : (
            <>
              <ResultPreview
                compact
                title={shownTitle}
                address={address ?? ""}
                description={shownDescription}
                note={
                  preview?.titleFrom === "rendered"
                    ? /* i18n: Under the search result sketch in the editor's Search & AI panel: the title and description were read from the page itself. */ intl.formatMessage({ id: "tewx45o7", defaultMessage: "Title and description as the page sends them." })
                    : /* i18n: Under the search result sketch in the editor's Search & AI panel: the title comes from the page's fields; the site may add its own name to it. */ intl.formatMessage({ id: "eeo84qtq", defaultMessage: "From the content; the site may add its name to the title." })
                }
              />
              {preview?.titleField ? (
                <Field
                  label={/* i18n: Field label in the editor's Search & AI panel: the page's title. */ intl.formatMessage({ id: "oaxop1vv", defaultMessage: "Title" })}
                  hint={`${preview.titleWidth > preview.titleLimit ? `${/* i18n: Hint under the Title field in the editor's Search & AI panel, before “Shown in search results and browser tabs.”, when the title is likely too wide for a search result. */ intl.formatMessage({ id: "sba8jv8b", defaultMessage: "Likely cut short in results." })} ` : ""}${/* i18n: Hint under the Title field in the editor's Search & AI panel. */ intl.formatMessage({ id: "i78evmgh", defaultMessage: "Shown in search results and browser tabs." })}`}
                >
                  <Input size="sm" value={title.value} onChange={(event) => title.set(event.target.value)} onBlur={title.commit} />
                </Field>
              ) : null}
              {preview?.descriptionField ? (
                <Field
                  label={/* i18n: Field label in the editor's Search & AI panel: the page's description, the short text search engines show under its title. */ intl.formatMessage({ id: "ss1r7ban", defaultMessage: "Description shown in results" })}
                  hint={/* i18n: Hint under the description field in the editor's Search & AI panel. */ intl.formatMessage({ id: "uczh0uh9", defaultMessage: "One or two plain sentences about this page." })}
                >
                  <Textarea value={description.value} maxRows={4} onChange={(event) => description.set(event.target.value)} onBlur={description.commit} />
                </Field>
              ) : null}
              {audit.data.findings.length ? (
                <ul className="seo-findings seo-findings--compact">
                  {audit.data.findings.map((finding: Finding) => (
                    <FindingRow key={finding.id} finding={finding} siteId={siteId} connected={connected} fixing={busy.has(finding.id)} onFix={(item) => void fix([item])} onWrite={(item) => setBatch(item.write ?? null)} onPage />
                  ))}
                </ul>
              ) : (
                <p className="seo-entry__clean">{/* i18n: The editor's Search & AI panel when the page has no findings. */ intl.formatMessage({ id: "jmwp0kgn", defaultMessage: "Nothing to fix on this page." })}</p>
              )}
              <p className="seo-entry__foot">
                {audit.data.rendering.source === "none" ? `${/* i18n: Foot of the editor's Search & AI panel when no preview runs: the page was checked from its content files only. Followed by the link “The whole site”. */ intl.formatMessage({ id: "wc1sa4uw", defaultMessage: "Checked from the content; start the preview to check the page as sent." })} ` : ""}
                {showsVisibility ? (
                  <Link className="g-link" to={`/sites/${encodeURIComponent(siteId)}/visibility`}>
                    {/* i18n: Link at the foot of the editor's Search & AI panel to the Search & AI screen, which checks every page. */ intl.formatMessage({ id: "jf2yaljt", defaultMessage: "The whole site" })}
                  </Link>
                ) : null}
              </p>
            </>
          )}
        </div>
      ) : null}
      <BatchDialog siteId={siteId} open={batch !== null} kind={batch} paths={[entryPath]} onClose={() => setBatch(null)} onFinished={() => void audit.refetch()} />
    </section>
  );
}
