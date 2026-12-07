import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useSearchParams } from "react-router-dom";
import { isSidebarItemId, SIDEBAR_ITEM_IDS, SIDEBAR_ITEM_META, type SidebarItemId } from "@galley/core/install/accounts";
import type { Collection } from "@galley/core/types";
import { collectionForPath, collectionIcon, visibleCollections } from "@/lib/collections";
import { usePendingCount } from "@/lib/stores/changes";
import { useHostedInstall, useInstallSiteId, useMeta } from "@/lib/stores/meta";
import { useEffectiveSidebar, useSidebarStore } from "@/lib/stores/sidebar";
import { useSite } from "@/lib/stores/site";
import { useSites } from "@/lib/stores/sites";
import { useSidebarRail } from "./rail";
import { collectionNouns, count } from "@/lib/format";
import { Icon, IconButton, Kbd, Logo, Skeleton, type IconName } from "@/ui";
import { isKitFile } from "@/features/forms/logic/locate";
import { InboxNavBadge } from "@/features/inbox/InboxNavBadge";
import { SiteSwitcherButton } from "@/features/sites/SiteSwitcherButton";
import { useSiteSession } from "@/features/sites/session";
import { useTwinLine } from "@/features/sites/store";
import { useAccount, useMay } from "@/lib/may";
import { useHasHost } from "@/features/deploy/useDeploy";
import { serverPageName } from "@/features/install/logic";
import { useChrome } from "./chrome";
import { SidebarCustomizeList, SidebarModeControl } from "./SidebarCustomize";
import { screenHref, siteScreens, type SiteScreen } from "./nav";
import { ThemeSwitch } from "./ThemeSwitch";

interface NavItemProps {
  to: string;
  icon: IconName;
  label: string;
  end?: boolean;
  /** Force the current-page state (e.g. the collection of the entry being edited). */
  current?: boolean;
  trailing?: ReactNode;
}

function NavItem({ to, icon, label, end, current, trailing }: NavItemProps) {
  const content = (
    <>
      <Icon name={icon} />
      <span className="app-nav__text">{label}</span>
      {trailing}
    </>
  );
  // NavLink only marks itself current on a URL match; the editor marks its
  // entry's collection current from the ?path= instead.
  return current ? (
    <Link to={to} className="g-nav__item app-nav__item" aria-current="page" title={label}>
      {content}
    </Link>
  ) : (
    <NavLink to={to} end={end} className="g-nav__item app-nav__item" title={label}>
      {content}
    </NavLink>
  );
}

function NavLabel({ children }: { children: string }) {
  return <span className="g-eyebrow g-nav__label app-nav__label">{children}</span>;
}

function SearchButton() {
  const open = useChrome((s) => s.setPaletteOpen);
  return (
    <button type="button" className="g-nav__item app-nav__item app-nav__search" onClick={() => open(true)} title="Search and jump">
      <Icon name="search" />
      <span className="app-nav__text">Search</span>
      <Kbd keys={["mod", "K"]} className="app-nav__meta-kbd" />
    </button>
  );
}

function CollapseButton() {
  const { rail: collapsed, toggle } = useSidebarRail();
  return (
    <IconButton
      className="app-sidebar__collapse"
      icon="panel-left"
      label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!collapsed}
      onClick={toggle}
      tooltipSide="right"
    />
  );
}

/**
 * The foot of every sidebar: the theme switch beside the collapse control.
 * It stays when the sidebar is collapsed (the two stack) and below 1024 px,
 * where the sidebar is always narrow and the collapse control goes.
 */
function SidebarTools() {
  return (
    <div className="app-sidebar__tools">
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
  const brand = useMeta((s) => s.meta?.brand);
  const siteId = useInstallSiteId();
  const site = useSites((s) => s.sites?.find((candidate) => candidate.id === siteId) ?? s.sites?.[0] ?? null);
  const may = useMay();
  const account = useAccount();
  return (
    <nav className="g-sidebar app-sidebar" aria-label="App">
      <Link to="/" className="g-brand app-brand" aria-label={`${brand?.productName ?? ""} — the site`}>
        <Logo />
        <span className="g-brand__name app-nav__text">{brand?.productName}</span>
      </Link>
      <div className="g-nav">
        {site ? <NavItem to={`/sites/${site.id}`} icon="folder-site" label={site.name} /> : null}
        {may("GET /api/install") ? <NavItem to="/install" icon="install" label={serverPageName(account !== null)} /> : null}
        {may("PATCH /api/settings") ? <NavItem to="/settings" icon="settings" label="App settings" /> : null}
        {may("POST /api/plugins/enabled") ? <NavItem to="/plugins" icon="plugin" label="Plugins" /> : null}
        {account ? <NavItem to="/account" icon="person" label="Your account" /> : null}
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
  const brand = useMeta((s) => s.meta?.brand);
  const sites = useSites((s) => s.sites);
  return (
    <nav className="g-sidebar app-sidebar" aria-label="App">
      <NavLink to="/" className="g-brand app-brand" aria-label={`${brand?.productName ?? ""} — Sites`}>
        <Logo />
        <span className="g-brand__name app-nav__text">{brand?.productName}</span>
      </NavLink>
      <div className="g-nav">
        <NavItem to="/" end icon="sites" label="Sites" />
        <NavItem to="/new" icon="plus" label="New site" />
        <NavItem to="/settings" icon="settings" label="App settings" />
        <NavItem to="/plugins" icon="plugin" label="Plugins" />
        {sites && sites.length > 0 ? (
          <>
            <NavLabel>Recent</NavLabel>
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
  const detail = useSite((s) => s.detail);
  useSiteSession(siteId);
  return (
    <Link to={`/sites/${siteId}`} className="g-brand app-brand" aria-label={`${detail?.name ?? "This site"} — site home`}>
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
 * once and opened rarely. It is open while one of them is the screen shown.
 */
function SettingsGroup({ siteId, children, screens }: { siteId: string; children: ReactNode; screens: SiteScreen[] }) {
  const { pathname } = useLocation();
  const inside = screens.some((screen) => pathname === screenHref(screen, siteId) || pathname.startsWith(`${screenHref(screen, siteId)}/`));
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  const id = useId();
  if (screens.length === 0) return null;
  return (
    <>
      <button type="button" className="g-nav__item app-nav__item" aria-expanded={open} aria-controls={id} title="Site settings" onClick={() => setOpen(!open)}>
        <Icon name="settings" />
        <span className="app-nav__text">Site settings</span>
        <span className="app-nav__text app-nav__chevron">
          <Icon name={open ? "chevron-down" : "chevron-right"} />
        </span>
      </button>
      <div id={id} role="group" aria-label="Site settings" className="app-nav__sub" hidden={!open}>
        {children}
      </div>
    </>
  );
}

/** Sidebar inside a site: respects app/nav.ts, workspace mode, custom role policy, and user drag-and-drop ordering. */
export function SiteSidebar({ siteId }: { siteId: string }) {
  const detail = useSite((s) => s.detail);
  const pending = usePendingCount();
  const location = useLocation();
  const [params] = useSearchParams();
  const editingPath = location.pathname.endsWith("/edit") ? params.get("path") : null;
  const editingCollection = editingPath ? collectionForPath(detail?.model, editingPath) : null;
  const base = `/sites/${siteId}`;
  const hosted = useHostedInstall();
  const may = useMay();
  const account = useAccount();
  const { rail: collapsed } = useSidebarRail();
  const hasHost = useHasHost(siteId);
  const effective = useEffectiveSidebar();
  const customizing = useSidebarStore((s) => s.customizing);
  const setCustomizing = useSidebarStore((s) => s.setCustomizing);

  useEffect(() => {
    if ((collapsed || !effective.canCustomize) && customizing) setCustomizing(false);
  }, [collapsed, effective.canCustomize, customizing, setCustomizing]);

  const screens = siteScreens(may, hasHost);
  const screenById = new Map(screens.map((screen) => [screen.id, screen]));
  const screenSidebarItem = (screen: SiteScreen): SidebarItemId | undefined => (screen.id === "plugins" ? "settings" : isSidebarItemId(screen.id) ? screen.id : undefined);

  const itemPermittedByRole = (id: SidebarItemId): boolean => {
    if (id === "inbox") return may("GET /api/sites/:siteId/inbox");
    if (id === "settings") return may("PUT /api/sites/:siteId/config");
    if (id === "online") return screenById.has("online");
    return true;
  };

  const visibleItems = effective.visible.filter(itemPermittedByRole);
  const hiddenItems = effective.hidden.filter(itemPermittedByRole);
  const visibleSet = new Set(visibleItems);
  const visibleScreens = screens.filter((screen) => {
    const item = screenSidebarItem(screen);
    return !item || visibleSet.has(item);
  });
  const place = (where: SiteScreen["place"]) => visibleScreens.filter((screen) => screen.place === where);

  const screenItem = (screen: SiteScreen) => (
    <NavItem
      key={screen.id}
      to={screenHref(screen, siteId)}
      icon={screen.icon}
      label={screen.label}
      // Forms holds the inbox: its unread count (not loaded at all for someone who may not read it), and it is where you are in a form's submissions.
      current={screen.id === "forms" && location.pathname === `${base}/inbox` ? true : undefined}
      trailing={
        screen.id === "forms" && may("GET /api/sites/:siteId/inbox") && visibleSet.has("inbox") ? (
          <InboxNavBadge siteId={siteId} />
        ) : screen.id === "inbox" && may("GET /api/sites/:siteId/inbox") ? (
          <InboxNavBadge siteId={siteId} />
        ) : undefined
      }
    />
  );

  // Permitted collections, ordered by user preference (then site default order).
  const rawCollections = detail ? visibleCollections(detail.model).filter((collection) => !isKitFile(collection)) : null;
  const allowedCollections = rawCollections
    ? effective.allowedCollections === null
      ? rawCollections
      : rawCollections.filter((collection) => effective.allowedCollections!.includes(collection.id))
    : null;
  const orderedCollections = allowedCollections
    ? [
        ...effective.collectionOrder
          .map((id) => allowedCollections.find((collection) => collection.id === id))
          .filter((collection): collection is Collection => collection !== undefined),
        ...allowedCollections.filter((collection) => !effective.collectionOrder.includes(collection.id)),
      ]
    : null;
  const hiddenCollectionSet = new Set(effective.hiddenCollections);
  const shownCollections = orderedCollections ? orderedCollections.filter((collection) => !hiddenCollectionSet.has(collection.id)) : null;
  const hiddenCollectionItems = orderedCollections ? orderedCollections.filter((collection) => hiddenCollectionSet.has(collection.id)) : [];
  const allCollectionIds = allowedCollections ? allowedCollections.map((collection) => collection.id) : [];

  const collectionItem = (collection: Collection) => (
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
    />
  );

  let prevCanonical = -1;
  let isCustomOrder = false;
  for (const id of visibleItems) {
    const idx = SIDEBAR_ITEM_IDS.indexOf(id);
    if (idx < prevCanonical) {
      isCustomOrder = true;
      break;
    }
    prevCanonical = idx;
  }

  // Keep the classic "Site" section label whenever core items precede site items cleanly in custom order.
  const firstSiteIndex = visibleItems.findIndex((id) => SIDEBAR_ITEM_META[id].group === "site");
  const lastCoreIndex = visibleItems.reduce((last, id, index) => (SIDEBAR_ITEM_META[id].group === "core" ? index : last), -1);
  const showCustomSiteHeading = firstSiteIndex >= 0 && lastCoreIndex < firstSiteIndex;

  const proofItem = (
    <NavItem
      to={`${base}/proof`}
      icon="proof"
      label="Proof"
      trailing={
        pending > 0 ? (
          <span className="g-nav__meta app-nav__text" aria-label={count(pending, "unpublished change")}>
            {pending.toLocaleString()}
          </span>
        ) : null
      }
    />
  );

  const collectionSkeletons = [0, 1, 2].map((index) => (
    <span key={index} className="g-nav__item app-nav__item" aria-hidden="true">
      <Skeleton width={16} height={16} />
      <Skeleton width={90 - index * 14} height={12} className="app-nav__text" />
    </span>
  ));

  const homeItem = <NavItem to={base} end icon="home" label="Site home" />;
  const mediaItem = <NavItem to={`${base}/media`} icon="image" label="Media" />;
  const contentHeading = <NavLabel>Content</NavLabel>;
  const siteHeading = <NavLabel>Site</NavLabel>;
  // With accounts the editor's own pages are in the avatar menu; an install from before accounts has no menu, so they stay here.
  const legacyEditorLinks =
    hosted && !account ? (
      <>
        <NavLabel>Editor</NavLabel>
        <NavItem to="/install" icon="install" label={serverPageName(false)} />
        <NavItem to="/settings" icon="settings" label="App settings" />
      </>
    ) : null;

  const renderCustomItem = (id: SidebarItemId): ReactNode => {
    switch (id) {
      case "home":
        return homeItem;
      case "proof":
        return proofItem;
      case "content":
        return (
          <>
            {contentHeading}
            {shownCollections ? shownCollections.map(collectionItem) : collectionSkeletons}
          </>
        );
      case "media":
        return mediaItem;
      case "settings": {
        const settingsScreen = screenById.get("settings");
        const pluginsScreen = screenById.get("plugins");
        return (
          <>
            {pluginsScreen ? screenItem(pluginsScreen) : null}
            {settingsScreen ? screenItem(settingsScreen) : null}
          </>
        );
      }
      default: {
        const screen = screenById.get(id);
        return screen ? screenItem(screen) : null;
      }
    }
  };

  const inboxScreen = screenById.get("inbox");
  const topScreens = place("top");
  const contentScreens = place("content");
  const siteGroupScreens = place("site");
  const settingsScreens = place("settings");
  const showContentGroup = visibleSet.has("content") || visibleSet.has("media") || contentScreens.length > 0 || (visibleSet.has("inbox") && !visibleSet.has("forms") && Boolean(inboxScreen));
  const showSiteGroup = siteGroupScreens.length > 0 || settingsScreens.length > 0;

  return (
    <nav className="g-sidebar app-sidebar" aria-label="Site">
      <SiteSwitcher siteId={siteId} />
      <div className="g-nav">
        <SearchButton />
        {customizing && effective.canCustomize ? (
          <SidebarCustomizeList
            visibleItems={visibleItems}
            hiddenItems={hiddenItems}
            visibleCollections={shownCollections ?? []}
            hiddenCollections={hiddenCollectionItems}
            allCollectionIds={allCollectionIds}
            onDone={() => setCustomizing(false)}
          />
        ) : isCustomOrder ? (
          <>
            {visibleItems.map((id, index) => (
              <Fragment key={id}>
                {showCustomSiteHeading && index === firstSiteIndex ? siteHeading : null}
                {renderCustomItem(id)}
              </Fragment>
            ))}
            {legacyEditorLinks}
          </>
        ) : (
          <>
            {visibleSet.has("home") ? homeItem : null}
            {visibleSet.has("proof") ? proofItem : null}
            {topScreens.map(screenItem)}
            {showContentGroup ? (
              <>
                {contentHeading}
                {visibleSet.has("content") ? (shownCollections ? shownCollections.filter((collection) => collection.kind === "entries").map(collectionItem) : collectionSkeletons) : null}
                {visibleSet.has("media") ? mediaItem : null}
                {contentScreens.map(screenItem)}
                {visibleSet.has("inbox") && !visibleSet.has("forms") && inboxScreen ? screenItem(inboxScreen) : null}
                {visibleSet.has("content") ? shownCollections?.filter((collection) => collection.kind !== "entries").map(collectionItem) : null}
              </>
            ) : null}
            {showSiteGroup ? (
              <>
                {siteHeading}
                {siteGroupScreens.map(screenItem)}
                <SettingsGroup siteId={siteId} screens={settingsScreens}>
                  {settingsScreens.map(screenItem)}
                </SettingsGroup>
              </>
            ) : null}
            {legacyEditorLinks}
          </>
        )}
      </div>
      <div className="app-sidebar__foot">
        <SidebarModeControl collapsed={collapsed} />
        <SidebarTools />
      </div>
    </nav>
  );
}
