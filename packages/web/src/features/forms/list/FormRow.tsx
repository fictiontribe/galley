import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { FormListItem } from "@galley/core/api";
import { formatListToParts } from "@galley/core/lists";
import { Badge, Icon, Menu, type MenuItem } from "@/ui";
import { isLayout } from "../logic/fieldTypes";
import { providerName } from "../logic/providers";
import { Mark, providerMark } from "../file/Mark";
import { inEnglish } from "@/lib/format";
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
  const intl = useIntl();
  const name = useNameOf();
  if (pages.length === 0) return <span className="g-faint">{/* i18n: Forms list: in a form's Pages column when no page shows it. */ intl.formatMessage({ id: "a8x7aeyl", defaultMessage: "Not used on any page yet" })}</span>;
  const links = pages.slice(0, 3).map((page) => (
    <Link key={page.path} className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(page.path)}`}>
      {name(page)}
    </Link>
  ));
  const list = inEnglish() ? links.flatMap((link, index) => (index > 0 ? [", ", link] : [link])) : intl.formatList(links, { style: "narrow" });
  return (
    <span>
      {pages.length > 3
        ? /* i18n: Forms list: a form's Pages column. {pages} is the names of the first three pages that show it, as links in a list; {more} is how many other pages show it. */ intl.formatMessage(
            { id: "dlsyz6mh", defaultMessage: "Used on {pages} and {more, plural, one {# more} other {# more}}" },
            { pages: list, more: pages.length - 3 },
          )
        : /* i18n: Forms list: a form's Pages column. {pages} is the names of the pages that show it (up to three), as links in a list. */ intl.formatMessage(
            { id: "euyizsli", defaultMessage: "Used on {pages}" },
            { pages: list },
          )}
    </span>
  );
}

/** One form in the list: its name, where submissions go, its fields, its status, and where it's used. */
export function FormRow({ siteId, item: summary, unread, onDuplicate, onDelete }: FormRowProps) {
  const intl = useIntl();
  const form = summary.definition;
  const formId = summary.id;
  const to = `/sites/${siteId}/forms/${encodeURIComponent(formId)}`;
  const unreadText = unread
    ? /* i18n: Forms list: after “Inbox” in a form's Where submissions go column, how many of its submissions are unread. Short; English has no noun. */ intl.formatMessage(
        { id: "axc799mv", defaultMessage: "{count, plural, other {# unread}}" },
        { count: unread },
      )
    : null;
  const inbox =
    unread === undefined ? null : (
      <Link key="inbox" className="g-link" to={`/sites/${siteId}/inbox?form=${encodeURIComponent(formId)}`}>
        {providerName("galley")}
        {unreadText ? (
          <strong>
            {" · "}
            {unreadText}
          </strong>
        ) : null}
      </Link>
    );
  const providers = (form?.destinations ?? []).map((destination) => {
    const name = providerName(destination.provider);
    return destination.provider === "galley" && inbox ? { text: unreadText ? `${name} · ${unreadText}` : name, node: inbox } : { text: name, node: name };
  });
  let nextProvider = 0;
  const providerList = formatListToParts(intl.locale, providers.map((provider) => provider.text)).map((part) => (part.type === "element" ? providers[nextProvider++]!.node : part.value));
  const fieldCount = form ? form.fields.filter((field) => !isLayout(field)).length : 0;
  const items: MenuItem[] = [
    { id: "duplicate", label: /* i18n: Forms list: a form's menu item that makes a copy of it. Short. */ intl.formatMessage({ id: "max3u2kc", defaultMessage: "Duplicate" }), icon: "copy", onSelect: () => onDuplicate(summary) },
    { kind: "separator", id: "sep" },
    { id: "delete", label: /* i18n: Forms list: a form's menu item that asks before deleting it. Short. */ intl.formatMessage({ id: "uu85gd5t", defaultMessage: "Delete form…" }), icon: "trash", tone: "danger", onSelect: () => onDelete(summary) },
  ];
  return (
    <li className="kit-row">
      <div className="kit-row__main">
        <Link to={to} className="kit-row__name">
          {form?.name || summary.title || formId}
        </Link>
        <span className="g-field__key">{formId}</span>
        {summary.status === "added" ? (
          <Badge tone="insert">{/* i18n: Forms list: tag beside a form whose file is new, not yet published. Short. */ intl.formatMessage({ id: "rfd4lmm3", defaultMessage: "New" })}</Badge>
        ) : summary.status === "modified" ? (
          <Badge tone="change">{/* i18n: Forms list: tag beside a form with changes not yet published. Short. */ intl.formatMessage({ id: "oaxicsgl", defaultMessage: "Edited" })}</Badge>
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
              <span>{providerList}</span>
            </>
          ) : (
            <span className="g-error-text">{/* i18n: Forms list: in a form's Where submissions go column when it has no destination. */ intl.formatMessage({ id: "hw8p3owk", defaultMessage: "Goes nowhere yet" })}</span>
          )
        ) : (
          <span className="g-error-text">{summary.problem ?? /* i18n: Forms list: in place of where a form sends, when its file can't be read and the server gave no reason. */ intl.formatMessage({ id: "g7eewvn4", defaultMessage: "This form’s file can’t be read." })}</span>
        )}
      </div>
      <span className="kit-row__count">
        {form ? /* i18n: Forms list: a form's Fields column. */ intl.formatMessage({ id: "c1vpul0k", defaultMessage: "{count, plural, one {# field} other {# fields}}" }, { count: fieldCount }) : null}
      </span>
      <span className="kit-row__used">
        <UsedOn siteId={siteId} pages={summary.pages} />
      </span>
      <Menu
        // i18n: Forms list: screen reader label of a form's menu (Duplicate, Delete form…). {name} is the form's name.
        label={intl.formatMessage({ id: "pn9ohbbk", defaultMessage: "{name} options" }, { name: form?.name || formId })}
        items={items}
        placement="bottom-end"
        trigger={(props) => (
          <button
            {...props}
            type="button"
            className="g-btn g-btn--quiet g-btn--sm g-btn--icon"
            // i18n: Forms list: screen reader label of the button that opens a form's menu. {name} is the form's name.
            aria-label={intl.formatMessage({ id: "ozqv04z5", defaultMessage: "More for {name}" }, { name: form?.name || formId })}
          >
            <Icon name="more" />
          </button>
        )}
      />
    </li>
  );
}
