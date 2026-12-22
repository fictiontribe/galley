import { Link, NavLink, useLocation, useSearchParams } from "react-router-dom";
import { useEffect, useId, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { Collection } from "@galley/core/types";
import { collectionForPath, collectionIcon, visibleCollections } from "@/lib/collections";
import { useProofCount } from "@/lib/stores/changes";
import { useHostedInstall, useInstallSiteId, useMeta } from "@/lib/stores/meta";
import { useSite } from "@/lib/stores/site";
import { useSites } from "@/lib/stores/sites";
import { useIconsOnly, useSidebarRail } from "./rail";
import { collectionNouns, count } from "@/lib/format";
import { message } from "@/lib/intl";
import { Icon, IconButton, Kbd, Logo, Skeleton, cx, type IconName } from "@/ui";
import { isKitFile } from "@/features/forms/logic/locate";
import { InboxNavBadge } from "@/features/inbox/InboxNavBadge";
import { SiteSwitcherButton } from "@/features/sites/SiteSwitcherButton";
import { useSiteSession } from "@/features/sites/session";
import { useTwinLine } from "@/features/sites/store";
import { useAccount, useMay, useShows } from "@/lib/may";
import { useHasHost } from "@/features/deploy/useDeploy";
import { serverPageName } from "@/features/install/logic";
import { useChrome } from "./chrome";
import { screenHref, siteScreens, type SiteScreen } from "./nav";
import {
  CustomizeRow,
  DoneButton,
  HiddenTray,
  SaveViewDialog,
  SidebarContextMenu,
  ViewMenu,
  useCustomize,
  type SidebarContextState,
  type SidebarContextTarget,
} from "./SidebarViews";
import { ThemeSwitch } from "./ThemeSwitch";
import { arrange, groupContentRows, layoutOf, sidebarRows, useSidebarPreference, type ContentNavEntry, type IndexedSidebarRow, type SidebarRow } from "./views";

// i18n: Screen reader name of the sidebar outside a site: the app's own pages.
const APP_NAV = message({ id: "ub5g1i15", defaultMessage: "App" });
// i18n: Sidebar item for App settings, this app's own settings. Glossary term.
const APP_SETTINGS = message({ id: "vwa62hlt", defaultMessage: "App settings" });
// i18n: Sidebar item for Plugins outside a site: add-ons for this app's sites. Glossary term.
const PLUGINS = message({ id: "itelctxv", defaultMessage: "Plugins" });
// i18n: The sidebar row that opens the screens set once and opened rarely (Online, Brand, Redirects, Scripts, Plugins, Advanced), and the name of that sub-list. Glossary term.
const SITE_SETTINGS = message({ id: "zubm0thn", defaultMessage: "Site settings" });
// i18n: Disclosure button beside a collection in the sidebar that opens the collections grouped under it. {name} is the collection's label, such as Pages.
const EXPAND_GROUP = message({ id: "vva9znd4", defaultMessage: "Expand {name}" });
// i18n: Disclosure button beside a collection in the sidebar that closes the collections grouped under it. {name} is the collection's label, such as Pages.
const COLLAPSE_GROUP = message({ id: "ks2iavi9", defaultMessage: "Collapse {name}" });

interface NavItemProps {
  to: string;
  icon: IconName;
  label: string;
  end?: boolean;
  /** Force the current-page state (e.g. the collection of the entry being edited). */
  current?: boolean;
  trailing?: ReactNode;
  row?: SidebarRow;
  dragging?: boolean;
  drop?: "before" | "after";
  onPointerDown?: (event: ReactPointerEvent<HTMLAnchorElement>) => void;
  onClick?: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
}

function NavItem({ to, icon, label, end, current, trailing, row, dragging, drop, onPointerDown, onClick, onContextMenu }: NavItemProps) {
  const content = (
    <>
      <Icon name={icon} />
      <span className="app-nav__text">{label}</span>
      {trailing}
    </>
  );
  const className = cx("g-nav__item app-nav__item", dragging && "app-nav__row--dragging");
  const rowAttrs = row
    ? {
        draggable: false,
        "data-row": row.key,
        "data-group": row.group,
        "data-drop": drop,
        onPointerDown,
        onClick,
        onContextMenu,
      }
    : { onContextMenu };
  // NavLink only marks itself current on a URL match; the editor marks its
  // entry's collection current from the ?path= instead.
  return current ? (
    <Link to={to} className={className} aria-current="page" title={label} {...rowAttrs}>
      {content}
    </Link>
  ) : (
    <NavLink to={to} end={end} className={className} title={label} {...rowAttrs}>
      {content}
    </NavLink>
  );
}

function NavLabel({ children }: { children: string }) {
  return <span className="g-eyebrow g-nav__label app-nav__label">{children}</span>;
}

function SearchButton() {
  const intl = useIntl();
  const open = useChrome((s) => s.setPaletteOpen);
  return (
    <button
      type="button"
      className="g-nav__item app-nav__item app-nav__search"
      onClick={() => open(true)}
      title={/* i18n: Tooltip of the sidebar's Search button, which opens the command palette: it searches the site's pages and jumps to screens. */ intl.formatMessage({ id: "b8l8051h", defaultMessage: "Search and jump" })}
    >
      <Icon name="search" />
      <span className="app-nav__text">{/* i18n: Sidebar button that opens the command palette (⌘K). Keep it short. */ intl.formatMessage({ id: "wdvgrkdg", defaultMessage: "Search" })}</span>
      <Kbd keys={["mod", "K"]} className="app-nav__meta-kbd" />
    </button>
  );
}

function CollapseButton() {
  const intl = useIntl();
  const { rail: collapsed, toggle } = useSidebarRail();
  return (
    <IconButton
      className="app-sidebar__collapse"
      icon="panel-left"
      label={
        collapsed
          ? /* i18n: Button in the sidebar's foot that widens the sidebar from icons to icons and names. */ intl.formatMessage({ id: "xcb1pfem", defaultMessage: "Expand sidebar" })
          : /* i18n: Button in the sidebar's foot that narrows the sidebar to its icons. */ intl.formatMessage({ id: "qo5fzppi", defaultMessage: "Collapse sidebar" })
      }
      aria-expanded={!collapsed}
      onClick={toggle}
      tooltipSide="right"
    />
  );
}

/**
 * The foot of every sidebar: a site's Sidebar view menu (`children`), then
 * the theme switch beside the collapse control. They stay when the sidebar
 * is collapsed (they stack) and below 1024 px, where the sidebar is always
 * narrow and the collapse control goes.
 */
function SidebarTools({ children }: { children?: ReactNode }) {
  return (
    <div className="app-sidebar__tools">
      {children}
      <ThemeSwitch placement="top-start" tooltipSide="top" />
      <CollapseButton />
    </div>
  );
}

/** A recent site; when another site has the same name, the folder that tells them apart follows it, quietly. */
function RecentSite({ id, name }: { id: string; name: string }) {
  const twin = useTwinLine(id);
  return <NavItem to={`/sites/${id}`} icon="folder-site" label={name} trailing={twin ? <span className="app-nav__twin">{twin}</span> : undefined} />;
}

/**
 * A hosted install's sidebar outside the site (App settings, Plugins,
 * People and server): the way back to its one site, and nothing about others.
 */
function HostedHomeSidebar() {
  const intl = useIntl();
  const brand = useMeta((s) => s.meta?.brand);
  const siteId = useInstallSiteId();
  const site = useSites((s) => s.sites?.find((candidate) => candidate.id === siteId) ?? s.sites?.[0] ?? null);
  const may = useMay();
  const account = useAccount();
  return (
    <nav className="g-sidebar app-sidebar" aria-label={intl.formatMessage(APP_NAV)}>
      <Link
        to="/"
        className="g-brand app-brand"
        aria-label={/* i18n: Screen reader label of the product's name at the top of a hosted editor's sidebar: it goes to the editor's one site. {product} is the product's name. */ intl.formatMessage({ id: "jlge9kz6", defaultMessage: "{product} — the site" }, { product: brand?.productName ?? "" })}
      >
        <Logo />
        <span className="g-brand__name app-nav__text">{brand?.productName}</span>
      </Link>
      <div className="g-nav">
        {site ? <NavItem to={`/sites/${site.id}`} icon="folder-site" label={site.name} /> : null}
        {may("GET /api/install") ? <NavItem to="/install" icon="install" label={serverPageName(account !== null)} /> : null}
        {may("PATCH /api/settings") ? <NavItem to="/settings" icon="settings" label={intl.formatMessage(APP_SETTINGS)} /> : null}
        {may("POST /api/plugins/enabled") ? <NavItem to="/plugins" icon="plugin" label={intl.formatMessage(PLUGINS)} /> : null}
        {account ? <NavItem to="/account" icon="person" label={/* i18n: Sidebar item for Your account, the signed-in person's own page. */ intl.formatMessage({ id: "tw6tzamf", defaultMessage: "Your account" })} /> : null}
      </div>
      <div className="app-sidebar__foot">
        {brand?.byline ? <span className="app-sidebar__byline app-nav__text">{brand.byline}</span> : null}
        <SidebarTools />
      </div>
    </nav>
  );
}

/** Sidebar outside a site: the product, Sites, New site, App settings, recent sites. */
export function HomeSidebar() {
  const hosted = useHostedInstall();
  return hosted ? <HostedHomeSidebar /> : <MultiSiteHomeSidebar />;
}

function MultiSiteHomeSidebar() {
  const intl = useIntl();
  const brand = useMeta((s) => s.meta?.brand);
  const sites = useSites((s) => s.sites);
  return (
    <nav className="g-sidebar app-sidebar" aria-label={intl.formatMessage(APP_NAV)}>
      <NavLink
        to="/"
        className="g-brand app-brand"
        aria-label={/* i18n: Screen reader label of the product's name at the top of the sidebar: it goes to the Sites screen. {product} is the product's name; Sites is a glossary term. */ intl.formatMessage({ id: "yob398i1", defaultMessage: "{product} — Sites" }, { product: brand?.productName ?? "" })}
      >
        <Logo />
        <span className="g-brand__name app-nav__text">{brand?.productName}</span>
      </NavLink>
      <div className="g-nav">
        <NavItem to="/" end icon="sites" label={/* i18n: Sidebar item for the Sites screen, the list of sites this app looks after. Glossary term. */ intl.formatMessage({ id: "r4ccxcyo", defaultMessage: "Sites" })} />
        <NavItem to="/new" icon="plus" label={/* i18n: Sidebar item that starts making a new site. Keep it short. */ intl.formatMessage({ id: "kshyp8ho", defaultMessage: "New site" })} />
        <NavItem to="/settings" icon="settings" label={intl.formatMessage(APP_SETTINGS)} />
        <NavItem to="/plugins" icon="plugin" label={intl.formatMessage(PLUGINS)} />
        {sites && sites.length > 0 ? (
          <>
            <NavLabel>{/* i18n: Sidebar heading over the sites opened most recently. Keep it short. */ intl.formatMessage({ id: "s973g08l", defaultMessage: "Recent" })}</NavLabel>
            {sites.slice(0, 6).map((site) => (
              <RecentSite key={site.id} id={site.id} name={site.name} />
            ))}
          </>
        ) : null}
      </div>
      <div className="app-sidebar__foot">
        {brand?.byline ? <span className="app-sidebar__byline app-nav__text">{brand.byline}</span> : null}
        <SidebarTools />
      </div>
    </nav>
  );
}

/**
 * The top of a hosted install's site sidebar: the site's name, going to its
 * home — there is no other site to switch to. It carries the site's session
 * (place memory, presence, waking a paused preview) as the switcher does.
 */
function SiteHeader({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const detail = useSite((s) => s.detail);
  useSiteSession(siteId);
  const site = detail?.name ?? /* i18n: Stands in for the site's name while it loads, in “{site} — site home”. */ intl.formatMessage({ id: "r9elgaj0", defaultMessage: "This site" });
  return (
    <Link
      to={`/sites/${siteId}`}
      className="g-brand app-brand"
      aria-label={/* i18n: Screen reader label of the site's name at the top of a hosted editor's sidebar: it goes to Site home. {site} is the site's name. */ intl.formatMessage({ id: "cetc13yq", defaultMessage: "{site} — site home" }, { site })}
    >
      <Logo />
      <span className="g-brand__name app-nav__text">{detail?.name ?? <Skeleton width={110} height={14} />}</span>
    </Link>
  );
}

/** The quick switcher (type to find a site, pinned and recent first, attention chips) — features/sites. */
function SiteSwitcher({ siteId }: { siteId: string }) {
  const hosted = useHostedInstall();
  return hosted ? <SiteHeader siteId={siteId} /> : <SiteSwitcherButton />;
}

/**
 * Site settings in the sidebar: one row opening the screens that are set
 * once and opened rarely. It is open while one of them is the screen shown,
 * and while the sidebar is customized; with none of them shown it is gone.
 */
function SettingsGroup({ siteId, children, screens, forceOpen }: { siteId: string; children: ReactNode; screens: SiteScreen[]; forceOpen: boolean }) {
  const intl = useIntl();
  const { pathname } = useLocation();
  const inside = screens.some((screen) => pathname === screenHref(screen, siteId) || pathname.startsWith(`${screenHref(screen, siteId)}/`));
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  const id = useId();
  if (screens.length === 0) return null;
  const name = intl.formatMessage(SITE_SETTINGS);
  const shown = open || forceOpen;
  return (
    <>
      <button type="button" className="g-nav__item app-nav__item" aria-expanded={shown} aria-controls={id} title={name} onClick={() => setOpen(!shown)}>
        <Icon name="settings" />
        <span className="app-nav__text">{name}</span>
        <span className="app-nav__text app-nav__chevron">
          <Icon name={shown ? "chevron-down" : "chevron-right"} />
        </span>
      </button>
      <div id={id} role="group" aria-label={name} className="app-nav__sub" hidden={!shown}>
        {children}
      </div>
    </>
  );
}

function hasActiveChild(children: readonly IndexedSidebarRow[], siteId: string, pathname: string, editingCollectionId: string | undefined): boolean {
  return children.some(({ row }) => {
    if (!row.collection) return false;
    const href = `/sites/${siteId}/c/${encodeURIComponent(row.collection.id)}`;
    return editingCollectionId === row.collection.id || pathname === href || pathname.startsWith(`${href}/`);
  });
}

function CollectionGroup({ name, inside, forceOpen, children }: { name: string; inside: boolean; forceOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  const id = useId();
  const shown = open || forceOpen;
  return (
    <>
      <button type="button" className="g-nav__item app-nav__item" aria-expanded={shown} aria-controls={id} title={name} onClick={() => setOpen(!shown)}>
        <Icon name="folder" />
        <span className="app-nav__text">{name}</span>
        <span className="app-nav__text app-nav__chevron">
          <Icon name={shown ? "chevron-down" : "chevron-right"} />
        </span>
      </button>
      <div id={id} role="group" aria-label={name} className="app-nav__sub" hidden={!shown}>
        {children}
      </div>
    </>
  );
}

function CollectionBranch({ label, parent, inside, forceOpen, children }: { label: string; parent: ReactNode; inside: boolean; forceOpen: boolean; children: ReactNode }) {
  const intl = useIntl();
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  const id = useId();
  const shown = open || forceOpen;
  if (forceOpen) {
    return (
      <>
        {parent}
        <div id={id} role="group" aria-label={label} className="app-nav__sub">
          {children}
        </div>
      </>
    );
  }
  const toggleLabel = intl.formatMessage(shown ? COLLAPSE_GROUP : EXPAND_GROUP, { name: label });
  return (
    <>
      <div className="app-nav__branch">
        {parent}
        <button
          type="button"
          className="app-nav__branch-toggle"
          aria-expanded={shown}
          aria-controls={id}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={() => setOpen(!shown)}
        >
          <Icon name={shown ? "chevron-down" : "chevron-right"} />
        </button>
      </div>
      <div id={id} role="group" aria-label={label} className="app-nav__sub" hidden={!shown}>
        {children}
      </div>
    </>
  );
}

/**
 * Sidebar inside a site. Each screen's place in it is app/nav.ts's; the
 * person's sidebar view orders and hides them, and their collections, within
 * their groups (app/views.ts). Search, Site home and Proof always lead.
 */
export function SiteSidebar({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const detail = useSite((s) => s.detail);
  const pending = useProofCount();
  const location = useLocation();
  const [params] = useSearchParams();
  const editingPath = location.pathname.endsWith("/edit") ? params.get("path") : null;
  const editingCollection = editingPath ? collectionForPath(detail?.model, editingPath) : null;
  const base = `/sites/${siteId}`;
  const hosted = useHostedInstall();
  const may = useMay();
  const account = useAccount();
  const hasHost = useHasHost(siteId);
  const shows = useShows();
  const iconsOnly = useIconsOnly();
  const collections = detail ? visibleCollections(detail.model).filter((collection) => !isKitFile(collection)) : null;
  const rows = sidebarRows(siteScreens(may, hasHost, shows), collections ?? []);
  const [preference, save] = useSidebarPreference();
  const { shown, hidden } = arrange(rows, layoutOf(preference));
  const customize = useCustomize(rows, preference, save, !iconsOnly);
  const [contextMenu, setContextMenu] = useState<SidebarContextState | null>(null);
  const [savingView, setSavingView] = useState(false);

  const openContextMenu = (event: ReactMouseEvent<HTMLElement>, target: SidebarContextTarget, returnFocus: HTMLElement | null) => {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({ x: event.clientX, y: event.clientY, target, returnFocus });
  };

  const navRowProps = (row: SidebarRow, first: boolean, last: boolean) => ({
    row,
    dragging: customize.dragging?.key === row.key,
    drop: customize.dropAt?.key === row.key ? (customize.dropAt.after ? ("after" as const) : ("before" as const)) : undefined,
    onPointerDown: (event: ReactPointerEvent<HTMLAnchorElement>) => customize.pointerDown(event, row),
    onClick: customize.suppressClick,
    onContextMenu: (event: ReactMouseEvent<HTMLAnchorElement>) => openContextMenu(event, { kind: "row", row, first, last }, event.currentTarget),
  });

  const screenItem = (row: SidebarRow, screen: SiteScreen, first: boolean, last: boolean) => (
    <NavItem
      key={screen.id}
      to={screenHref(screen, siteId)}
      icon={screen.icon}
      label={screen.label}
      // Forms holds the inbox: its unread count (not loaded at all for someone who may not read it), and it is where you are in a form's submissions.
      current={screen.id === "forms" && location.pathname === `${base}/inbox` ? true : undefined}
      trailing={screen.id === "forms" && may("GET /api/sites/:siteId/inbox") ? <InboxNavBadge siteId={siteId} /> : undefined}
      {...navRowProps(row, first, last)}
    />
  );
  const collectionItem = (row: SidebarRow, collection: Collection, first: boolean, last: boolean) => (
    <NavItem
      key={collection.id}
      to={`${base}/c/${encodeURIComponent(collection.id)}`}
      icon={collectionIcon(collection)}
      label={collection.label}
      current={editingCollection?.id === collection.id}
      trailing={
        collection.kind === "entries" ? (
          <span className="g-nav__meta app-nav__text" aria-label={count(collection.count, collection.singular, collectionNouns(collection).many)}>
            {collection.count.toLocaleString()}
          </span>
        ) : null
      }
      {...navRowProps(row, first, last)}
    />
  );
  const rowItem = (row: SidebarRow, index: number, group: readonly SidebarRow[]) => {
    const first = index === 0;
    const last = index === group.length - 1;
    if (customize.on) {
      return (
        <CustomizeRow
          key={row.key}
          row={row}
          first={first}
          last={last}
          customize={customize}
          onContextMenu={(event) => openContextMenu(event, { kind: "row", row, first, last }, event.currentTarget)}
        />
      );
    }
    return row.screen ? screenItem(row, row.screen, first, last) : collectionItem(row, row.collection, first, last);
  };

  const contentEntries = groupContentRows(shown.content);
  const renderContentEntry = (entry: ContentNavEntry) => {
    switch (entry.kind) {
      case "row":
        return rowItem(entry.row, entry.index, shown.content);
      case "parent":
        return (
          <CollectionBranch
            key={`branch:${entry.row.key}`}
            label={entry.row.collection ? entry.row.collection.label : entry.row.screen.label}
            parent={rowItem(entry.row, entry.index, shown.content)}
            inside={hasActiveChild(entry.children, siteId, location.pathname, editingCollection?.id)}
            forceOpen={customize.on}
          >
            {entry.children.map((child) => rowItem(child.row, child.index, shown.content))}
          </CollectionBranch>
        );
      case "group":
        return (
          <CollectionGroup
            key={`group:${entry.name.toLowerCase()}`}
            name={entry.name}
            inside={hasActiveChild(entry.children, siteId, location.pathname, editingCollection?.id)}
            forceOpen={customize.on}
          >
            {entry.children.map((child) => rowItem(child.row, child.index, shown.content))}
          </CollectionGroup>
        );
      default: {
        const _exhaustive: never = entry;
        return _exhaustive;
      }
    }
  };

  return (
    <nav ref={customize.root} className="g-sidebar app-sidebar" aria-label={/* i18n: Screen reader name of the sidebar inside a site. */ intl.formatMessage({ id: "p8qyxjb7", defaultMessage: "Site" })} onKeyDown={customize.onKeyDown}>
      <SiteSwitcher siteId={siteId} />
      <div
        className="g-nav"
        onContextMenu={(event) => {
          const focusBack = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("a, button") : null;
          openContextMenu(event, { kind: "sidebar" }, focusBack);
        }}
      >
        <SearchButton />
        <NavItem to={base} end icon="home" label={/* i18n: Sidebar item for Site home, the site's start screen. Glossary term. */ intl.formatMessage({ id: "au77akqv", defaultMessage: "Site home" })} />
        <NavItem
          to={`${base}/proof`}
          icon="proof"
          label={/* i18n: Sidebar item for Proof, the screen listing every change waiting to be published. Glossary term. */ intl.formatMessage({ id: "doj7rmyj", defaultMessage: "Proof" })}
          trailing={
            pending > 0 ? (
              <span
                className="g-nav__meta app-nav__text"
                aria-label={/* i18n: Screen reader label of the count beside Proof in the sidebar. */ intl.formatMessage({ id: "uk8lr0gk", defaultMessage: "{count, plural, one {# unpublished change} other {# unpublished changes}}" }, { count: pending })}
              >
                {pending.toLocaleString()}
              </span>
            ) : null
          }
        />
        {shown.top.map(rowItem)}
        {collections === null || shown.content.length > 0 ? <NavLabel>{/* i18n: Sidebar heading over the site's collections, Media and Forms. */ intl.formatMessage({ id: "uikspzmw", defaultMessage: "Content" })}</NavLabel> : null}
        {collections === null
          ? [0, 1, 2].map((index) => (
              <span key={index} className="g-nav__item app-nav__item" aria-hidden="true">
                <Skeleton width={16} height={16} />
                <Skeleton width={90 - index * 14} height={12} className="app-nav__text" />
              </span>
            ))
          : null}
        {contentEntries.map(renderContentEntry)}
        {shown.site.length > 0 || shown.settings.length > 0 ? <NavLabel>{/* i18n: Sidebar heading over the screens about the whole site (Search & AI, Languages, Site settings). */ intl.formatMessage({ id: "tcr2oaxc", defaultMessage: "Site" })}</NavLabel> : null}
        {shown.site.map(rowItem)}
        <SettingsGroup siteId={siteId} screens={shown.settings.flatMap((row) => (row.screen ? [row.screen] : []))} forceOpen={customize.on}>
          {shown.settings.map(rowItem)}
        </SettingsGroup>
        {customize.on ? (
          <HiddenTray
            rows={hidden}
            customize={customize}
            onContextMenu={(event, row) => openContextMenu(event, { kind: "hidden", row }, event.currentTarget)}
          />
        ) : null}
        {/* With accounts the editor's own pages are in the avatar menu; an install from before accounts has no menu, so they stay here. */}
        {hosted && !account ? (
          <>
            <NavLabel>{/* i18n: Sidebar heading over the hosted editor's own pages (its server page, App settings), on an install from before accounts. "Editor" is this app, not the role. */ intl.formatMessage({ id: "hkuod72c", defaultMessage: "Editor" })}</NavLabel>
            <NavItem to="/install" icon="install" label={serverPageName(false)} />
            <NavItem to="/settings" icon="settings" label={intl.formatMessage(APP_SETTINGS)} />
          </>
        ) : null}
      </div>
      <div role="status" className="g-sr">
        {customize.said}
      </div>
      <div className="app-sidebar__foot">
        {customize.on ? <DoneButton customize={customize} /> : null}
        <SidebarTools>
          {customize.on ? null : (
            <ViewMenu
              preference={preference}
              save={save}
              onCustomize={iconsOnly ? null : customize.start}
              onSaveView={() => setSavingView(true)}
            />
          )}
        </SidebarTools>
      </div>
      <SidebarContextMenu
        state={contextMenu}
        onClose={() => setContextMenu(null)}
        preference={preference}
        save={save}
        customize={customize}
        canCustomize={!iconsOnly}
        onSaveView={() => setSavingView(true)}
      />
      <SaveViewDialog open={savingView} onClose={() => setSavingView(false)} preference={preference} save={save} />
    </nav>
  );
}
