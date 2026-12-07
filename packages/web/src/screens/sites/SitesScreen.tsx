import { useCallback, useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { SiteGroup, SiteSummary } from "@galley/core/types";
import { useTopBar } from "@/app/chrome";
import { api, errorShape } from "@/lib/api";
import { pickFolderNatively } from "@/lib/desktop";
import { useServerEvent } from "@/lib/events";
import { currentIntl } from "@/lib/intl";
import { useQuery } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { usePreview } from "@/lib/stores/preview";
import { useSites } from "@/lib/stores/sites";
import { notify } from "@/lib/stores/toasts";
import { Button, ConfirmDialog, EmptyState, ErrorState, Icon, Input, Menu, PageHeader, ProofMark, SegmentedControl, Select, Skeleton, cx, type IconName } from "@/ui";
import { AddFromFolderDialog, addedMessage } from "@/features/sites/AddFromFolderDialog";
import { fileSite, movedTitle } from "@/features/sites/actions";
import { DetailsDialog, GroupDialog, MoveDialog, NoteDialog } from "@/features/sites/dialogs";
import { NO_FILTER, filterSites, frameworksOf, groupSites, isFiltered, needsAttention, type SiteFilter } from "@/features/sites/logic";
import { Glyph } from "@/features/sites/parts";
import { useGroups, useSitesView } from "@/features/sites/store";
import { CloneDialog } from "./CloneDialog";
import { FolderBrowserDialog } from "./FolderBrowserDialog";
import { GroupSection, type SiteMenuActions } from "./SiteViews";

function CardsSkeleton() {
  const intl = useIntl();
  return (
    <div className="sites-grid" aria-busy="true" aria-label={/* i18n: Screen reader label of the placeholder cards while the Sites screen loads. */ intl.formatMessage({ id: "phy2gkxh", defaultMessage: "Loading sites" })}>
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="sites-card" aria-hidden="true">
          <div className="sites-card__media">
            <Skeleton height="100%" />
          </div>
          <div className="sites-card__body">
            <Skeleton width={170 - index * 20} height={20} />
            <Skeleton width="60%" height={12} />
            <Skeleton width={110} height={20} pill />
          </div>
        </div>
      ))}
    </div>
  );
}

interface Way {
  icon: IconName;
  title: string;
  body: string;
  action: string;
  run: () => void;
  primary?: boolean;
}

/** First run, for someone who looks after several sites: what this is, and the ways in — the folder of sites first. */
function FirstRun({ ways }: { ways: Way[] }) {
  const intl = useIntl();
  const productName = useMeta((s) => s.meta?.brand.productName ?? "");
  return (
    <section className="app-firstrun" aria-labelledby="firstrun-title">
      <div className="g-sheet g-crop app-firstrun__sheet">
        <div className="app-firstrun__text">
          <p className="g-eyebrow">{productName}</p>
          <h1 className="app-firstrun__title" id="firstrun-title">
            {intl.formatMessage(
              /* i18n: Headline of the Sites screen before any site is added. The part in <ins> is drawn as if
                 a proofreader had inserted it by hand; <sr> is read only by screen readers, before the
                 inserted words (“Added:” as in a proofreading mark). Publish is a glossary term. */
              { id: "bjuytuui", defaultMessage: "Add the sites you look after, <ins><sr>Added: </sr>see what each one is waiting on</ins>, then publish." },
              {
                ins: (chunks) => <ins className="g-ins g-ink-in">{chunks}</ins>,
                sr: (chunks) => <span className="g-sr">{chunks}</span>,
              },
            )}
          </h1>
          <p className="app-firstrun__body">
            {/* i18n: Under the headline of the Sites screen before any site is added. Clone and publish are glossary terms. */ intl.formatMessage({ id: "dzbpahr5", defaultMessage: "Point this app at the folder your sites live in and they’re listed in one go — or open, clone or create them one at a time. Each site stays in its own folder, and nothing changes until you publish." })}
          </p>
        </div>
        <aside className="app-firstrun__margin" aria-label={/* i18n: Screen reader name of the three short notes in the margin beside the Sites screen's first headline. */ intl.formatMessage({ id: "antldbrr", defaultMessage: "How it works" })}>
          <p className="g-margin-note">
            <ProofMark kind="caret" tone="insert" />
            <span>{/* i18n: Short margin note beside the Sites screen's first headline, like a proofreader's note. A client is whom a site is for (glossary term). Keep it short. */ intl.formatMessage({ id: "t6q5vfk2", defaultMessage: "Group them by client" })}</span>
          </p>
          <p className="g-margin-note">
            <ProofMark kind="transpose" tone="change" />
            <span>{/* i18n: Short margin note beside the Sites screen's first headline, like a proofreader's note. Keep it short. */ intl.formatMessage({ id: "fqo32yyd", defaultMessage: "See what’s waiting" })}</span>
          </p>
          <p className="g-margin-note">
            <ProofMark kind="reg" />
            <span>{/* i18n: Short margin note beside the Sites screen's first headline, like a proofreader's note. Publish is a glossary term. Keep it short. */ intl.formatMessage({ id: "tymimlyl", defaultMessage: "Publish each one" })}</span>
          </p>
        </aside>
      </div>
      <h2 className="g-eyebrow app-firstrun__ways-label">{/* i18n: Small heading over the numbered ways to add sites, on the Sites screen before any site is added. Keep it short. */ intl.formatMessage({ id: "uvwabvzm", defaultMessage: "Ways in" })}</h2>
      <ol className="app-ways sites-ways">
        {ways.map((way, index) => (
          <li key={way.title} className="app-way">
            <span className="app-way__number" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <Icon name={way.icon} className="app-way__icon" />
            <h3 className="app-way__title">{way.title}</h3>
            <p className="app-way__body">{way.body}</p>
            <Button variant={way.primary ? "primary" : "secondary"} onClick={way.run}>
              {way.action}
            </Button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Below this many sites the list fits on a screen: no search, filters or view switch. */
const FEW_SITES = 6;

function usageBySite() {
  return api("GET /api/usage/sites");
}

/**
 * `/` — the home of someone who looks after many sites: every site at a
 * glance, filed by group, ordered by what needs attention, searchable and
 * filterable; and the ways to add more (a folder of them at once, one
 * folder, a clone, a new site).
 */
export function SitesScreen() {
  const intl = useIntl();
  useTopBar({ crumbs: [{ label: /* i18n: Breadcrumb and window title of the Sites screen, the list of sites this app looks after. Glossary term. */ intl.formatMessage({ id: "dbbuddtm", defaultMessage: "Sites" }) }] });
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const desktop = useMeta((s) => s.meta?.desktop ?? false);
  const { sites, status, error, load, forget } = useSites();
  const groups = useGroups((s) => s.groups);
  const loadGroups = useGroups((s) => s.load);
  const view = useSitesView((s) => s.view);
  const setView = useSitesView((s) => s.setView);
  const leave = useSitesView((s) => s.leave);
  const [filter, setFilter] = useState<SiteFilter>(() => ({ ...NO_FILTER, attention: params.get("attention") === "1" }));
  const [browsing, setBrowsing] = useState<"site" | "parent" | null>(null);
  const [scanPath, setScanPath] = useState<string | null>(null);
  const [cloning, setCloning] = useState(false);
  const [removing, setRemoving] = useState<SiteSummary | null>(null);
  const [removingGroup, setRemovingGroup] = useState<SiteGroup | null>(null);
  const [editingGroup, setEditingGroup] = useState<SiteGroup | "new" | null>(null);
  const [moving, setMoving] = useState<SiteSummary | null>(null);
  const [noting, setNoting] = useState<SiteSummary | null>(null);
  const [details, setDetails] = useState<SiteSummary | null>(null);
  const [dragging, setDragging] = useState(false);
  const usage = useQuery(["usage", "sites"], usageBySite);

  useEffect(() => {
    leave();
    void loadGroups();
  }, [leave, loadGroups]);
  useServerEvent("sites.updated", () => void loadGroups());

  // The attention indicator links here with ?attention=1.
  useEffect(() => {
    if (params.get("attention") === "1") setFilter((current) => ({ ...current, attention: true }));
  }, [params]);

  const openPath = useCallback(
    async (path: string) => {
      const site = await api("POST /api/sites/open", { body: { path } });
      setBrowsing(null);
      void load();
      navigate(`/sites/${site.id}`);
    },
    [load, navigate],
  );

  const openFolder = useCallback(async () => {
    if (desktop) {
      const picked = await pickFolderNatively();
      if (picked === null) return;
      if (picked !== undefined) {
        try {
          await openPath(picked);
        } catch (caught) {
          notify({
            tone: "danger",
            // i18n: Toast title when a folder chosen in the desktop app's folder picker couldn't be opened as a site; the body says why.
            title: currentIntl().formatMessage({ id: "m7xa93ci", defaultMessage: "Couldn’t open that folder" }),
            body: errorShape(caught).message,
            detail: errorShape(caught).detail,
          });
        }
        return;
      }
    }
    setBrowsing("site");
  }, [desktop, openPath]);

  const addFromFolder = useCallback(async () => {
    if (desktop) {
      const picked = await pickFolderNatively();
      if (picked === null) return;
      if (picked !== undefined) {
        setScanPath(picked);
        return;
      }
    }
    setBrowsing("parent");
  }, [desktop]);

  useEffect(() => {
    const open = params.get("open");
    if (open !== "folder" && open !== "sites") return;
    setParams({}, { replace: true });
    void (open === "sites" ? addFromFolder() : openFolder());
  }, [params, setParams, openFolder, addFromFolder]);

  useEffect(() => {
    const end = () => setDragging(false);
    const start = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("application/x-site-id")) setDragging(true);
    };
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, []);

  const ways: Way[] = [
    {
      icon: "sites",
      // i18n: Heading of the first way to add sites, on the Sites screen before any site is added: every site in one folder at once.
      title: intl.formatMessage({ id: "kz9xbi31", defaultMessage: "Add sites from a folder" }),
      // i18n: Under the heading “Add sites from a folder” on the Sites screen before any site is added. A client is whom a site is for (glossary term).
      body: intl.formatMessage({ id: "ylx68fza", defaultMessage: "Choose the folder that holds your clients’ sites. Every site in it is listed, ready to add in one go." }),
      // i18n: Button under “Add sites from a folder” on the Sites screen before any site is added: opens the folder chooser.
      action: intl.formatMessage({ id: "c9byjoeh", defaultMessage: "Add sites from a folder" }),
      run: () => void addFromFolder(),
      primary: true,
    },
    {
      icon: "folder",
      // i18n: Heading of the second way to add sites, on the Sites screen before any site is added: open one site's folder.
      title: intl.formatMessage({ id: "iy06wxi3", defaultMessage: "Open a folder" }),
      // i18n: Under the heading “Open a folder” on the Sites screen before any site is added.
      body: intl.formatMessage({ id: "g9p7kbts", defaultMessage: "One site already on this computer. Its pages are found for you." }),
      // i18n: Button under “Open a folder” on the Sites screen before any site is added: opens the folder chooser.
      action: intl.formatMessage({ id: "lfkau8fw", defaultMessage: "Open a folder" }),
      run: () => void openFolder(),
    },
    {
      icon: "clone",
      // i18n: Heading of the third way to add sites, on the Sites screen before any site is added: copy one from a code host. Clone is a glossary term.
      title: intl.formatMessage({ id: "va8qbg5d", defaultMessage: "Clone a site" }),
      // i18n: Under the heading “Clone a site” on the Sites screen before any site is added. Code host is a glossary term (GitHub, GitLab, Bitbucket).
      body: intl.formatMessage({ id: "xoxy79uy", defaultMessage: "Copy a site from GitHub or another code host, then edit it here." }),
      // i18n: Button under “Clone a site” on the Sites screen before any site is added: opens the Clone a site dialog. Clone is a glossary term.
      action: intl.formatMessage({ id: "lqopk1sp", defaultMessage: "Clone a site" }),
      run: () => setCloning(true),
    },
    {
      icon: "plus",
      // i18n: Heading of the fourth way to add sites, on the Sites screen before any site is added: make a new site with the assistant.
      title: intl.formatMessage({ id: "tb8oyv4l", defaultMessage: "Create a new site" }),
      // i18n: Under the heading “Create a new site” on the Sites screen before any site is added. A starter is a ready-made site to start from, and the assistant is the AI you chat with (glossary terms).
      body: intl.formatMessage({ id: "bsz2sqlk", defaultMessage: "Describe it in a few lines; a starter is set up and the assistant builds it." }),
      // i18n: Button under “Create a new site” on the Sites screen before any site is added: opens the new-site steps.
      action: intl.formatMessage({ id: "giqru6ob", defaultMessage: "Create a site" }),
      run: () => navigate("/new"),
    },
  ];

  const previews = usePreview((s) => s.bySite);
  // Preview states arrive as events; the list itself is only refetched when a site changes.
  const list = useMemo(() => (sites ?? []).map((site) => (previews[site.id] ? { ...site, previewState: previews[site.id]!.state } : site)), [sites, previews]);
  const groupList = useMemo(() => groups ?? [], [groups]);
  const visible = useMemo(() => filterSites(list, filter, groupList), [list, filter, groupList]);
  // A single group chosen: show just that section; otherwise every group (empty ones too, to drop onto).
  const sections = useMemo(() => {
    const all = groupSites(visible, groupList);
    if (filter.group !== "all") return all.filter((section) => (filter.group === "none" ? section.group === null : section.group?.id === filter.group));
    return isFiltered(filter) ? all.filter((section) => section.sites.length > 0) : all;
  }, [visible, groupList, filter]);
  const attention = list.filter(needsAttention).length;
  const frameworks = frameworksOf(list);
  // A filter arriving with the address (the status bar's "needs attention") keeps its controls, so it can be cleared.
  const toolbar = list.length >= FEW_SITES || isFiltered(filter);
  const shownView = toolbar ? view : "cards";
  const usageFor = (siteId: string) => usage.data?.sites.find((entry) => entry.siteId === siteId);
  // i18n: Button and menu name on the Sites screen: the menu of ways to add sites (and a group). Keep it short.
  const addSites = intl.formatMessage({ id: "o6o34uvr", defaultMessage: "Add sites" });
  // i18n: Shown on the confirm button, in place of its label, while a site, or a group, is being removed. Keep it short.
  const removingLabel = intl.formatMessage({ id: "wckr7zjk", defaultMessage: "Removing…" });

  const actions: SiteMenuActions = {
    move: setMoving,
    note: setNoting,
    details: setDetails,
    remove: setRemoving,
    findFolder: () => void openFolder(),
    go: (to) => navigate(to),
  };
  const groupActions = {
    rename: (group: SiteGroup) => setEditingGroup(group),
    remove: (group: SiteGroup) => setRemovingGroup(group),
    toggle: (group: SiteGroup) => {
      useGroups.getState().put({ ...group, collapsed: !group.collapsed });
      void api("PATCH /api/groups/:groupId", { params: { groupId: group.id }, body: { collapsed: !group.collapsed } }).catch(() => void loadGroups());
    },
    drop: (siteId: string, group: SiteGroup | null) => {
      const site = list.find((candidate) => candidate.id === siteId);
      if (!site || (site.group ?? null) === (group?.id ?? null)) return;
      void fileSite(site, { group: group?.id ?? null }).then((saved) => {
        if (saved) notify({ tone: "neutral", title: movedTitle(site.name, group?.name) });
      });
    },
  };

  let body;
  if (status === "error" && !sites) {
    body = <ErrorState title={/* i18n: Error title on the Sites screen when the list of sites couldn't load; the error below says why. */ intl.formatMessage({ id: "vrhlyp3h", defaultMessage: "Couldn’t load your sites" })} error={error} onRetry={() => void load()} />;
  } else if (!sites) {
    body = <CardsSkeleton />;
  } else if (sites.length === 0) {
    body = <FirstRun ways={ways} />;
  } else {
    body = (
      <>
        <PageHeader
          // i18n: Heading of the Sites screen, the list of every site this app looks after.
          title={intl.formatMessage({ id: "ew8bds7m", defaultMessage: "Your sites" })}
          actions={
            <Menu
              label={addSites}
              placement="bottom-end"
              items={[
                { id: "folder-of-sites", label: /* i18n: Item in the Add sites menu on the Sites screen: opens the folder chooser to add every site in one folder. */ intl.formatMessage({ id: "z5n7cn81", defaultMessage: "Add sites from a folder…" }), icon: "sites", onSelect: () => void addFromFolder() },
                { id: "folder", label: /* i18n: Item in the Add sites menu on the Sites screen: opens the folder chooser to open one site's folder. */ intl.formatMessage({ id: "bw01c0n7", defaultMessage: "Open one folder…" }), icon: "folder", onSelect: () => void openFolder() },
                { id: "clone", label: /* i18n: Item in the Add sites menu on the Sites screen: opens the Clone a site dialog. Clone is a glossary term. */ intl.formatMessage({ id: "prbdd3xe", defaultMessage: "Clone a site…" }), icon: "clone", onSelect: () => setCloning(true) },
                { id: "new", label: /* i18n: Item in the Add sites menu on the Sites screen: opens the new-site steps. */ intl.formatMessage({ id: "tz26951s", defaultMessage: "Create a new site…" }), icon: "plus", onSelect: () => navigate("/new") },
                { kind: "separator", id: "sep" },
                { id: "group", label: /* i18n: Item in the Add sites menu on the Sites screen: opens the dialog that makes a group. Group is a glossary term. */ intl.formatMessage({ id: "ohih0daf", defaultMessage: "New group…" }), icon: "plus", onSelect: () => setEditingGroup("new") },
              ]}
              trigger={(props) => (
                <button type="button" className="g-btn g-btn--secondary" {...props}>
                  <Icon name="plus" />
                  {addSites}
                  <Icon name="chevron-down" />
                </button>
              )}
            />
          }
        />
        {toolbar ? (
          <div className="sites-toolbar" role="search">
            <label className="sites-search">
              <Icon name="search" />
              <span className="g-sr">{/* i18n: Screen reader label of the search box on the Sites screen. */ intl.formatMessage({ id: "k9mogkq5", defaultMessage: "Search sites" })}</span>
              <Input
                size="sm"
                type="search"
                value={filter.query}
                // i18n: Placeholder of the search box on the Sites screen: what a site can be found by. A client is whom a site is for, a note is text kept with a site, and the address is its live address (glossary terms).
                placeholder={intl.formatMessage({ id: "lapqgsbl", defaultMessage: "Search by name, client, note or address" })}
                onChange={(event) => setFilter({ ...filter, query: event.target.value })}
              />
            </label>
            {groupList.length > 0 ? (
              <Select
                // i18n: Screen reader label of the menu on the Sites screen that shows only one group's sites. Group is a glossary term.
                aria-label={intl.formatMessage({ id: "rs3yl53x", defaultMessage: "Group" })}
                value={filter.group}
                onChange={(group) => setFilter({ ...filter, group })}
                options={[
                  { value: "all", label: /* i18n: First choice in the Sites screen's group filter: show the sites of every group. Keep it short. */ intl.formatMessage({ id: "pqv6hm1f", defaultMessage: "Every group" }) },
                  ...groupList.map((group) => ({ value: group.id, label: group.name })),
                  { value: "none", label: /* i18n: Last choice in the Sites screen's group filter: show only the sites in no group. Keep it short. */ intl.formatMessage({ id: "j8xxbj47", defaultMessage: "Not in a group" }) },
                ]}
              />
            ) : null}
            {frameworks.length > 1 ? (
              <Select
                // i18n: Screen reader label of the menu on the Sites screen that shows only the sites of one framework (such as Astro or Hugo).
                aria-label={intl.formatMessage({ id: "oj8v9mx8", defaultMessage: "Kind of site" })}
                value={filter.framework}
                onChange={(framework) => setFilter({ ...filter, framework })}
                options={[
                  { value: "all", label: /* i18n: First choice in the Sites screen's framework filter: show sites of every kind. Keep it short. */ intl.formatMessage({ id: "pxtfsffk", defaultMessage: "Every kind" }) },
                  ...frameworks.map((entry) => ({
                    value: entry.id,
                    label: intl.formatMessage(
                      // i18n: A choice in the Sites screen's framework filter. {framework} is the framework's name (such as Astro), {count} how many sites use it.
                      { id: "qyoy64hp", defaultMessage: "{framework} ({count})" },
                      { framework: entry.name, count: entry.count },
                    ),
                  })),
                ]}
              />
            ) : null}
            <button type="button" className={cx("g-chip sites-attention-chip", filter.attention && "sites-attention-chip--on")} aria-pressed={filter.attention} onClick={() => setFilter({ ...filter, attention: !filter.attention })}>
              <ProofMark kind="bang" />
              {attention
                ? intl.formatMessage(
                    // i18n: Filter chip on the Sites screen that shows only the sites with something waiting. {count} is how many sites need attention. Needs attention is a glossary term. Keep it short.
                    { id: "lbqmdx1x", defaultMessage: "Needs attention · {count}" },
                    { count: attention },
                  )
                : /* i18n: Filter chip on the Sites screen that shows only the sites with something waiting, when none do. Needs attention is a glossary term. Keep it short. */ intl.formatMessage({ id: "swgrohq4", defaultMessage: "Needs attention" })}
            </button>
            {isFiltered(filter) ? (
              <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>
                {/* i18n: Button on the Sites screen that clears the search and every filter. Keep it short. */ intl.formatMessage({ id: "r6oa1izq", defaultMessage: "Clear" })}
              </Button>
            ) : null}
            <span className="g-toolbar__spacer" />
            <SegmentedControl
              // i18n: Screen reader name of the switch on the Sites screen between cards and a list.
              label={intl.formatMessage({ id: "r2ml4lhn", defaultMessage: "Show sites as" })}
              value={view}
              onChange={setView}
              options={[
                { value: "cards", label: <Glyph name="cards" />, title: /* i18n: Tooltip and screen reader label of the view switch's first button on the Sites screen: sites as cards with pictures. Keep it to a word. */ intl.formatMessage({ id: "vh9zkngx", defaultMessage: "Cards" }) },
                { value: "list", label: <Glyph name="rows" />, title: /* i18n: Tooltip and screen reader label of the view switch's second button on the Sites screen: sites as a list of rows. Keep it to a word. */ intl.formatMessage({ id: "rrgzyk3f", defaultMessage: "List" }) },
              ]}
            />
          </div>
        ) : null}
        {visible.length === 0 ? (
          <EmptyState
            compact
            title={
              filter.attention && !filter.query
                ? /* i18n: Sites screen, in place of the list, when the Needs attention filter is on and no site has anything waiting. */ intl.formatMessage({ id: "h6kk2uma", defaultMessage: "Nothing needs attention." })
                : /* i18n: Sites screen, in place of the list, when no site matches the search and filters. */ intl.formatMessage({ id: "oojw8ca9", defaultMessage: "No sites match." })
            }
            body={
              filter.attention && !filter.query
                ? /* i18n: Under “Nothing needs attention.” on the Sites screen. */ intl.formatMessage({ id: "sg103b0q", defaultMessage: "Every site is published and up to date." })
                : /* i18n: Under “No sites match.” on the Sites screen. */ intl.formatMessage({ id: "q9o6s7f1", defaultMessage: "Try a shorter word, or clear the filters." })
            }
            actions={
              <Button variant="secondary" onClick={() => setFilter(NO_FILTER)}>
                {/* i18n: Button under “No sites match.” or “Nothing needs attention.” on the Sites screen: clears the search and every filter. */ intl.formatMessage({ id: "mf6r2mma", defaultMessage: "Show every site" })}
              </Button>
            }
          />
        ) : (
          <div className={cx("sites-sections", `sites-sections--${shownView}`, dragging && "sites-sections--dragging")}>
            {sections.map((section) => (
              <GroupSection key={section.group?.id ?? "none"} section={section} view={shownView} actions={actions} groupActions={groupActions} dragging={dragging} headless={groupList.length === 0} />
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="app-screen sites-screen">
      <div className="app-screen__inner">{body}</div>
      <FolderBrowserDialog
        open={browsing !== null}
        purpose={browsing ?? "site"}
        onClose={() => setBrowsing(null)}
        onOpen={async (path) => {
          if (browsing === "parent") {
            setBrowsing(null);
            setScanPath(path);
            return;
          }
          await openPath(path);
        }}
      />
      <AddFromFolderDialog
        path={scanPath}
        groups={groupList}
        onClose={() => setScanPath(null)}
        onChooseAnother={() => {
          setScanPath(null);
          void addFromFolder();
        }}
        onAdded={(result) => {
          setScanPath(null);
          void load();
          notify({ tone: result.added.length ? "success" : "neutral", ...addedMessage(result) });
        }}
      />
      <CloneDialog open={cloning} onClose={() => setCloning(false)} />
      <GroupDialog open={editingGroup !== null} group={editingGroup === "new" ? null : editingGroup} onClose={() => setEditingGroup(null)} />
      <MoveDialog site={moving} groups={groupList} onClose={() => setMoving(null)} onNewGroup={() => setEditingGroup("new")} />
      <NoteDialog site={noting} onClose={() => setNoting(null)} />
      <DetailsDialog site={details} group={groupList.find((group) => group.id === details?.group)} usage={details ? usageFor(details.id) : undefined} onClose={() => setDetails(null)} />
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={
          removing
            ? intl.formatMessage(
                // i18n: Title of the confirmation that takes a site off this app's list (its folder stays). {name} is the site's name. Remove is a glossary term, not Delete.
                { id: "kxupxw3r", defaultMessage: "Remove {name} from this app?" },
                { name: removing.name },
              )
            : /* i18n: Title of the confirmation that takes a site off this app's list, while it closes. Remove is a glossary term, not Delete. */ intl.formatMessage({ id: "aslc1kx5", defaultMessage: "Remove this site from this app?" })
        }
        // i18n: Body of the confirmation that takes a site off this app's list. A key is a service's key (for AI or media storage, say) and an author is the name versions are published under, when kept for this site only.
        body={intl.formatMessage({ id: "u0ml2tfb", defaultMessage: "It leaves this list. Its folder and files stay exactly where they are, and you can add it again any time. Any key or author kept for this site alone is forgotten." })}
        // i18n: Confirm button that takes a site off this app's list. Remove is a glossary term, not Delete. Keep it short.
        confirmLabel={intl.formatMessage({ id: "ad89cj7z", defaultMessage: "Remove site" })}
        busyLabel={removingLabel}
        // i18n: Button in the confirmation that takes a site off this app's list: closes it, keeping the site (“it” is the site). Keep it short.
        cancelLabel={intl.formatMessage({ id: "ksvzcwmu", defaultMessage: "Keep it" })}
        // i18n: Error title when taking a site off this app's list failed; the error below says why.
        errorTitle={intl.formatMessage({ id: "v0jujt2m", defaultMessage: "Couldn’t remove the site" })}
        onConfirm={async () => {
          if (!removing) return;
          await forget(removing.id);
          notify({
            tone: "neutral",
            title: intl.formatMessage(
              // i18n: Toast title after a site was taken off this app's list. {name} is the site's name.
              { id: "z2rqylva", defaultMessage: "Removed {name}" },
              { name: removing.name },
            ),
            // i18n: Toast body after a site was taken off this app's list.
            body: intl.formatMessage({ id: "qmtxw1i0", defaultMessage: "Its files are still on disk." }),
          });
        }}
      />
      <ConfirmDialog
        open={Boolean(removingGroup)}
        onClose={() => setRemovingGroup(null)}
        title={intl.formatMessage(
          // i18n: Title of the confirmation that removes a group of sites (its sites stay). {name} is the group's name. Group is a glossary term.
          { id: "l16x7bvn", defaultMessage: "Remove the group {name}?" },
          { name: removingGroup?.name ?? "" },
        )}
        // i18n: Body of the confirmation that removes a group of sites.
        body={intl.formatMessage({ id: "us0hrm7g", defaultMessage: "Its sites stay in your list, in no group. Nothing in their folders changes." })}
        // i18n: Confirm button that removes a group of sites. Keep it short.
        confirmLabel={intl.formatMessage({ id: "yo6e5yd2", defaultMessage: "Remove group" })}
        busyLabel={removingLabel}
        // i18n: Button in the confirmation that removes a group of sites: closes it, keeping the group (“it” is the group). Keep it short.
        cancelLabel={intl.formatMessage({ id: "pfirjpki", defaultMessage: "Keep it" })}
        // i18n: Error title when removing a group of sites failed; the error below says why.
        errorTitle={intl.formatMessage({ id: "zk1nvzf6", defaultMessage: "Couldn’t remove the group" })}
        onConfirm={async () => {
          if (!removingGroup) return;
          await api("DELETE /api/groups/:groupId", { params: { groupId: removingGroup.id } });
          await Promise.all([loadGroups(), load()]);
        }}
      />
    </div>
  );
}
