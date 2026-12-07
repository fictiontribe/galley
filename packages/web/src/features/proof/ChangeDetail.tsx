import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { FileChange } from "@galley/core/types";
import { ProofDetailAdditions } from "@/additions/places";
import { PreviewPane } from "@/features/preview/PreviewPane";
import { Badge, TabPanel, Tabs, buttonClass, type TabItem } from "@/ui";
import { message } from "@/lib/intl";
import { GROUP_LABELS, firstChangedText, groupOf } from "./changes";
import { useChangeName, useCollections } from "./useNames";
import { SourceView } from "./SourceView";
import { WhatChanged } from "./WhatChanged";

export type ProofView = "what" | "page" | "source";

const STATUS = {
  added: { label: /* i18n: Chip beside a change's name on Proof: the page or file is new since the last publish. Short. */ message({ id: "cnrlwf83", defaultMessage: "New" }), tone: "insert" },
  modified: { label: /* i18n: Chip beside a change's name on Proof: the page or file was edited since the last publish. Short. */ message({ id: "w4g1zii1", defaultMessage: "Edited" }), tone: "change" },
  deleted: { label: /* i18n: Chip beside a change's name on Proof: the page or file was deleted since the last publish. Short. */ message({ id: "nx4c9cah", defaultMessage: "Deleted" }), tone: "delete" },
} as const;

const noop = () => undefined;

/** One change in three views: in content terms, on the page beside the live site, and as source lines. */
export function ChangeDetail({ siteId, change, view, onView }: { siteId: string; change: FileChange; view: ProofView; onView: (view: ProofView) => void }) {
  const intl = useIntl();
  const pageUrl = change.url && change.status !== "deleted" ? change.url : null;
  const items: TabItem[] = [
    { id: "what", label: /* i18n: Tab on Proof showing one change in plain words: fields, text and images before and after. Short. */ intl.formatMessage({ id: "bju8fq0t", defaultMessage: "What changed" }) },
    ...(pageUrl ? [{ id: "page", label: /* i18n: Tab on Proof showing the changed page in the preview, beside the live site. Short. */ intl.formatMessage({ id: "p06p78en", defaultMessage: "On the page" }) }] : []),
    { id: "source", label: /* i18n: Tab on Proof showing the file's changed lines (for people who read code). Short. */ intl.formatMessage({ id: "ec79aow0", defaultMessage: "Source" }) },
  ];
  const current: ProofView = view === "page" && !pageUrl ? "what" : view;
  const status = STATUS[change.status];
  const name = useChangeName()(change);
  const group = groupOf(change, useCollections());

  return (
    <article className="proof-detail" aria-labelledby="proof-detail-title">
      <header className="proof-detail__head">
        <div className="proof-detail__titles">
          <p className="g-eyebrow">{intl.formatMessage(GROUP_LABELS[group])}</p>
          <h2 id="proof-detail-title" className="g-title proof-detail__title">
            {name}
          </h2>
          <p className="proof-detail__summary">
            <Badge tone={status.tone}>{intl.formatMessage(status.label)}</Badge>
            <span>{change.summary}</span>
          </p>
          <ProofDetailAdditions siteId={siteId} path={change.path} />
        </div>
        {change.kind === "content" && change.status !== "deleted" ? (
          <Link className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/edit?path=${encodeURIComponent(change.path)}`}>
            {/* i18n: Button on Proof that opens the changed page in the editor. Short. */ intl.formatMessage({ id: "uw6sf5fb", defaultMessage: "Open in editor" })}
          </Link>
        ) : null}
      </header>
      <Tabs label={/* i18n: Screen reader name of Proof's tabs that show one change three ways (What changed, On the page, Source). */ intl.formatMessage({ id: "frpx98y1", defaultMessage: "How to see this change" })} idBase="proof-view" items={items} value={current} onChange={(id) => onView(id as ProofView)} className="proof-detail__tabs" />
      <TabPanel idBase="proof-view" id="what" value={current} className="proof-detail__panel">
        <WhatChanged key={change.path} siteId={siteId} change={change} />
      </TabPanel>
      {pageUrl ? (
        <TabPanel idBase="proof-view" id="page" value={current} className="proof-detail__panel proof-detail__panel--page">
          <PreviewPane siteId={siteId} urlPath={pageUrl} onNavigate={noop} mode="split" editable={false} highlight={firstChangedText(change) ?? undefined} />
        </TabPanel>
      ) : null}
      <TabPanel idBase="proof-view" id="source" value={current} className="proof-detail__panel">
        <SourceView key={change.path} siteId={siteId} change={change} />
      </TabPanel>
    </article>
  );
}
