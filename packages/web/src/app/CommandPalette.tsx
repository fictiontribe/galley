import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import { requestLeave } from "@/lib/leaveGuard";
import type { SearchHit } from "@galley/core/types";
import type { ApiRouteKey } from "@galley/core/api";
import { useAccount, useMay, useShows } from "@/lib/may";
import { api } from "@/lib/api";
import { collectionIcon, visibleCollections } from "@/lib/collections";
import { collectionNouns, count } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { usePendingCount } from "@/lib/stores/changes";
import { usePreview } from "@/lib/stores/preview";
import { useHostedInstall } from "@/lib/stores/meta";
import { useEditorHostingUi } from "@/features/hosting/useHosting";
import { useSite } from "@/lib/stores/site";
import { useSites } from "@/lib/stores/sites";
import { Dialog, Icon, Kbd, Spinner, type IconName } from "@/ui";
import { isKitFile } from "@/features/forms/logic/locate";
import { useHasHost } from "@/features/deploy/useDeploy";
import { serverPageName } from "@/features/install/logic";
import { useChrome } from "./chrome";
import { screenHref, siteScreens } from "./nav";
import { chooseTheme } from "./theme";
import { useUi } from "@/lib/stores/ui";
import { themeCommands, type ThemeSetting } from "@/lib/theme";
import { goToSite, inDesktop, openInNewWindow } from "@/features/sites/actions";
import { attentionChips, rankSites } from "@/features/sites/logic";
import { useSiteShortcuts } from "@/features/sites/session";
import { useGroups } from "@/features/sites/store";
import { useNameOf } from "@/lib/names";

type Group = "go" | "actions" | "sites" | "content";

const GROUP_NAMES: Record<Group, Descriptor> = {
  // i18n: Command palette heading over the screens and pages it can jump to.
  go: message({ id: "r783fcbs", defaultMessage: "Go to" }),
  // i18n: Command palette heading over the things it can do (publish, start the preview, switch the theme).
  actions: message({ id: "zlrupp6y", defaultMessage: "Actions" }),
  // i18n: Command palette heading over the other sites it can switch to. Sites is a glossary term.
  sites: message({ id: "up2cljzf", defaultMessage: "Sites" }),
  // i18n: Command palette heading over the site's pages whose words match what was typed.
  content: message({ id: "d0dufli3", defaultMessage: "Content" }),
};

/* i18n: Command palette hint beside Open the proof and Publish changes: how many changes are
   waiting to be published. */
const CHANGES = message({ id: "qvtndday", defaultMessage: "{count, plural, one {# change} other {# changes}}" });

interface Command {
  id: string;
  group: Group;
  label: string;
  hint?: string;
  icon: IconName;
  run: () => void;
  /** The route this command exists to reach: left out for someone who may not call it. */
  route?: ApiRouteKey;
}

const THEME_ICON: Record<ThemeSetting, IconName> = { light: "sun", dark: "moon", system: "theme-system" };

/** The theme rows: every theme but the one in use ("Switch to dark theme", "Match my system’s theme"). */
function themeRows(theme: ThemeSetting): Command[] {
  return themeCommands(theme).map((command) => ({ id: command.id, group: "actions", label: command.label, icon: THEME_ICON[command.theme], run: () => chooseTheme(command.theme) }));
}

/** Labels use typographic apostrophes; a typed one is usually straight. */
function plain(text: string): string {
  return text.toLowerCase().replace(/[\u2018\u2019]/g, "'");
}

/** Every word of the query appears in the label (case-insensitive). */
function matches(label: string, query: string): boolean {
  const text = plain(label);
  return plain(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

function useSearch(siteId: string | null, query: string): { hits: SearchHit[]; searching: boolean } {
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (!siteId || q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      api("GET /api/sites/:siteId/search", { params: { siteId }, query: { q, limit: 8 }, signal: controller.signal })
        .then((result) => setHits(result))
        .catch(() => setHits([]))
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [siteId, query]);
  return { hits, searching };
}

/** ⌘K / Ctrl-K: jump to a collection or screen, search content, Proof, Publish, switch site. */
export function CommandPalette() {
  const intl = useIntl();
  const open = useChrome((s) => s.paletteOpen);
  const setOpen = useChrome((s) => s.setPaletteOpen);
  const setPublishOpen = useChrome((s) => s.setPublishOpen);
  const routerNavigate = useNavigate();
  // A screen with unsaved work (the theme editor) is asked first (lib/leaveGuard.ts).
  const navigate = (to: string) => requestLeave(() => routerNavigate(to));
  const siteId = useSite((s) => s.siteId);
  const name = useNameOf();
  const detail = useSite((s) => s.detail);
  const sites = useSites((s) => s.sites) ?? [];
  const groups = useGroups((s) => s.groups);
  // A hosted install has one site: no other sites to jump or switch to, no groups to load.
  const hosted = useHostedInstall();
  // ⌘1…⌘9: the pinned and most recent sites, from anywhere in the app.
  useSiteShortcuts(!hosted);
  useEffect(() => {
    if (open && !hosted && !useGroups.getState().groups) void useGroups.getState().load();
  }, [open, hosted]);
  const pending = usePendingCount();
  const runPreview = usePreview((s) => s.run);
  const previewState = usePreview((s) => (siteId ? s.bySite[siteId]?.state : undefined));
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const { hits, searching } = useSearch(open ? siteId : null, query);
  const may = useMay();
  const shows = useShows();
  const account = useAccount();
  const hasHost = useHasHost(siteId);
  const theme = useUi((s) => s.theme);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      // A text editor with its own ⌘K (the body editor, Markdown fields: "add a link") has already used the key.
      // One rule everywhere: in a text editor ⌘K adds a link; anywhere else it opens the palette.
      if (event.defaultPrevented) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(!useChrome.getState().paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
    }
  }, [open]);

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => navigate(to);
    const changes = intl.formatMessage(CHANGES, { count: pending });
    const list: Command[] = [];
    if (siteId && detail) {
      const base = `/sites/${siteId}`;
      list.push({ id: "home", group: "go", label: /* i18n: Command palette entry that opens Site home, the site's start screen. Glossary term. */ intl.formatMessage({ id: "yudqj30y", defaultMessage: "Site home" }), icon: "home", run: go(base) });
      for (const collection of visibleCollections(detail.model).filter((candidate) => !isKitFile(candidate))) {
        list.push({
          id: `c-${collection.id}`,
          group: "go",
          label: collection.label,
          hint: collection.kind === "entries" ? count(collection.count, collection.singular, collectionNouns(collection).many) : undefined,
          icon: collectionIcon(collection),
          run: go(`${base}/c/${encodeURIComponent(collection.id)}`),
        });
      }
      // A screen the person hid from their own sidebar stays here; one their custom role doesn't show doesn't.
      for (const screen of siteScreens(may, hasHost, shows)) list.push({ id: `site-${screen.id}`, group: "go", label: screen.fullName ?? screen.label, hint: screen.hint, icon: screen.icon, run: go(screenHref(screen, siteId)) });
      list.push({ id: "proof", group: "actions", label: /* i18n: Command palette action that opens Proof, the screen listing every change waiting to be published. Proof is a glossary term. */ intl.formatMessage({ id: "pt6ei9af", defaultMessage: "Open the proof" }), hint: changes, icon: "proof", run: go(`${base}/proof`) });
      if (pending > 0) list.push({ id: "publish", group: "actions", label: /* i18n: Command palette action that opens the publish dialog. */ intl.formatMessage({ id: "ayzx9iok", defaultMessage: "Publish changes" }), hint: changes, icon: "publish", run: () => setPublishOpen(true), route: "POST /api/sites/:siteId/publish" });
      if (previewState === "ready") {
        list.push(
          { id: "restart", group: "actions", label: /* i18n: Command palette action that restarts the site's preview (its own dev server). Preview is a glossary term. */ intl.formatMessage({ id: "jau7jk1e", defaultMessage: "Restart preview" }), icon: "refresh", run: () => void runPreview(siteId, "restart") },
          { id: "stop", group: "actions", label: /* i18n: Command palette action that stops the site's preview (its own dev server). Preview is a glossary term. */ intl.formatMessage({ id: "f5fkxn6t", defaultMessage: "Stop preview" }), icon: "stop", run: () => void runPreview(siteId, "stop") },
        );
      } else list.push({ id: "start", group: "actions", label: /* i18n: Command palette action that starts the site's preview (its own dev server). Preview is a glossary term. */ intl.formatMessage({ id: "vtawfpb3", defaultMessage: "Start preview" }), icon: "play", run: () => void runPreview(siteId, "start") });
      list.push(
        { id: "ask", group: "actions", label: /* i18n: Command palette action that opens the editor with the assistant, to ask for a change. */ intl.formatMessage({ id: "eql0qvup", defaultMessage: "Ask the assistant" }), icon: "chat", run: go(`${base}/edit`) },
        {
          id: "import-wordpress",
          group: "actions",
          label: /* i18n: Command palette action that opens the WordPress import for this site. */ intl.formatMessage({ id: "g8hdduc5", defaultMessage: "Bring your WordPress site" }),
          // i18n: Command palette hint beside Bring your WordPress site: what the import makes. Proof checks the changes.
          hint: intl.formatMessage({ id: "t4rkc8a9", defaultMessage: "Posts, pages and images as changes to check" }),
          icon: "download",
          run: go(`${base}/import`),
        },
      );
      // A hosted install never makes other installs.
      if (!hosted) {
        const hostEditor = () => {
          useEditorHostingUi.getState().open(siteId);
          navigate(`${base}/online`);
        };
        list.push({
          id: "host-editor",
          group: "actions",
          label: /* i18n: Command palette action that starts putting this editor on a server, so the site can be edited from anywhere. "The editor" is this app. */ intl.formatMessage({ id: "jxysoa3q", defaultMessage: "Host the editor online" }),
          // i18n: Command palette hint beside Host the editor online: what it is for.
          hint: intl.formatMessage({ id: "h0lpm5ma", defaultMessage: "Edit this site from any browser" }),
          icon: "globe",
          run: hostEditor,
        });
      }
    }
    // i18n: Command palette entry for App settings, this app's own settings. Glossary term.
    const appSettings = intl.formatMessage({ id: "zy8n53ml", defaultMessage: "App settings" });
    // Inside the site, its Plugins row above is the one: the same page, read for this site.
    const plugins: Command[] = siteId
      ? []
      : [
          {
            id: "plugins",
            group: "go",
            label: /* i18n: Command palette entry for Plugins, the add-ons for this app's sites. Glossary term. */ intl.formatMessage({ id: "alqq5ydi", defaultMessage: "Plugins" }),
            // i18n: Command palette hint beside Plugins outside a site: the kinds of plugins there are. A few words.
            hint: intl.formatMessage({ id: "hi2cl8zv", defaultMessage: "Generators, destinations, tools" }),
            icon: "plugin",
            run: go("/plugins"),
            route: "POST /api/plugins/enabled",
          },
        ];
    if (hosted) {
      list.push(
        {
          id: "install",
          group: "go",
          label: serverPageName(account !== null),
          hint: account
            ? /* i18n: Command palette hint beside People and server (an owner's page on a hosted editor): what the page holds. */ intl.formatMessage({ id: "yjlf6hre", defaultMessage: "People, address and backups" })
            : /* i18n: Command palette hint beside the server page of a hosted editor from before accounts: what the page holds. */ intl.formatMessage({ id: "e5mxhcjy", defaultMessage: "Address, password and backups" }),
          icon: "install",
          run: go("/install"),
          route: "GET /api/install",
        },
        { id: "settings", group: "go", label: appSettings, icon: "settings", run: go("/settings"), route: "PATCH /api/settings" },
        ...plugins,
      );
      if (account)
        list.push({
          id: "account",
          group: "go",
          label: /* i18n: Command palette entry for Your account, the signed-in person's own page. */ intl.formatMessage({ id: "n30ugiac", defaultMessage: "Your account" }),
          // i18n: Command palette hint beside Your account: what the page holds.
          hint: intl.formatMessage({ id: "ant73z44", defaultMessage: "Name, e-mail and password" }),
          icon: "person",
          run: go("/account"),
        });
      if (!siteId) list.push({ id: "site", group: "go", label: /* i18n: Command palette entry outside the site on a hosted editor (which has one site): goes back to it. */ intl.formatMessage({ id: "m90eu2n8", defaultMessage: "The site" }), icon: "folder-site", run: go("/") });
      list.push(...themeRows(theme));
      return list.filter((command) => !command.route || may(command.route));
    }
    list.push(
      { id: "sites", group: "go", label: /* i18n: Command palette entry for the Sites screen, the list of every site. Sites is a glossary term. */ intl.formatMessage({ id: "adu06ysr", defaultMessage: "All sites" }), icon: "sites", run: go("/") },
      { id: "new", group: "actions", label: /* i18n: Command palette action that starts making a new site. */ intl.formatMessage({ id: "rbhxhh8p", defaultMessage: "Create a new site" }), icon: "plus", run: go("/new") },
      { id: "settings", group: "go", label: appSettings, icon: "settings", run: go("/settings") },
      ...plugins,
    );
    // Every site, each to where it was left; the hint says what it's waiting on, or its group.
    for (const site of sites) {
      if (site.id === siteId || site.missing) continue;
      const waiting = attentionChips(site).find((chip) => chip.attention)?.label;
      const group = groups?.find((candidate) => candidate.id === site.group)?.name;
      list.push({ id: `s-${site.id}`, group: "sites", label: /* i18n: Command palette entry that opens another site. {name} is the site's name. */ intl.formatMessage({ id: "cpeadxsi", defaultMessage: "Switch to {name}" }, { name: site.name }), hint: waiting ?? group, icon: "folder-site", run: () => goToSite(navigate, site.id) });
      if (inDesktop()) list.push({ id: `w-${site.id}`, group: "sites", label: /* i18n: Command palette entry in the desktop app that opens another site in a window of its own. {name} is the site's name. */ intl.formatMessage({ id: "ewpeusem", defaultMessage: "Open {name} in a new window" }, { name: site.name }), icon: "external", run: () => openInNewWindow(site.id) });
    }
    list.push({ id: "add-sites", group: "actions", label: /* i18n: Command palette action that finds the sites in a folder on this computer and adds them. */ intl.formatMessage({ id: "xqq9ts3e", defaultMessage: "Add sites from a folder" }), icon: "sites", run: go("/?open=sites") });
    list.push(...themeRows(theme));
    return list;
  }, [intl, siteId, detail, sites, groups, pending, previewState, navigate, runPreview, setPublishOpen, hosted, account, may, shows, theme, hasHost]);

  const visible = useMemo(() => {
    const others = query.trim() ? commands.filter((command) => command.group !== "sites" && matches(command.label, query)) : commands.filter((command) => command.group !== "sites");
    // A query that names a site lists sites first, best match first (by name, initials, group or note).
    const ranked = query.trim() && !hosted ? rankSites(sites.filter((site) => site.id !== siteId), query, groups ?? []) : [];
    const siteCommands = ranked.flatMap((site) => commands.filter((command) => command.id === `s-${site.id}` || command.id === `w-${site.id}`));
    const filtered = [...siteCommands, ...others];
    // One row per page: the first (best-ranked) place the words were found.
    const firstPerPage = hits.filter((hit, index) => hits.findIndex((other) => other.path === hit.path) === index);
    const content: Command[] = firstPerPage.map((hit, index) => ({
      id: `h-${index}-${hit.path}`,
      group: "content",
      label: name(hit),
      hint: hit.location.kind === "field" ? hit.location.label : hit.excerpt,
      icon: "page",
      run: () => navigate(`/sites/${siteId}/edit?path=${encodeURIComponent(hit.path)}`),
    }));
    return [...filtered, ...content];
  }, [commands, hits, query, navigate, siteId, sites, groups, hosted, name]);

  useEffect(() => {
    setActive((index) => Math.min(index, Math.max(0, visible.length - 1)));
  }, [visible.length]);

  const choose = (command: Command | undefined) => {
    if (!command) return;
    setOpen(false);
    command.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") setActive((index) => (index + 1) % Math.max(1, visible.length));
    else if (event.key === "ArrowUp") setActive((index) => (index - 1 + visible.length) % Math.max(1, visible.length));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(visible.length - 1);
    else if (event.key === "Enter") choose(visible[active]);
    else return;
    event.preventDefault();
  };

  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  let lastGroup: Group | null = null;
  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title={/* i18n: Name of the command palette (⌘K), read by screen readers: it searches the site's pages and jumps to screens. */ intl.formatMessage({ id: "zffjwq0f", defaultMessage: "Search and jump" })}
      hideTitle
      size="lg"
      className="app-palette"
      initialFocus={input}
    >
      <div className="app-palette__search">
        <Icon name="search" />
        <input
          ref={input}
          className="app-palette__input"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={visible[active] ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-label={/* i18n: Screen reader label of the command palette's search box. */ intl.formatMessage({ id: "v8t1ltn5", defaultMessage: "Search pages, or type a command" })}
          placeholder={
            siteId
              ? /* i18n: Placeholder of the command palette's search box inside a site. */ intl.formatMessage({ id: "hef227le", defaultMessage: "Search pages, or jump to…" })
              : /* i18n: Placeholder of the command palette's search box outside a site. */ intl.formatMessage({ id: "t0uga9is", defaultMessage: "Jump to…" })
          }
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        {searching ? <Spinner label={/* i18n: Screen reader label of the spinner while the command palette searches the site's pages. */ intl.formatMessage({ id: "y1mjsgjy", defaultMessage: "Searching" })} /> : null}
      </div>
      <div className="app-palette__list" id={listId} role="listbox" aria-label={/* i18n: Screen reader name of the command palette's list of results. */ intl.formatMessage({ id: "nvzcztay", defaultMessage: "Results" })}>
        {visible.length === 0 ? (
          <p className="app-palette__empty">
            {searching
              ? /* i18n: Shown in the command palette while it searches the site's pages. */ intl.formatMessage({ id: "d6rqdrtj", defaultMessage: "Searching…" })
              : /* i18n: Shown in the command palette when nothing matches. {query} is what was typed. */ intl.formatMessage({ id: "n0gyerln", defaultMessage: "Nothing matches “{query}”. Try a shorter word." }, { query: query.trim() })}
          </p>
        ) : (
          visible.map((command, index) => {
            const heading = command.group !== lastGroup ? command.group : null;
            lastGroup = command.group;
            return (
              <div key={command.id} role="presentation">
                {heading ? (
                  <div className="g-eyebrow app-palette__group" role="presentation">
                    {intl.formatMessage(GROUP_NAMES[heading])}
                  </div>
                ) : null}
                <div
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  className="app-palette__option"
                  onMouseMove={() => setActive(index)}
                  onClick={() => choose(command)}
                >
                  <Icon name={command.icon} />
                  <span className="app-palette__label">{command.label}</span>
                  {command.hint ? <span className="app-palette__hint">{command.hint}</span> : null}
                </div>
              </div>
            );
          })
        )}
      </div>
      <div className="app-palette__foot">
        <span>
          {/* i18n: Keyboard hint at the foot of the command palette. {keys} is the up and down arrow keys, shown as keys. */ intl.formatMessage({ id: "b1ztycys", defaultMessage: "{keys} to move" }, { keys: <Kbd keys={["up", "down"]} /> })}
        </span>
        <span>
          {/* i18n: Keyboard hint at the foot of the command palette. {keys} is the Enter key, shown as a key. */ intl.formatMessage({ id: "wfs85kye", defaultMessage: "{keys} to open" }, { keys: <Kbd keys={["enter"]} /> })}
        </span>
        <span>
          {/* i18n: Keyboard hint at the foot of the command palette. {keys} is the Escape key, shown as a key. */ intl.formatMessage({ id: "cqusc2lz", defaultMessage: "{keys} to close" }, { keys: <Kbd keys={["escape"]} /> })}
        </span>
      </div>
    </Dialog>
  );
}
