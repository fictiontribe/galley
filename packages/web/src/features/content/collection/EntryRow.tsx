import { memo, useEffect, useRef, type RefObject } from "react";
import { Link } from "react-router-dom";
import { useIntl } from "react-intl";
import type { EntrySummary, MediaConfig } from "@galley/core/types";
import { rawFileUrl } from "@/lib/api";
import { relativeTime, saidAsDate } from "@/lib/format";
import { Badge, Icon, Menu, Tag, cx, type MenuItem } from "@/ui";
import { thumbnailSource } from "@/features/media/mediaPaths";
import { ListRowAdditions, useHasListRowAdditions } from "@/additions/places";

export interface RowColumns {
  thumb: boolean;
  /** Shown when the entries carry an author. */
  author: boolean;
  date: boolean;
}

export interface EntryRowProps {
  siteId: string;
  entry: EntrySummary;
  index: number;
  top: number;
  columns: RowColumns;
  active: boolean;
  media: MediaConfig | null;
  onActivate: (index: number) => void;
  onDelete: (entry: EntrySummary) => void;
  /** Where the live/preview page opens, or null. */
  siteUrl: (path: string) => string | null;
  /** Opens the page itself instead (a hosted install's preview goes through its entry); absent: `siteUrl` in a new tab. */
  openSite?: (path: string) => void;
  /** Set when keyboard movement wants the active row focused once it is on screen (it may still be loading). */
  focusRequest?: RefObject<boolean>;
}

function displayDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function StatusBadges({ entry }: { entry: Pick<EntrySummary, "status" | "draft"> }) {
  const intl = useIntl();
  return (
    <>
      {entry.draft ? <Tag variant="outline">{/* i18n: Tag on an entry marked as a draft in the site's content (not shown on the site). Short. */ intl.formatMessage({ id: "cktm2ng3", defaultMessage: "Draft" })}</Tag> : null}
      {entry.status === "added" ? <Badge tone="insert">{/* i18n: Badge on an entry added since the last publish. Short. */ intl.formatMessage({ id: "bdb8sumb", defaultMessage: "New" })}</Badge> : null}
      {entry.status === "modified" ? <Badge tone="change">{/* i18n: Badge on an entry changed since the last publish. Short. */ intl.formatMessage({ id: "tfrulysk", defaultMessage: "Edited" })}</Badge> : null}
      {entry.status === "deleted" ? <Badge tone="delete">{/* i18n: Badge on an entry deleted since the last publish. Short. */ intl.formatMessage({ id: "oyrfrvkm", defaultMessage: "Deleted" })}</Badge> : null}
    </>
  );
}

/** One entry in the collection list: a link that opens the editor, plus a menu. */
export const EntryRow = memo(function EntryRow({ siteId, entry, index, top, columns, active, media, onActivate, onDelete, siteUrl, openSite, focusRequest }: EntryRowProps) {
  const intl = useIntl();
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!active || !focusRequest?.current) return;
    focusRequest.current = false;
    link.current?.focus({ preventScroll: true });
  }, [active, focusRequest]);
  const href = `/sites/${siteId}/edit?path=${encodeURIComponent(entry.path)}`;
  const thumb = columns.thumb && entry.image ? thumbnailSource(entry.image, media, (path) => rawFileUrl(siteId, path)) : null;
  const live = entry.url ? siteUrl(entry.url) : null;
  const items: MenuItem[] = [
    { id: "open", label: /* i18n: Item in an entry's menu in a collection's list: open it in the editor. Short. */ intl.formatMessage({ id: "n8yedmub", defaultMessage: "Open" }), icon: "page", onSelect: () => document.getElementById(`row-${index}`)?.click() },
    { id: "site", label: /* i18n: Item in an entry's menu in a collection's list: open its page on the site in a new tab. Short. */ intl.formatMessage({ id: "mfi9r76a", defaultMessage: "Open on the site" }), icon: "external", disabled: !live, onSelect: () => live && (openSite && entry.url ? openSite(entry.url) : window.open(live, "_blank", "noopener")) },
    { kind: "separator", id: "sep" },
    { id: "delete", label: /* i18n: Item in an entry's menu in a collection's list: delete it (asks first). Short. */ intl.formatMessage({ id: "be4r4skl", defaultMessage: "Delete…" }), icon: "trash", tone: "danger", disabled: entry.status === "deleted", onSelect: () => onDelete(entry) },
  ];

  const withAdditions = useHasListRowAdditions();
  const title = (
    <Link ref={link} id={`row-${index}`} to={href} className="app-row__main app-row__link" tabIndex={active ? 0 : -1} onFocus={() => onActivate(index)}>
      <span className={cx("app-row__title", entry.titleSource === "filename" && "app-row__title--guess")}>{entry.title}</span>
      <span className="app-row__url">{entry.url ?? entry.slug}</span>
    </Link>
  );

  return (
    <div className={cx("app-row", active && "app-row--active")} style={{ top }} role="listitem" onMouseDown={() => onActivate(index)}>
      {columns.thumb ? <span className="app-row__thumb">{thumb ? <img src={thumb} alt="" loading="lazy" /> : <Icon name="image" />}</span> : null}
      {withAdditions ? (
        <span className="app-row__with-additions">
          {title}
          <span className="app-row__additions">
            <ListRowAdditions siteId={siteId} path={entry.path} />
          </span>
        </span>
      ) : (
        title
      )}
      {columns.author ? (
        <span className="app-row__author" title={entry.author}>
          {entry.author ?? "—"}
        </span>
      ) : null}
      {columns.date ? <span className="app-row__date">{entry.date ? displayDate(entry.date) : "—"}</span> : null}
      <span
        className="app-row__status"
        title={
          saidAsDate(entry.modifiedAt)
            ? /* i18n: Tooltip of an entry's status in a collection's list. {when} is a date and time, such as “12 Mar, 14:05”. */ intl.formatMessage({ id: "v4tgucvg", defaultMessage: "Changed {when}" }, { when: relativeTime(entry.modifiedAt) })
            : /* i18n: Tooltip of an entry's status in a collection's list. {when} is how long ago, such as “2 min ago” or “yesterday”. */ intl.formatMessage({ id: "zg0bpp8f", defaultMessage: "Changed {when}" }, { when: relativeTime(entry.modifiedAt) })
        }
      >
        <StatusBadges entry={entry} />
      </span>
      <Menu
        // i18n: Screen reader name of an entry's menu in a collection's list. {title} is the entry's title.
        label={intl.formatMessage({ id: "ghg9x0sx", defaultMessage: "{title} options" }, { title: entry.title })}
        placement="bottom-end"
        items={items}
        trigger={(props) => (
          <button {...props} type="button" tabIndex={active ? 0 : -1} className="g-btn g-btn--quiet g-btn--sm g-btn--icon app-row__menu" aria-label={/* i18n: Screen reader name of the button that opens an entry's menu in a collection's list. {title} is the entry's title. */ intl.formatMessage({ id: "ks9mjdnn", defaultMessage: "More for {title}" }, { title: entry.title })}>
            <Icon name="more" />
          </button>
        )}
      />
    </div>
  );
});
