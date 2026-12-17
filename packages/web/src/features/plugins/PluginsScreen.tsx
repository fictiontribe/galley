import { useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { useSearchParams } from "react-router-dom";
import type { PluginList } from "@galley/core/api";
import type { PluginInfo, PluginSource } from "@galley/core/types";
import { useTopBar } from "@/app/chrome";
import { useManagedAi } from "@/lib/credits";
import { message } from "@/lib/intl";
import { useHostedInstall, useMeta } from "@/lib/stores/meta";
import { useSites } from "@/lib/stores/sites";
import { Button, EmptyState, ErrorState, Icon, Input, Menu, PageHeader, SegmentedControl, Skeleton, TabPanel, Tabs } from "@/ui";
import "./plugins.css";
import { AddPluginDialog, TrustNote } from "./AddPlugin";
import { CreatePluginDialog } from "./CreatePluginDialog";
import { DIRECTORY_PLUGINS, FILTER_ABOVE } from "./directory";
import { PluginCard } from "./PluginCard";
import { PluginDirectory } from "./PluginDirectory";
import { PluginDrawer } from "./PluginDrawer";
import { usePluginList } from "./usePlugins";
import { missingSettings, sortPlugins, sourceWords } from "./words";

const ORDER: PluginSource[] = ["site", "user", "builtin"];
type InstalledFilter = "all" | "active" | "attention";

function ListSkeleton() {
  const intl = useIntl();
  return (
    <div
      className="plg-grid"
      aria-busy="true"
      // i18n: Screen-reader label of the Plugins screen's placeholder cards while the list loads.
      aria-label={intl.formatMessage({ id: "t3l6kuez", defaultMessage: "Loading plugins" })}
    >
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="plg-card">
          <Skeleton width={160 - index * 16} height={18} />
          <Skeleton lines={2} />
        </div>
      ))}
    </div>
  );
}

/** Problems first, said once at the top, so a broken plugin isn't missed further down. */
function AttentionLine({ list, onInspect }: { list: PluginList; onInspect: (plugin: PluginInfo) => void }) {
  const intl = useIntl();
  const broken = list.plugins.filter((plugin) => plugin.problems.length > 0);
  if (broken.length === 0) return null;
  return (
    <div className="plg-attention" role="status">
      <span>
        {intl.formatMessage(
          /* i18n: At the top of the Plugins screen, when plugins have problems. {count} is how many; {names} is their
             names, a comma list, like "OpenRouter, Shopify". */
          { id: "gbmest7p", defaultMessage: "{count, plural, one {# plugin isn’t working: {names}.} other {# plugins aren’t working: {names}.}}" },
          { count: broken.length, names: intl.formatList(broken.map((plugin) => plugin.displayName), { style: "narrow" }) },
        )}
      </span>
      <Button size="sm" variant="quiet" onClick={() => onInspect(broken[0]!)}>
        {/* i18n: Button beside the line that says which plugins aren't working: opens the first one's details. Keep it short. */ intl.formatMessage({ id: "gl22pm55", defaultMessage: "Inspect" })}
      </Button>
    </div>
  );
}

interface InstalledViewProps {
  list: PluginList;
  siteId?: string;
  linkSiteId: string | null;
  /** The site whose plugins these are, named on the cards that are on for it. */
  onFor?: string;
  onInspect: (plugin: PluginInfo) => void;
  onBrowseDirectory: () => void;
  onCreateWithAi: () => void;
}

function InstalledView({ list, siteId, linkSiteId, onFor, onInspect, onBrowseDirectory, onCreateWithAi }: InstalledViewProps) {
  const intl = useIntl();
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const { managed } = useManagedAi();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<InstalledFilter>("all");
  // A short list is read at a glance; search and the filter come with a long one.
  const filterable = list.plugins.length > FILTER_ABOVE;

  const attentionCount = useMemo(
    () => list.plugins.filter((p) => p.problems.length > 0 || (p.enabled && missingSettings(p, managed).length > 0)).length,
    [list.plugins, managed],
  );

  const filtered = useMemo(() => {
    const needle = filterable ? query.trim().toLowerCase() : "";
    const status = filterable ? filter : "all";
    return list.plugins.filter((plugin) => {
      if (status === "active" && !plugin.active) return false;
      if (status === "attention" && plugin.problems.length === 0 && !(plugin.enabled && missingSettings(plugin, managed).length > 0)) return false;
      if (!needle) return true;
      const hay = `${plugin.displayName} ${plugin.name} ${plugin.description ?? ""}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [list.plugins, managed, query, filter, filterable]);

  const groups = ORDER.map((source) => ({
    source,
    plugins: sortPlugins(filtered.filter((plugin) => plugin.source === source)),
  })).filter((group) => group.plugins.length > 0);

  if (list.plugins.length === 0) {
    return (
      <EmptyState
        // i18n: Title on the Plugins screen's Installed tab when there are no plugins.
        title={intl.formatMessage({ id: "hbpi8sgn", defaultMessage: "No plugins installed yet." })}
        // i18n: Under "No plugins installed yet." on the Plugins screen.
        body={intl.formatMessage({ id: "bn81klru", defaultMessage: "Explore the community directory or build a custom plugin with AI." })}
        actions={
          <>
            <Button variant="secondary" onClick={onBrowseDirectory}>
              {/* i18n: Button on the empty Installed tab of the Plugins screen: opens the Directory tab. Keep it short. */ intl.formatMessage({ id: "h3x6cher", defaultMessage: "Browse directory" })}
            </Button>
            <Button variant="secondary" icon="chat" onClick={onCreateWithAi}>
              {/* i18n: Button on the empty Installed tab of the Plugins screen: opens Create a plugin with AI. Keep it short. */ intl.formatMessage({ id: "c4yn0ud5", defaultMessage: "Create with AI" })}
            </Button>
          </>
        }
      />
    );
  }

  return (
    <div className="plg-installed">
      <AttentionLine list={list} onInspect={onInspect} />

      {filterable ? (
        <div className="plg-toolbar">
          <div className="plg-search">
            <Icon name="search" size={16} className="plg-search__icon" />
            <Input
              type="search"
              value={query}
              // i18n: Placeholder of the box that filters the Plugins screen's Installed tab by name.
              placeholder={intl.formatMessage({ id: "xhjnpar6", defaultMessage: "Filter installed plugins…" })}
              // i18n: Screen-reader label of the box that filters the Plugins screen's Installed tab by name.
              aria-label={intl.formatMessage({ id: "wcrmz56z", defaultMessage: "Filter installed plugins" })}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <SegmentedControl
            // i18n: Screen-reader label of the status filter on the Plugins screen's Installed tab.
            label={intl.formatMessage({ id: "ux0knsph", defaultMessage: "Filter by status" })}
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: /* i18n: Status filter on the Plugins screen's Installed tab: every plugin. Keep it short. */ intl.formatMessage({ id: "r4x51ffe", defaultMessage: "All" }) },
              { value: "active", label: /* i18n: Status filter on the Plugins screen's Installed tab: plugins in use. Keep it short. */ intl.formatMessage({ id: "kda6yr9b", defaultMessage: "Active" }) },
              ...(attentionCount > 0 ? [{ value: "attention" as const, label: /* i18n: Status filter on the Plugins screen's Installed tab: plugins with a problem or a missing setting. Keep it short. */ intl.formatMessage({ id: "lj79y1l8", defaultMessage: "Needs attention" }) }] : []),
            ]}
          />
        </div>
      ) : null}

      {groups.length === 0 ? (
        <EmptyState
          // i18n: Title on the Plugins screen's Installed tab when no plugin matches the filter.
          title={intl.formatMessage({ id: "hsuou4dt", defaultMessage: "No plugins match that filter." })}
          // i18n: Under "No plugins match that filter." on the Plugins screen.
          body={intl.formatMessage({ id: "hbpz6j9n", defaultMessage: "Try clearing your search, or switch to the directory to discover or generate one." })}
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              {/* i18n: Button that clears the Plugins screen's filter. Keep it short. */ intl.formatMessage({ id: "c0l85pwk", defaultMessage: "Reset filter" })}
            </Button>
          }
        />
      ) : (
        <div className="plg-groups">
          {groups.map(({ source, plugins }) => {
            const heading =
              source === "site" && onFor
                ? /* i18n: Heading over the plugins a site's own settings file names, on the Plugins screen. {site} is the site's name, like "Lind Studio". */ intl.formatMessage({ id: "xlgt3b6h", defaultMessage: "Named by {site}" }, { site: onFor })
                : sourceWords(source, hosted);
            return (
              <section key={source} className="plg-group" aria-label={heading}>
                {/* One group still has its heading, for screen readers, so the cards' own headings sit under one. */}
                <h2 className={groups.length > 1 ? "app-section__title" : "g-sr"}>{heading}</h2>
                <div className="plg-grid">
                  {plugins.map((plugin) => (
                    <PluginCard key={`${plugin.source}-${plugin.name}`} plugin={plugin} conflicts={list.conflicts} linkSiteId={linkSiteId} siteId={siteId} onFor={onFor} onInspect={onInspect} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <TrustNote compact />
    </div>
  );
}

// i18n: The Plugins screen's button that opens a menu to install a plugin or create one with AI, and the menu's screen-reader label. Keep it short.
const ADD_PLUGIN = message({ id: "mrmw5dvq", defaultMessage: "Add plugin" });

interface ScreenContentProps {
  siteId?: string;
  linkSiteId: string | null;
  onFor?: string;
  title: string;
  description: string;
}

function PluginsContent({ siteId, linkSiteId, onFor, title, description }: ScreenContentProps) {
  const intl = useIntl();
  const list = usePluginList(siteId);
  const [tab, setTab] = useState<"installed" | "directory">("installed");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [aiDialog, setAiDialog] = useState<{ open: boolean; idea?: string }>({ open: false });
  const [addDialog, setAddDialog] = useState<{ open: boolean; pkg?: string }>({ open: false });

  const plugins = list.data?.plugins ?? [];
  const conflicts = list.data?.conflicts ?? [];
  const names = useMemo(() => new Map(plugins.map((plugin) => [plugin.name, plugin.displayName])), [plugins]);
  const nameOf = (name: string) => names.get(name) ?? name;
  // Keep drawer synced with live plugin mutations (toggle / settings save).
  const selectedPlugin = useMemo(() => (selectedName ? plugins.find((p) => p.name === selectedName) ?? null : null), [plugins, selectedName]);

  const openAi = (idea?: string) => setAiDialog({ open: true, idea });
  const openAdd = (pkg?: string) => setAddDialog({ open: true, pkg });

  return (
    <div className="app-screen">
      <div className="app-screen__inner plg-screen">
        <PageHeader
          title={title}
          description={description}
          actions={
            <div className="plg-header-actions">
              <Menu
                label={intl.formatMessage(ADD_PLUGIN)}
                placement="bottom-end"
                items={[
                  { id: "install", label: /* i18n: Item in the Plugins screen's Add plugin menu: opens the Install a plugin dialog. Glossary: Install. */ intl.formatMessage({ id: "cqnjcac3", defaultMessage: "Install a plugin…" }), icon: "terminal", onSelect: () => openAdd() },
                  { id: "create", label: /* i18n: Item in the Plugins screen's Add plugin menu: opens the Create a plugin with AI dialog. */ intl.formatMessage({ id: "xu1gm6xe", defaultMessage: "Create with AI…" }), icon: "chat", onSelect: () => openAi() },
                ]}
                trigger={(props) => (
                  <Button {...props} variant="secondary">
                    {intl.formatMessage(ADD_PLUGIN)}
                  </Button>
                )}
              />
            </div>
          }
        />

        <Tabs
          // i18n: Screen-reader label of the Plugins screen's tabs (Installed, Directory).
          label={intl.formatMessage({ id: "burdmqtw", defaultMessage: "Plugins views" })}
          idBase="plugins"
          value={tab}
          onChange={(next) => setTab(next as "installed" | "directory")}
          items={[
            { id: "installed", label: /* i18n: Tab on the Plugins screen: the plugins this app has. Glossary: Installed. Keep it short. */ intl.formatMessage({ id: "orx8ozev", defaultMessage: "Installed" }), count: list.data ? plugins.length : undefined, quietCount: true },
            { id: "directory", label: /* i18n: Tab on the Plugins screen: plugins to install or build with AI. Keep it short. */ intl.formatMessage({ id: "hw1k3jwo", defaultMessage: "Directory" }), count: DIRECTORY_PLUGINS.length, quietCount: true },
          ]}
        />

        <TabPanel idBase="plugins" id="installed" value={tab}>
          {list.loading ? (
            <ListSkeleton />
          ) : list.status === "error" && !list.data ? (
            <ErrorState
              // i18n: Title on the Plugins screen when the list of plugins couldn't be loaded.
              title={intl.formatMessage({ id: "n9ykov37", defaultMessage: "Couldn’t load the plugins" })}
              error={list.error}
              onRetry={() => void list.refetch()}
            />
          ) : list.data ? (
            <InstalledView
              list={list.data}
              siteId={siteId}
              linkSiteId={linkSiteId}
              onFor={onFor}
              onInspect={(plugin) => setSelectedName(plugin.name)}
              onBrowseDirectory={() => setTab("directory")}
              onCreateWithAi={() => openAi()}
            />
          ) : null}
        </TabPanel>

        <TabPanel idBase="plugins" id="directory" value={tab}>
          <PluginDirectory
            installed={plugins}
            onConfigureInstalled={(plugin) => setSelectedName(plugin.name)}
            onInstallPackage={(pkg) => openAdd(pkg)}
            onCreateWithAi={(idea) => openAi(idea)}
          />
        </TabPanel>
      </div>

      <PluginDrawer plugin={selectedPlugin} conflicts={conflicts} nameOf={nameOf} linkSiteId={linkSiteId} siteId={siteId} onClose={() => setSelectedName(null)} />
      <CreatePluginDialog open={aiDialog.open} initialIdea={aiDialog.idea} targetSiteId={linkSiteId} onClose={() => setAiDialog({ open: false })} />
      <AddPluginDialog open={addDialog.open} initialName={addDialog.pkg} onClose={() => setAddDialog({ open: false })} />
    </div>
  );
}

/**
 * /plugins — the one Plugins page. Read for a site, so its own plugins are
 * here and the cards on for it say so: the one a link names (`?site=`, from
 * inside a site), else the one opened last.
 */
export function PluginsScreen() {
  const intl = useIntl();
  const title = intl.formatMessage(
    // i18n: Title of the Plugins screen, and its crumb in the top bar. Glossary term.
    { id: "s28kgba9", defaultMessage: "Plugins" },
  );
  useTopBar({ crumbs: [{ label: title }] });
  const hosted = useHostedInstall();
  const sites = useSites((s) => s.sites)?.filter((site) => !site.missing);
  const [params] = useSearchParams();
  const site = sites?.find((candidate) => candidate.id === params.get("site")) ?? sites?.[0] ?? null;

  return (
    <PluginsContent
      siteId={site?.id}
      linkSiteId={site?.id ?? null}
      onFor={site?.name}
      title={title}
      description={intl.formatMessage(
        // i18n: Under the Plugins screen's title. editor: in a hosted editor (the app runs on a server, for one site); other: the app runs on this computer.
        { id: "t8o9ab5w", defaultMessage: "{place, select, editor {Plugins add image and video models, form destinations, scripts, importers, and assistant tools to this editor.} other {Plugins add image and video models, form destinations, scripts, importers, and assistant tools to every site you open here.}}" },
        { place: hosted ? "editor" : "computer" },
      )}
    />
  );
}
