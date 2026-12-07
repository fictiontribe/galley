import { useState, type DragEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { SiteGroup, SiteSummary } from "@galley/core/types";
import { relativeTime, saidAsDate } from "@/lib/format";
import { currentIntl, message } from "@/lib/intl";
import { useMeta } from "@/lib/stores/meta";
import { usePreview } from "@/lib/stores/preview";
import { Icon, Menu, Tag, cx, type MenuItem } from "@/ui";
import { fileSite, inDesktop, openInNewWindow, revealInFinder, siteTarget } from "@/features/sites/actions";
import { needsAttention, type SiteSection } from "@/features/sites/logic";
import { AttentionChips, Glyph, GroupDot, SiteThumb, hostOf } from "@/features/sites/parts";
import { useTwinLine } from "@/features/sites/store";

/** What a site's menu asks the screen to do (the dialogs live on the screen). */
export interface SiteMenuActions {
  move: (site: SiteSummary) => void;
  note: (site: SiteSummary) => void;
  details: (site: SiteSummary) => void;
  remove: (site: SiteSummary) => void;
  findFolder: () => void;
  /** Go to a screen of the app. */
  go: (to: string) => void;
}

const DRAG_TYPE = "application/x-site-id";

// i18n: Tooltip and screen reader text of the pin mark on a site pinned to the top of the Sites screen. Keep it short.
const PINNED = message({ id: "cfuknmcb", defaultMessage: "Pinned" });

function revealLabel(platform: string): string {
  const intl = currentIntl();
  if (platform === "darwin") return /* i18n: Item in a site's menu on the Sites screen, on a Mac: shows the site's folder in Finder (the Mac's file manager, a product name). */ intl.formatMessage({ id: "blakxgko", defaultMessage: "Show in Finder" });
  if (platform === "win32") return /* i18n: Item in a site's menu on the Sites screen, on Windows: shows the site's folder in File Explorer (use Windows' own name for it in your language). */ intl.formatMessage({ id: "plw4wr3k", defaultMessage: "Show in File Explorer" });
  // i18n: Item in a site's menu on the Sites screen, on Linux: shows the site's folder in the file manager.
  return intl.formatMessage({ id: "hcw5p1a5", defaultMessage: "Show the folder" });
}

function SiteMenu({ site, actions }: { site: SiteSummary; actions: SiteMenuActions }) {
  const intl = useIntl();
  const platform = useMeta((s) => s.meta?.platform ?? "");
  const runPreview = usePreview((s) => s.run);
  const previewState = usePreview((s) => s.bySite[site.id]?.state) ?? site.previewState;
  const running = previewState === "ready" || previewState === "starting" || previewState === "installing";
  const desktop = inDesktop();
  // i18n: Item in a site's menu on the Sites screen (danger): takes the site off this app's list; its folder stays as it is. Remove is a glossary term, not Delete.
  const remove = intl.formatMessage({ id: "muuq7ni4", defaultMessage: "Remove from this app…" });
  const items: MenuItem[] = site.missing
    ? [
        { id: "find", label: /* i18n: Item in the menu of a site whose folder is missing: choose where the folder is now. */ intl.formatMessage({ id: "cb1vva0l", defaultMessage: "Find the folder…" }), icon: "folder", onSelect: actions.findFolder },
        { kind: "separator", id: "s0" },
        { id: "remove", label: remove, icon: "trash", tone: "danger", onSelect: () => actions.remove(site) },
      ]
    : [
        {
          id: "window",
          label: desktop
            ? /* i18n: Item in a site's menu on the Sites screen, in the desktop app: opens the site in a window of its own. */ intl.formatMessage({ id: "su3bajm8", defaultMessage: "Open in a new window" })
            : /* i18n: Item in a site's menu on the Sites screen, in a browser: opens the site in a new browser tab. */ intl.formatMessage({ id: "j0uuw2dk", defaultMessage: "Open in a new tab" }),
          icon: "external",
          onSelect: () => openInNewWindow(site.id),
        },
        ...(site.pendingChanges > 0
          ? [
              {
                id: "proof",
                // i18n: Item in a site's menu on the Sites screen: opens Proof (glossary term), the screen listing the site's changes waiting to be published.
                label: intl.formatMessage({ id: "n6522w9c", defaultMessage: "Proof the changes" }),
                icon: "proof" as const,
                onSelect: () => actions.go(`/sites/${encodeURIComponent(site.id)}/proof`),
              },
            ]
          : []),
        running
          ? { id: "stop", label: /* i18n: Item in a site's menu on the Sites screen: stops the site's preview (glossary term) on this computer. */ intl.formatMessage({ id: "ht2lvz8t", defaultMessage: "Stop the preview" }), icon: "stop", onSelect: () => void runPreview(site.id, "stop").catch(() => undefined) }
          : { id: "start", label: /* i18n: Item in a site's menu on the Sites screen: starts the site's preview (glossary term) on this computer. */ intl.formatMessage({ id: "o4wkoaxr", defaultMessage: "Start the preview" }), icon: "play", onSelect: () => void runPreview(site.id, "start").catch(() => undefined) },
        ...(desktop ? [{ id: "reveal", label: revealLabel(platform), icon: "folder" as const, onSelect: () => void revealInFinder(site) }] : []),
        { kind: "separator", id: "s1" },
        {
          id: "pin",
          label: site.pinned
            ? /* i18n: Item in a pinned site's menu on the Sites screen: stops keeping it at the top. Unpin is a glossary term. */ intl.formatMessage({ id: "hckbs7ve", defaultMessage: "Unpin" })
            : /* i18n: Item in a site's menu on the Sites screen: keeps the site at the top of the list. Pin is a glossary term. */ intl.formatMessage({ id: "jqcdmhg4", defaultMessage: "Pin to the top" }),
          icon: "check",
          onSelect: () => void fileSite(site, { pinned: !site.pinned }),
        },
        { id: "move", label: /* i18n: Item in a site's menu on the Sites screen: opens the dialog that moves the site to another group. Group is a glossary term. */ intl.formatMessage({ id: "iqi7v3sf", defaultMessage: "Move to group…" }), icon: "sites", onSelect: () => actions.move(site) },
        {
          id: "note",
          label: site.note
            ? /* i18n: Item in the menu of a site that has a note (glossary term), on the Sites screen: opens the note to change it. */ intl.formatMessage({ id: "skjixm9e", defaultMessage: "Edit the note…" })
            : /* i18n: Item in a site's menu on the Sites screen: opens the dialog that adds a note (glossary term) to the site. */ intl.formatMessage({ id: "y861j9ow", defaultMessage: "Add a note…" }),
          icon: "posts",
          onSelect: () => actions.note(site),
        },
        { id: "details", label: /* i18n: Item in a site's menu on the Sites screen: opens everything known about the site. Keep it short. */ intl.formatMessage({ id: "kodzkgab", defaultMessage: "Details…" }), icon: "data", onSelect: () => actions.details(site) },
        { kind: "separator", id: "s2" },
        { id: "remove", label: remove, icon: "trash", tone: "danger", onSelect: () => actions.remove(site) },
      ];
  const options = intl.formatMessage(
    // i18n: Screen reader name of a site's “more” button and menu on the Sites screen. {name} is the site's name.
    { id: "eg00kjjc", defaultMessage: "{name} options" },
    { name: site.name },
  );
  return (
    <Menu
      label={options}
      placement="bottom-end"
      items={items}
      trigger={(props) => (
        <button type="button" className="g-btn g-btn--quiet g-btn--sm g-btn--icon sites-menu" aria-label={options} {...props}>
          <Icon name="more" />
        </button>
      )}
    />
  );
}

function dragProps(site: SiteSummary) {
  return {
    draggable: !site.missing,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(DRAG_TYPE, site.id);
      event.dataTransfer.effectAllowed = "move";
    },
  };
}

function SiteName({ site }: { site: SiteSummary }) {
  return site.missing ? (
    <span>{site.name}</span>
  ) : (
    <Link
      to={siteTarget(site.id)}
      className="sites-card__link"
      onClick={(event) => {
        // ⌘/Ctrl-click: a window (desktop) or tab of its own, like any link.
        if (event.metaKey || event.ctrlKey) {
          event.preventDefault();
          openInNewWindow(site.id);
        }
      }}
    >
      {site.name}
    </Link>
  );
}

/** Only when another site has the same name: the folder it lives in (and its group), so the two can be told apart. */
function TwinLine({ site, className }: { site: SiteSummary; className: string }) {
  const twin = useTwinLine(site.id);
  if (!twin) return null;
  return (
    <span className={className} title={site.root}>
      {twin}
    </span>
  );
}

function LiveLine({ site }: { site: SiteSummary }) {
  const intl = useIntl();
  const host = hostOf(site.facts?.liveUrl);
  if (site.missing) {
    return <span className="sites-live sites-live--none">{/* i18n: On a site's card or row on the Sites screen, in place of its live address: the site's folder isn't where it was. */ intl.formatMessage({ id: "dr2gmseo", defaultMessage: "The folder was moved or renamed" })}</span>;
  }
  if (!host) {
    return <span className="sites-live sites-live--none">{/* i18n: On a site's card or row on the Sites screen, in place of its live address (glossary term): the site isn't online yet, or the app doesn't know where. */ intl.formatMessage({ id: "oz0bsar6", defaultMessage: "No live address yet" })}</span>;
  }
  const behind = site.facts?.notLive ?? null;
  return (
    <span className="sites-live" title={site.facts?.liveUrl}>
      <Icon name="globe" />
      <span className="sites-live__host">{host}</span>
      {behind === 0 ? (
        <span className="sites-live__state">{/* i18n: After a site's live address on the Sites screen, in lower case: the live site shows the latest published version. Keep it to a word. */ intl.formatMessage({ id: "s3e52z2h", defaultMessage: "current" })}</span>
      ) : behind && behind > 0 ? (
        <span className="sites-live__state sites-live__state--behind">{/* i18n: After a site's live address on the Sites screen, in lower case: some published versions aren't live yet. Keep it to a word. */ intl.formatMessage({ id: "i865kyg2", defaultMessage: "behind" })}</span>
      ) : null}
    </span>
  );
}

function opened(site: SiteSummary): string {
  const intl = currentIntl();
  if (site.lastOpenedAt <= 0) return /* i18n: On a site's card or row on the Sites screen: the site hasn't been opened in this app. */ intl.formatMessage({ id: "la9ufun1", defaultMessage: "Not opened yet" });
  return saidAsDate(site.lastOpenedAt)
    ? intl.formatMessage(
        // i18n: On a site's card or row on the Sites screen: when the site was last opened in this app. {date} is a date and time, such as “12 Mar, 14:05”.
        { id: "b56znnen", defaultMessage: "Opened {date}" },
        { date: relativeTime(site.lastOpenedAt) },
      )
    : intl.formatMessage(
        // i18n: On a site's card or row on the Sites screen: when the site was last opened in this app. {when} is a time just past, such as “2 min ago” or “yesterday”.
        { id: "aryoktzm", defaultMessage: "Opened {when}" },
        { when: relativeTime(site.lastOpenedAt) },
      );
}

export function SiteCard({ site, group, actions }: { site: SiteSummary; group: SiteGroup | undefined; actions: SiteMenuActions }) {
  const intl = useIntl();
  // The kind of site, not its exact version: that is in Details.
  const framework = site.framework.name;
  return (
    <article className={cx("sites-card", site.missing && "sites-card--missing", needsAttention(site) && "sites-card--attention")} {...dragProps(site)}>
      <div className="sites-card__media">
        <SiteThumb site={site} group={group} />
        {site.pinned ? (
          <span className="sites-card__pin" title={intl.formatMessage(PINNED)}>
            <Glyph name="pin" />
            <span className="g-sr">{intl.formatMessage(PINNED)}</span>
          </span>
        ) : null}
      </div>
      <div className="sites-card__body">
        <h3 className="sites-card__name">
          <SiteName site={site} />
        </h3>
        <TwinLine site={site} className="sites-card__twin" />
        <LiveLine site={site} />
        <AttentionChips site={site} />
        {site.note ? (
          <p className="sites-card__note" title={site.note}>
            {site.note}
          </p>
        ) : null}
      </div>
      <footer className="sites-card__foot">
        <Tag variant="mono">{framework}</Tag>
        <span className="sites-card__meta">{opened(site)}</span>
        <span className="g-toolbar__spacer" />
        <SiteMenu site={site} actions={actions} />
      </footer>
    </article>
  );
}

export function SiteRow({ site, group, actions }: { site: SiteSummary; group: SiteGroup | undefined; actions: SiteMenuActions }) {
  const intl = useIntl();
  // Another site has this name: the folder (and group) take the second line, ahead of the note.
  const twin = useTwinLine(site.id);
  return (
    <li className={cx("sites-row", site.missing && "sites-row--missing")} {...dragProps(site)}>
      <span className="sites-row__grip" aria-hidden="true">
        <Glyph name="grip" />
      </span>
      <SiteThumb site={site} group={group} size="row" />
      <span className="sites-row__main">
        <span className="sites-row__name">
          <SiteName site={site} />
          {site.pinned ? (
            <span className="sites-row__pin" title={intl.formatMessage(PINNED)}>
              <Glyph name="pin" />
              <span className="g-sr">{intl.formatMessage(PINNED)}</span>
            </span>
          ) : null}
        </span>
        {twin ? (
          <span className="sites-row__note sites-row__note--path" title={site.root}>
            {twin}
          </span>
        ) : site.note ? (
          <span className="sites-row__note">{site.note}</span>
        ) : (
          <span className="sites-row__note sites-row__note--path">{site.root}</span>
        )}
      </span>
      <span className="sites-row__chips">
        <AttentionChips site={site} limit={3} />
      </span>
      <span className="sites-row__live">
        <LiveLine site={site} />
      </span>
      <span className="sites-row__opened">{opened(site)}</span>
      <SiteMenu site={site} actions={actions} />
    </li>
  );
}

/**
 * One group: its header (colour, name, counts, fold, its own menu) and its
 * sites. The whole section takes a dropped site.
 */
export function GroupSection({
  section,
  view,
  actions,
  groupActions,
  dragging,
  headless,
}: {
  section: SiteSection;
  view: "cards" | "list";
  actions: SiteMenuActions;
  groupActions: { rename: (group: SiteGroup) => void; remove: (group: SiteGroup) => void; toggle: (group: SiteGroup) => void; drop: (siteId: string, group: SiteGroup | null) => void } | null;
  dragging: boolean;
  /** No groups to tell apart: the sites without a heading over them. */
  headless?: boolean;
}) {
  const intl = useIntl();
  const [over, setOver] = useState(false);
  const group = section.group;
  const collapsed = Boolean(group?.collapsed);
  const title = group?.name ?? /* i18n: Heading on the Sites screen over the sites in no group, after the groups. Group is a glossary term (a set of sites, often one client's). */ intl.formatMessage({ id: "kadaavft", defaultMessage: "Not in a group" });
  const accepts = (event: DragEvent) => event.dataTransfer.types.includes(DRAG_TYPE);
  const groupOptions = group
    ? intl.formatMessage(
        // i18n: Screen reader name of a group's “more” button and menu on the Sites screen. {group} is the group's name.
        { id: "ane75bb8", defaultMessage: "{group} options" },
        { group: group.name },
      )
    : "";
  let body: ReactNode;
  if (section.sites.length === 0) {
    body = (
      <p className="sites-section__empty">
        {!dragging
          ? /* i18n: In an empty group on the Sites screen. “Move to group” is the item in each site's menu (keep it the same as that item, without the “…”). */ intl.formatMessage({ id: "dpt5xag9", defaultMessage: "No sites here yet. Drag one in, or use a site’s menu › Move to group." })
          : group
            ? intl.formatMessage(
                // i18n: In an empty group on the Sites screen while a site is being dragged. {group} is the group's name.
                { id: "x6x36pbp", defaultMessage: "Drop a site here to file it under {group}." },
                { group: group.name },
              )
            : /* i18n: In the empty section of sites in no group on the Sites screen, while a site is being dragged. “Not in a group” is that section's heading. */ intl.formatMessage({ id: "dt3djby1", defaultMessage: "Drop a site here to file it under Not in a group." })}
      </p>
    );
  } else if (view === "cards") {
    body = (
      <div className="sites-grid">
        {section.sites.map((site) => (
          <SiteCard key={site.id} site={site} group={group ?? undefined} actions={actions} />
        ))}
      </div>
    );
  } else {
    body = (
      <ul
        className="sites-rows"
        aria-label={
          group
            ? intl.formatMessage(
                // i18n: Screen reader name of the list of a group's sites on the Sites screen (list view). {group} is the group's name.
                { id: "hacbm6zv", defaultMessage: "Sites in {group}" },
                { group: group.name },
              )
            : /* i18n: Screen reader name of the list of sites in no group on the Sites screen (list view). “Not in a group” is that section's heading. */ intl.formatMessage({ id: "key8ttse", defaultMessage: "Sites in Not in a group" })
        }
      >
        {section.sites.map((site) => (
          <SiteRow key={site.id} site={site} group={group ?? undefined} actions={actions} />
        ))}
      </ul>
    );
  }
  return (
    <section
      className={cx("sites-section", over && "sites-section--over", collapsed && "sites-section--collapsed")}
      aria-label={headless ? undefined : title}
      onDragOver={(event) => {
        if (!groupActions || !accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(DRAG_TYPE);
        if (!groupActions || !id) return;
        event.preventDefault();
        groupActions.drop(id, group);
      }}
    >
      {/* Without a heading to see, one for screen readers keeps the headings in order (the cards' names are a level below). */}
      {headless ? <h2 className="g-sr">{/* i18n: Heading for screen readers over every site on the Sites screen, when there are no groups. */ intl.formatMessage({ id: "iall8zgo", defaultMessage: "All sites" })}</h2> : (
        <header className="sites-section__head">
          {group && groupActions ? (
            <button type="button" className="sites-section__fold" aria-expanded={!collapsed} onClick={() => groupActions.toggle(group)}>
              <Icon name={collapsed ? "chevron-right" : "chevron-down"} />
              <span className="g-sr">
                {collapsed
                  ? intl.formatMessage(
                      // i18n: Screen reader label of the arrow beside a folded group's name on the Sites screen: shows its sites. {group} is the group's name.
                      { id: "qcef46sc", defaultMessage: "Show {group}" },
                      { group: group.name },
                    )
                  : intl.formatMessage(
                      // i18n: Screen reader label of the arrow beside a group's name on the Sites screen: hides its sites. {group} is the group's name.
                      { id: "ibnn7ogn", defaultMessage: "Fold {group}" },
                      { group: group.name },
                    )}
              </span>
            </button>
          ) : (
            <span className="sites-section__fold sites-section__fold--none" aria-hidden="true" />
          )}
          <GroupDot group={group} />
          <h2 className="sites-section__title">{title}</h2>
          <span className="sites-section__count">
            {/* i18n: How many sites a group on the Sites screen holds, beside its name. */ intl.formatMessage({ id: "jqq0hm4j", defaultMessage: "{count, plural, one {# site} other {# sites}}" }, { count: section.sites.length })}
          </span>
          {section.attention > 0 ? (
            <span className="sites-section__attention">
              {intl.formatMessage(
                /* i18n: Beside a group's site count on the Sites screen: how many of its sites have
                   something waiting. */
                { id: "icnzqcaf", defaultMessage: "{count, plural, one {# needs attention} other {# need attention}}" },
                { count: section.attention },
              )}
            </span>
          ) : null}
          <span className="g-toolbar__spacer" />
          {group && groupActions ? (
            <Menu
              label={groupOptions}
              placement="bottom-end"
              items={[
                { id: "rename", label: /* i18n: Item in a group's menu on the Sites screen: opens the dialog that renames the group or changes its colour. */ intl.formatMessage({ id: "reqjnmx8", defaultMessage: "Rename or recolor…" }), icon: "settings", onSelect: () => groupActions.rename(group) },
                {
                  id: "fold",
                  label: collapsed
                    ? /* i18n: Item in a folded group's menu on the Sites screen: shows its sites again. */ intl.formatMessage({ id: "q5wxg24z", defaultMessage: "Show its sites" })
                    : /* i18n: Item in a group's menu on the Sites screen: hides its sites under its heading. */ intl.formatMessage({ id: "vlrycg20", defaultMessage: "Fold it away" }),
                  icon: collapsed ? "chevron-down" : "chevron-up-down",
                  onSelect: () => groupActions.toggle(group),
                },
                { kind: "separator", id: "s" },
                { id: "remove", label: /* i18n: Item in a group's menu on the Sites screen (danger): opens the confirmation that removes the group (its sites stay). */ intl.formatMessage({ id: "l5gywwgo", defaultMessage: "Remove the group…" }), icon: "trash", tone: "danger", onSelect: () => groupActions.remove(group) },
              ]}
              trigger={(props) => (
                <button type="button" className="g-btn g-btn--quiet g-btn--sm g-btn--icon" aria-label={groupOptions} {...props}>
                  <Icon name="more" />
                </button>
              )}
            />
          ) : null}
        </header>
      )}
      {collapsed ? null : body}
    </section>
  );
}

export { DRAG_TYPE };
