import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { FormListItem } from "@galley/core/api";
import { count } from "@/lib/format";
import { Badge, Icon, Menu, type MenuItem } from "@/ui";
import { isLayout } from "../logic/fieldTypes";
import { providerName } from "../logic/providers";
import { Mark, providerMark } from "../file/Mark";
import { useNameOf } from "@/lib/names";

export interface FormRowProps {
  siteId: string;
  /** The form as the list's one request describes it. */
  item: FormListItem;
  /** Submissions not read yet, for a form that sends to the inbox and someone who may read it; otherwise undefined. */
  unread?: number;
  onDuplicate: (item: FormListItem) => void;
  onDelete: (item: FormListItem) => void;
}

function UsedOn({ siteId, pages }: { siteId: string; pages: FormListItem["pages"] }) {
  const name = useNameOf();
  if (pages.length === 0) return <span className="g-faint">Not used on any page yet</span>;
  return (
    <span>
      Used on{" "}
      {pages.slice(0, 3).map((page, index) => (
        <span key={page.path}>
          {index > 0 ? ", " : ""}
          <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(page.path)}`}>
            {name(page)}
          </Link>
        </span>
      ))}
      {pages.length > 3 ? ` and ${pages.length - 3} more` : ""}
    </span>
  );
}

/** "Inbox and HubSpot", "Inbox, HubSpot, and a webhook", with each name a node (the inbox can be a link). */
function joinNodes(items: ReactNode[]): ReactNode {
  return items.map((item, index) => (
    <Fragment key={index}>
      {index === 0 ? "" : items.length === 2 ? " and " : index === items.length - 1 ? ", and " : ", "}
      {item}
    </Fragment>
  ));
}

/** One form in the list: its name, where submissions go, its fields, its status, and where it's used. */
export function FormRow({ siteId, item: summary, unread, onDuplicate, onDelete }: FormRowProps) {
  const form = summary.definition;
  const formId = summary.id;
  const to = `/sites/${siteId}/forms/${encodeURIComponent(formId)}`;
  const inbox =
    unread === undefined ? null : (
      <Link className="g-link" to={`/sites/${siteId}/inbox?form=${encodeURIComponent(formId)}`}>
        {providerName("galley")}
        {unread > 0 ? <strong>{` · ${unread.toLocaleString()} unread`}</strong> : null}
      </Link>
    );
  const providers = form ? form.destinations.map((destination) => (destination.provider === "galley" && inbox ? inbox : providerName(destination.provider))) : [];
  const fieldCount = form ? form.fields.filter((field) => !isLayout(field)).length : 0;
  const items: MenuItem[] = [
    { id: "duplicate", label: "Duplicate", icon: "copy", onSelect: () => onDuplicate(summary) },
    { kind: "separator", id: "sep" },
    { id: "delete", label: "Delete form…", icon: "trash", tone: "danger", onSelect: () => onDelete(summary) },
  ];
  return (
    <li className="kit-row">
      <div className="kit-row__main">
        <Link to={to} className="kit-row__name">
          {form?.name || summary.title || formId}
        </Link>
        <span className="g-field__key">{formId}</span>
        {summary.status === "added" ? (
          <Badge tone="insert">New</Badge>
        ) : summary.status === "modified" ? (
          <Badge tone="change">Edited</Badge>
        ) : null}
      </div>
      <div className="kit-row__goes">
        {form ? (
          form.destinations.length ? (
            <>
              <span className="kit-row__marks">
                {form.destinations.map((destination, index) => (
                  <Mark key={index} text={providerMark(destination.provider)} size="sm" />
                ))}
              </span>
              <span>{joinNodes(providers)}</span>
            </>
          ) : (
            <span className="g-error-text">Goes nowhere yet</span>
          )
        ) : (
          <span className="g-error-text">{summary.problem ?? "This form’s file can’t be read."}</span>
        )}
      </div>
      <span className="kit-row__count">{form ? count(fieldCount, "field") : null}</span>
      <span className="kit-row__used">
        <UsedOn siteId={siteId} pages={summary.pages} />
      </span>
      <Menu
        label={`${form?.name || formId} options`}
        items={items}
        placement="bottom-end"
        trigger={(props) => (
          <button {...props} type="button" className="g-btn g-btn--quiet g-btn--sm g-btn--icon" aria-label={`More for ${form?.name || formId}`}>
            <Icon name="more" />
          </button>
        )}
      />
    </li>
  );
}
