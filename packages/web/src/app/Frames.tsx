import { Suspense, useEffect, useRef } from "react";
import { useIntl } from "react-intl";
import { Link, Navigate, Outlet, useLocation, useParams } from "react-router-dom";
import { isApiFailure } from "@/lib/api";
import { message } from "@/lib/intl";
import { hostedHome } from "@/lib/hosted";
import { useChanges } from "@/lib/stores/changes";
import { useHostedInstall, useMeta } from "@/lib/stores/meta";
import { useSite } from "@/lib/stores/site";
import { useSidebarRail } from "./rail";
import { EmptyState, ErrorState, Skeleton, buttonClass, cx } from "@/ui";
import { SettingsLink } from "@/features/accounts/SettingsLink";
import { ErrorBoundary } from "./ErrorBoundary";
import { HomeSidebar, SiteSidebar } from "./Sidebar";
import { HomeStatusBar, SiteStatusBar } from "./StatusBar";
import { HomeTopBar, SiteTopBar } from "./TopBar";
import { useTopBar } from "./chrome";
import { useFramePresence } from "./ThemeSwitch";

/** What a lazily loaded screen shows while its code arrives: the shape of a screen, not a spinner. */
export function ScreenSkeleton() {
  return (
    <div className="app-screen" aria-busy="true">
      <div className="app-screen__inner">
        <Skeleton width={120} height={12} />
        <Skeleton width={280} height={28} style={{ marginBlock: "var(--space-3) var(--space-6)" }} />
        <Skeleton lines={4} height={14} />
      </div>
    </div>
  );
}

function Content() {
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  // When a screen change takes the focused control away (a link or button that
  // navigated), keyboard and screen-reader users continue from the new screen,
  // not from the top of the document.
  useEffect(() => {
    // The screen the app opened on starts at the top, where the skip link is.
    if (location.key === "default") return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body) main.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname, location.key]);
  return (
    <main className="app-content" id="main" ref={main} tabIndex={-1}>
      <ErrorBoundary resetKey={location.pathname}>
        <Suspense fallback={<ScreenSkeleton />}>
          <Outlet />
        </Suspense>
      </ErrorBoundary>
    </main>
  );
}

function SkipLink() {
  const intl = useIntl();
  return (
    <a className="app-skip" href="#main">
      {/* i18n: Link for keyboard users, shown when focused at the top of every screen: jumps past the sidebar to the screen's content. */ intl.formatMessage({ id: "c315x8nl", defaultMessage: "Skip to content" })}
    </a>
  );
}

// i18n: Breadcrumb and window title for a site whose name isn't known yet (it is loading, or couldn't load).
const SITE_CRUMB = message({ id: "pvtk36dh", defaultMessage: "Site" });
// i18n: Breadcrumb and window title of the Sites screen, the list of sites this app looks after. Glossary term.
const SITES_CRUMB = message({ id: "vtcgudez", defaultMessage: "Sites" });
// i18n: Shown in place of the “Open the server page” button to someone who may not open it. “There” is the server page.
const OWNER_SEES_WHY = message({ id: "rymxky9j", defaultMessage: "An owner of this editor can see why there." });
// i18n: Button that opens People and server (glossary term), the hosted editor's page about its server.
const OPEN_SERVER_PAGE = message({ id: "pm34oj9k", defaultMessage: "Open the server page" });

/** Outside a site no site stays open: the palette and the publish flow would still act on it. */
export function useNoSiteOpen(): void {
  const closeSite = useSite((s) => s.close);
  const clearChanges = useChanges((s) => s.clear);
  useEffect(() => {
    closeSite();
    clearChanges();
  }, [closeSite, clearChanges]);
}

/** Sidebar + top bar + content + status bar for screens outside a site. */
export function HomeFrame() {
  useFramePresence();
  useNoSiteOpen();
  const collapsed = useSidebarRail().rail;
  return (
    <div className={cx("g-app app-frame", collapsed && "app-frame--collapsed")}>
      <SkipLink />
      <HomeSidebar />
      <div className="g-main app-main">
        <HomeTopBar />
        <Content />
      </div>
      <HomeStatusBar />
    </div>
  );
}

/**
 * `/` on a hosted install: straight to the site (or first run). With no site
 * to open, the server page is the one place that can say why.
 */
export function HostedHome() {
  const intl = useIntl();
  const meta = useMeta((s) => s.meta);
  useTopBar({ crumbs: [{ label: intl.formatMessage(SITE_CRUMB) }] });
  const target = hostedHome(meta);
  if (target) return <Navigate to={target} replace />;
  return (
    <div className="app-screen app-screen--center">
      <EmptyState
        /* i18n: Heading on a hosted editor (the app, not the Editor role) that has no site connected. */
        title={intl.formatMessage({ id: "ttb3xl20", defaultMessage: "This editor has no site yet." })}
        /* i18n: Under “This editor has no site yet.” The server page is People and server (glossary term), where an owner sees what the editor is connected to. */
        body={intl.formatMessage({ id: "cm0hugtk", defaultMessage: "Its site isn’t connected. The server page shows what this editor is connected to." })}
        mark="pilcrow"
        actions={
          <SettingsLink route="GET /api/install" className={buttonClass("primary")} to="/install" fallback={intl.formatMessage(OWNER_SEES_WHY)}>
            {intl.formatMessage(OPEN_SERVER_PAGE)}
          </SettingsLink>
        }
      />
    </div>
  );
}

function SiteProblem({ error }: { error: unknown }) {
  const intl = useIntl();
  const hosted = useHostedInstall();
  const site = intl.formatMessage(SITE_CRUMB);
  useTopBar({ crumbs: hosted ? [{ label: site }] : [{ label: intl.formatMessage(SITES_CRUMB), to: "/" }, { label: site }] });
  const notFound = isApiFailure(error) && error.status === 404;
  return (
    <div className="app-screen app-screen--center">
      {notFound && hosted ? (
        <EmptyState
          // i18n: Heading on a hosted editor (the app) opened at the address of a site it doesn't edit.
          title={intl.formatMessage({ id: "f02ecorh", defaultMessage: "This editor doesn’t have that site." })}
          // i18n: Under “This editor doesn’t have that site.” A hosted editor edits exactly one site.
          body={intl.formatMessage({ id: "cr7i6wru", defaultMessage: "It edits one site, and this address points at another. It may be an old link." })}
          mark="dele"
          actions={
            <Link className={buttonClass("primary")} to="/">
              {/* i18n: Button under “This editor doesn’t have that site.”: opens the one site this editor edits. */ intl.formatMessage({ id: "o520sqnm", defaultMessage: "Go to the site" })}
            </Link>
          }
        />
      ) : notFound ? (
        <EmptyState
          // i18n: Heading when an address points at a site that isn't on the Sites screen of this app.
          title={intl.formatMessage({ id: "hpzjj10q", defaultMessage: "This site isn’t in your list." })}
          // i18n: Under “This site isn’t in your list.” Forgetting a site removes it from the Sites list without deleting its folder.
          body={intl.formatMessage({ id: "qjuntq3v", defaultMessage: "It may have been forgotten from this app. Its files are still wherever they were on disk." })}
          mark="dele"
          actions={
            <Link className={buttonClass("primary")} to="/?open=folder">
              {/* i18n: Button under “This site isn’t in your list.”: choose a site's folder to open. */ intl.formatMessage({ id: "wwk1xojf", defaultMessage: "Open a site" })}
            </Link>
          }
        />
      ) : (
        <ErrorState title={/* i18n: Error title when a site fails to load. */ intl.formatMessage({ id: "k6c7pfp7", defaultMessage: "Couldn’t open this site" })} error={error} onRetry={() => void useSite.getState().refresh()} />
      )}
    </div>
  );
}

function MissingFolder({ name, root }: { name: string; root: string }) {
  const intl = useIntl();
  const hosted = useHostedInstall();
  useTopBar({ crumbs: hosted ? [{ label: name }] : [{ label: intl.formatMessage(SITES_CRUMB), to: "/" }, { label: name }] });
  if (hosted) {
    return (
      <div className="app-screen app-screen--center">
        <EmptyState
          // i18n: Heading on a hosted editor whose copy of the site's files is gone from the server.
          title={intl.formatMessage({ id: "r7ytpexx", defaultMessage: "This site’s files are missing." })}
          /* i18n: Under “This site’s files are missing.” on a hosted editor (the app). The server page is
             People and server (glossary term). */
          body={intl.formatMessage({ id: "tgofs7ig", defaultMessage: "The copy of the site this editor keeps on the server isn’t where it should be. The server page shows what is stored where." })}
          mark="bang"
          actions={
            <SettingsLink route="GET /api/install" className={buttonClass("primary")} to="/install" fallback={intl.formatMessage(OWNER_SEES_WHY)}>
              {intl.formatMessage(OPEN_SERVER_PAGE)}
            </SettingsLink>
          }
        />
      </div>
    );
  }
  return (
    <div className="app-screen app-screen--center">
      <EmptyState
        // i18n: Heading when a site's folder on this computer is gone.
        title={intl.formatMessage({ id: "axo4kxag", defaultMessage: "This site’s folder is missing." })}
        body={intl.formatMessage(
          // i18n: Under “This site’s folder is missing.” {folder} is the folder's former path on disk, shown in code type.
          { id: "p5avdba5", defaultMessage: "Nothing was deleted by this app. The folder may have been moved or renamed — it used to be at <code>{folder}</code>." },
          { folder: root, code: (chunks) => <span className="g-mono">{chunks}</span> },
        )}
        mark="bang"
        actions={
          <Link className={buttonClass("primary")} to="/?open=folder">
            {/* i18n: Button under “This site’s folder is missing.”: choose the folder where it is now. */ intl.formatMessage({ id: "drz70zym", defaultMessage: "Find the folder" })}
          </Link>
        }
      />
    </div>
  );
}

/** The app frame for one site, matching the specimen: sidebar, top bar with Publish, status bar. */
export function SiteFrame() {
  useFramePresence();
  const { siteId = "" } = useParams();
  const collapsed = useSidebarRail().rail;
  const open = useSite((s) => s.open);
  const status = useSite((s) => s.status);
  const error = useSite((s) => s.error);
  const detail = useSite((s) => s.detail);
  const loadChanges = useChanges((s) => s.load);

  useEffect(() => {
    void open(siteId);
    void loadChanges(siteId);
  }, [siteId, open, loadChanges]);

  let body = <Content />;
  if (status === "error") body = <SiteProblem error={error} />;
  else if (detail?.missing) body = <MissingFolder name={detail.name} root={detail.root} />;

  return (
    <div className={cx("g-app app-frame", collapsed && "app-frame--collapsed")}>
      <SkipLink />
      <SiteSidebar siteId={siteId} />
      <div className="g-main app-main">
        <SiteTopBar siteId={siteId} />
        {body}
      </div>
      <SiteStatusBar siteId={siteId} />
    </div>
  );
}
