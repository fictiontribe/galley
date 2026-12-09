import { useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { Link, useParams } from "react-router-dom";
import { GROUP_ORDER } from "@galley/core/seo/catalog";
import type { CrawlerReport, Finding, FindingGroup, SiteAudit, TuneEntryResult, WriteKind } from "@galley/core/seo/types";
import "./seo.css";
import { useTopBar } from "@/app/chrome";
import { setQueryData } from "@/lib/query";
import { usePreview, usePreviewStatus } from "@/lib/stores/preview";
import { useSite } from "@/lib/stores/site";
import { useQuery } from "@/lib/query";
import { api, errorShape } from "@/lib/api";
import { message } from "@/lib/intl";
import { useManagedAi } from "@/lib/credits";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, EmptyState, ErrorState, Icon, PageHeader, Skeleton, TabPanel, Tabs } from "@/ui";
import { AgentPanel, CrawlerPanel } from "./AiPanel";
import { BatchDialog } from "./BatchDialog";
import { FindingRow } from "./FindingRow";
import {
  AiCitationsCard,
  BacklinksRecoveryPanel,
  CompetitorGapsPanel,
  IntelligenceControlsBar,
  OverviewIntelligencePanel,
  RankingsExplorerPanel,
  SearchDataLine,
  TuneResultDialog,
} from "./IntelligencePanels";
import { AI_OFF_LINE, batchesFor, checkedWords, CLOUD_PRODUCT, sampleWords, SEVERITY, SEVERITY_COUNT, tallyWords, WRITE_LABEL } from "./logic";
import { useFixes, useSearchIntelligence, useSiteAudit, visibilityKeys } from "./useVisibility";
import { isVisibilitySettings } from "@/features/forms/logic/locate";

/**
 * The settings behind this screen live in one data file of the site kit. It
 * is kept out of the content list (this screen is the way in), so people who
 * want every setting in it get one quiet link to it here, in the editor.
 */
function SettingsFileLink({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const file = useSite((s) => s.detail?.model.collections.find(isVisibilitySettings));
  if (!file) return null;
  return (
    <p className="g-hint seo-settings-file">
      <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(file.path)}`}>
        {/* i18n: Link at the foot of Search & AI that opens the site's Search & AI settings file in the editor. Search & AI is a screen (glossary term). */ intl.formatMessage({ id: "yr9cg5ro", defaultMessage: "Edit every Search & AI setting" })}
      </Link>
    </p>
  );
}

/** Each group's name on Search & AI, by its code. */
const GROUP_LABEL = {
  // i18n: Search & AI, Site checks: the name of the group of checks about page titles and the descriptions search results show.
  titles: message({ id: "b4obncfc", defaultMessage: "Titles & descriptions" }),
  // i18n: Search & AI, Site checks: the name of the group of checks about the pages' headings and text.
  content: message({ id: "n1m10csq", defaultMessage: "Headings & content" }),
  // i18n: Search & AI, Site checks: the name of the group of checks about images.
  images: message({ id: "n3zv3mfr", defaultMessage: "Images" }),
  // i18n: Search & AI, Site checks: the name of the group of checks about links.
  links: message({ id: "wxl4thvt", defaultMessage: "Links" }),
  // i18n: Search & AI, Site checks: the name of the group of checks about indexing: whether search engines may list each page, and under which preferred address.
  indexing: message({ id: "i7rmzan9", defaultMessage: "Indexing" }),
  // i18n: Search & AI, Site checks: the name of the group of checks about structured data (schema.org details in the page).
  structured: message({ id: "nmdm9t01", defaultMessage: "Structured data" }),
  // i18n: Search & AI, Site checks: the name of the group of checks about AI crawlers and how plainly the site says who it is to AI assistants.
  ai: message({ id: "xmdmb4z3", defaultMessage: "AI visibility" }),
} satisfies Record<FindingGroup, unknown>;

/** Under each group's name on Search & AI: what its checks are about. */
const GROUP_BLURB = {
  // i18n: Search & AI, under the name of the group of checks about titles and descriptions.
  titles: message({ id: "sv6b84zd", defaultMessage: "The title and description people see in search results and AI answers." }),
  // i18n: Search & AI, under the name of the group of checks about the pages' content.
  content: message({ id: "of6fa1t3", defaultMessage: "Headings, length and the words on each page." }),
  // i18n: Search & AI, under the name of the group of checks about images. Share pictures are the images shown when a page is shared on social media.
  images: message({ id: "tvj9in2c", defaultMessage: "Alt text, file sizes and share pictures." }),
  // i18n: Search & AI, under the name of the group of checks about links.
  links: message({ id: "zkbg64xy", defaultMessage: "Links that lead nowhere, and pages nothing links to." }),
  // i18n: Search & AI, under the name of the group of checks about indexing: whether search engines may list each page, and under which preferred address.
  indexing: message({ id: "womo83nh", defaultMessage: "Whether search engines may show each page, and which address they use." }),
  // i18n: Search & AI, under the name of the group of checks about structured data (schema.org details in the page).
  structured: message({ id: "gqjejze6", defaultMessage: "Details search engines read to show richer results." }),
  // i18n: Search & AI, under the name of the group of checks about AI crawlers and AI assistants.
  ai: message({ id: "gm37950x", defaultMessage: "What AI crawlers may read, and how plainly the site says who it is." }),
} satisfies Record<FindingGroup, unknown>;

function siteAddress(production: string | undefined): string {
  // i18n-ignore: the stand-in host shown in sample addresses when the site has no address of its own.
  const placeholderHost = "your-site";
  try {
    return production ? new URL(production).host.replace(/^www\./, "") : placeholderHost;
  } catch {
    return placeholderHost;
  }
}

interface GroupProps {
  siteId: string;
  group: FindingGroup;
  findings: Finding[];
  open: boolean;
  onToggle: () => void;
  connected: boolean;
  address: string;
  fixing: ReadonlySet<string>;
  onFix: (findings: Finding[]) => void;
  onWrite: (kind: WriteKind, paths?: string[]) => void;
}

function Group({ siteId, group, findings, open, onToggle, connected, address, fixing, onFix, onWrite }: GroupProps) {
  const intl = useIntl();
  const { managed, manageUrl } = useManagedAi();
  const counts = { must: 0, should: 0, idea: 0 };

  for (const item of findings) counts[item.severity] += 1;
  const { writes, fixes } = batchesFor(findings);
  const id = `seo-group-${group}`;

  return (
    <section className="app-card seo-group" data-open={open || undefined}>
      <h2 className="seo-group__heading">
        <button type="button" className="seo-group__toggle" aria-expanded={open} aria-controls={id} onClick={onToggle} disabled={findings.length === 0}>
          <Icon name={open ? "chevron-down" : "chevron-right"} className="seo-group__chevron" />
          <span className="seo-group__text">
            <span className="seo-group__label">{intl.formatMessage(GROUP_LABEL[group])}</span>
            <span className="seo-group__blurb">{intl.formatMessage(GROUP_BLURB[group])}</span>
          </span>
          <span className="seo-group__counts">
            {findings.length === 0 ? (
              <Badge tone="success">{/* i18n: Badge beside a group of Search & AI checks that found nothing. Keep it short. */ intl.formatMessage({ id: "vii4nprh", defaultMessage: "In good shape" })}</Badge>
            ) : (
              (["must", "should", "idea"] as const)
                .filter((severity) => counts[severity] > 0)
                .map((severity) => (
                  <Badge key={severity} tone={SEVERITY[severity].tone}>
                    {intl.formatMessage(SEVERITY_COUNT[severity], { count: counts[severity] })}
                  </Badge>
                ))
            )}
          </span>
        </button>
      </h2>
      {open && findings.length ? (
        <div id={id} className="seo-group__body">
          {writes.length || fixes.length > 1 ? (
            <div
              className="seo-group__batch"
              role="group"
              aria-label={intl.formatMessage(
                // i18n: Screen reader label of the buttons that act on several findings at once in a group of Search & AI checks. {group} is the group's name, such as “Titles and descriptions”.
                { id: "cmdazqsq", defaultMessage: "Do several at once in {group}" },
                { group: intl.formatMessage(GROUP_LABEL[group]) },
              )}
            >
              {fixes.length > 1 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  icon="check"
                  busy={fixes.some((f) => fixing.has(f.id))}
                  busyLabel={/* i18n: The Fix all button of a group of Search & AI checks while the fixes are made. */ intl.formatMessage({ id: "hsd0tvy7", defaultMessage: "Fixing…" })}
                  onClick={() => onFix(fixes)}
                >
                  {intl.formatMessage(
                    // i18n: Button in a group of Search & AI checks: makes every fix the group offers. {count} is how many fixes. Keep it short.
                    { id: "v1sgs1oy", defaultMessage: "{count, plural, other {Fix all #}}" },
                    { count: fixes.length },
                  )}
                </Button>
              ) : null}
              {writes.map((write) => (
                <Button
                  key={write.kind}
                  size="sm"
                  variant="secondary"
                  icon="chat"
                  disabled={!connected}
                  title={
                    connected
                      ? intl.formatMessage(
                          // i18n: Tooltip on a Search & AI button that has the assistant write for several pages. {count} is how many requests it sends.
                          { id: "o9d6qz4z", defaultMessage: "{count, plural, one {# request to the assistant, one per page} other {# requests to the assistant, one per page}}" },
                          { count: write.count },
                        )
                      : managed
                        ? /* i18n: Tooltip on a Search & AI button that has the assistant write, when Galley Cloud has AI switched off for this site. */ intl.formatMessage({ id: "e8ssjctd", defaultMessage: "AI is switched off for this site." })
                        : /* i18n: Tooltip on a Search & AI button that has the assistant write, when no assistant is connected. App settings is a screen. */ intl.formatMessage({ id: "f2roi87v", defaultMessage: "Connect the assistant in App settings first." })
                  }
                  onClick={() => onWrite(write.kind)}
                >
                  {WRITE_LABEL[write.kind].many(write.count)}
                </Button>
              ))}
              {writes.length && !connected ? (
                <p className="seo-group__batch-note">
                  {managed
                    ? intl.formatMessage(AI_OFF_LINE, {
                        cloud: manageUrl ? (
                          <a key="cloud" className="g-link" href={manageUrl} target="_blank" rel="noopener noreferrer">
                            {CLOUD_PRODUCT}
                          </a>
                        ) : (
                          CLOUD_PRODUCT
                        ),
                      })
                    : /* i18n: Under the buttons that have the assistant write for several pages (Search & AI), when no assistant is connected. App settings is a screen. */ intl.formatMessage({
                        id: "p3ag01j2",
                        defaultMessage: "Connect the assistant in App settings to have it write these. It uses one request per page, and only what each page already says.",
                      })}
                </p>
              ) : null}
            </div>
          ) : null}
          <ul className="seo-findings">
            {findings.map((finding) => (
              <FindingRow
                key={finding.id}
                finding={finding}
                siteId={siteId}
                connected={connected}
                fixing={fixing.has(finding.id)}
                onFix={(item) => onFix([item])}
                onWrite={(item) => onWrite(item.write!, item.path ? [item.path] : undefined)}
                address={`${address}${finding.url && finding.url !== "/" ? ` › ${finding.url.split("/").filter(Boolean).join(" › ")}` : ""}`}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function RenderNote({ siteId, audit }: { siteId: string; audit: SiteAudit }) {
  const intl = useIntl();
  const preview = usePreviewStatus(siteId);
  const run = usePreview((s) => s.run);

  if (audit.rendering.source !== "none") {
    return (
      <p className="seo-note">
        <Icon name="eye" /> {audit.rendering.detail} {sampleWords(audit.rendering)}
        {audit.rendering.stale ? ` ${/* i18n: Search & AI, the last sentence of the note on how the site was checked, when the build checked is older than the latest changes. */ intl.formatMessage({ id: "bqjkay21", defaultMessage: "Start the preview to check your latest changes." })}` : ""}
      </p>
    );
  }
  return (
    <p className="seo-note seo-note--action">
      <Icon name="eye" />
      <span>
        {/* i18n: Search & AI, a note when no preview runs: only the site's content files were checked, not the pages as the server sends them. */ intl.formatMessage({
          id: "x4fgpef8",
          defaultMessage: "Only the content files were checked. Start the preview to also check the pages as visitors and crawlers get them: headings, preferred addresses, structured data and the sitemap.",
        })}
      </span>
      <Button
        size="sm"
        variant="secondary"
        icon="play"
        busy={preview?.state === "starting" || preview?.state === "installing"}
        busyLabel={/* i18n: The Start the preview button while the preview starts (Search & AI). */ intl.formatMessage({ id: "yd99bvho", defaultMessage: "Starting…" })}
        onClick={() => void run(siteId, "start")}
      >
        {/* i18n: Button on Search & AI that starts the site's preview, so the pages can be checked as they are sent. */ intl.formatMessage({ id: "muingxdt", defaultMessage: "Start the preview" })}
      </Button>
    </p>
  );
}

function Body({ siteId, audit, refetch }: { siteId: string; audit: SiteAudit; refetch: () => Promise<unknown> }) {
  const intl = useIntl();
  const production = useSite((s) => s.detail?.model.urls.production);
  const { disabled: aiDisabled } = useManagedAi();
  // Asked every render, AI off or not: a hook called only sometimes breaks the screen when AI is switched off or on.
  const settings = useQuery(["settings"], () => api("GET /api/settings"));
  const intel = useSearchIntelligence(siteId);
  const connected = !aiDisabled && (settings.data?.secrets.some((secret) => secret.name === "anthropic" && secret.configured) ?? false);
  const [open, setOpen] = useState<ReadonlySet<FindingGroup>>(() => new Set(GROUP_ORDER.filter((group) => audit.byGroup[group].must + audit.byGroup[group].should > 0).slice(0, 1)));
  const [batch, setBatch] = useState<{ kind: WriteKind; paths?: string[] } | null>(null);
  const [chosenTab, setChosenTab] = useState<string | null>(null);
  const [refreshingIntel, setRefreshingIntel] = useState(false);
  const [tuningKey, setTuningKey] = useState<string | null>(null);
  const [tuneResult, setTuneResult] = useState<TuneEntryResult | null>(null);
  const [draftingKey, setDraftingKey] = useState<string | null>(null);
  const { fix, busy } = useFixes(siteId, refetch);
  const address = siteAddress(production);
  const byGroup = useMemo(() => new Map(GROUP_ORDER.map((group) => [group, audit.findings.filter((f) => f.group === group)])), [audit.findings]);

  const intelState = intel.data;
  const intelReady = Boolean(intelState && (intelState.status.configured || (intelState.status.managed && !intelState.status.disabled)));
  const activeTab = chosenTab ?? "overview";

  const toggle = (group: FindingGroup) => {
    const next = new Set(open);

    if (next.has(group)) next.delete(group);
    else next.add(group);
    setOpen(next);
  };

  const refreshIntel = async (body: { domain?: string; locationCode?: number; competitors?: string[] }) => {
    setRefreshingIntel(true);
    try {
      const next = await api("POST /api/sites/:siteId/visibility/intelligence/refresh", {
        params: { siteId },
        body,
      });

      setQueryData(visibilityKeys.intelligence(siteId), next);
      notify({
        tone: "success",
        // i18n: Toast title after search data (rankings, keywords, backlinks) was fetched again for Search & AI. Search data is a glossary term.
        title: intl.formatMessage({ id: "fp0u0l00", defaultMessage: "Search data updated" }),
        body: next.snapshot
          ? intl.formatMessage(
              /* i18n: Toast after search data was fetched for Search & AI. {keywords} is how many search queries the
                 site ranks for; {wins} is how many of them are quick wins (ranked 4 to 20, close to the top);
                 {domain} is the site's domain, such as example.com. */
              { id: "zush15yv", defaultMessage: "{keywords, plural, other {# ranking keywords}} and {wins, plural, other {# quick wins}} loaded for {domain}." },
              { keywords: next.snapshot.tallies.rankingKeywords, wins: next.snapshot.tallies.strikingDistanceCount, domain: next.snapshot.domain },
            )
          : /* i18n: Toast after search data was fetched for Search & AI but nothing new came back. A snapshot is the search data as fetched at one time. */ intl.formatMessage({ id: "pavmlwt0", defaultMessage: "Snapshot updated." }),
      });
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: Toast title when search data couldn't be fetched for Search & AI. The toast's text is the error, from the server.
        title: intl.formatMessage({ id: "tumr4z2z", defaultMessage: "Couldn’t fetch search data" }),
        body: errorShape(caught).message,
      });
    } finally {
      setRefreshingIntel(false);
    }
  };

  const handleTune = async (path: string, keyword: string) => {
    const key = `${path}:${keyword}`;

    setTuningKey(key);
    try {
      const result = await api("POST /api/sites/:siteId/visibility/intelligence/tune", {
        params: { siteId },
        body: { path, keyword, ...(intelState?.config.locationCode ? { locationCode: intelState.config.locationCode } : {}) },
      });

      setTuneResult(result);
      if (result.applied > 0) void refetch();
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: Toast title when the assistant couldn't tune a page for a search query (Search & AI). The toast's text is the error, from the server.
        title: intl.formatMessage({ id: "mfphouar", defaultMessage: "Couldn’t tune page" }),
        body: errorShape(caught).message,
      });
    } finally {
      setTuningKey(null);
    }
  };

  const handleDraftGap = async (keyword: string, collection?: string | null) => {
    setDraftingKey(keyword);
    try {
      const result = await api("POST /api/sites/:siteId/visibility/intelligence/draft-gap", {
        params: { siteId },
        body: {
          keyword,
          ...(collection ? { collection } : {}),
          ...(intelState?.config.locationCode ? { locationCode: intelState.config.locationCode } : {}),
        },
      });

      notify({
        tone: "success",
        // i18n: Toast title after the assistant drafted a new page for a search query (Search & AI). Proof is the screen of changes waiting to be published. Glossary term.
        title: intl.formatMessage({ id: "o160agol", defaultMessage: "Draft page staged in Proof" }),
        body: intl.formatMessage(
          // i18n: Toast after the assistant drafted a new page for a search query (Search & AI). {path} is the new page's file; {keyword} is the search query. Proof is a screen (glossary term).
          { id: "bbsh4yye", defaultMessage: "{path} was drafted for “{keyword}”. Review and publish from Proof." },
          { path: result.path, keyword: result.keyword },
        ),
      });
      void refetch();
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: Toast title when the assistant couldn't draft a new page for a search query (Search & AI). The toast's text is the error, from the server.
        title: intl.formatMessage({ id: "p14elfi1", defaultMessage: "Couldn’t draft page" }),
        body: errorShape(caught).message,
      });
    } finally {
      setDraftingKey(null);
    }
  };

  // i18n: Heading (and screen reader label) of the side column of Search & AI about AI crawlers and agents.
  const aiHeading = intl.formatMessage({ id: "yedyy48p", defaultMessage: "How AI systems see this site" });
  const checks = (
    <>
      <p className="seo-overview">
        <b>{tallyWords(audit.counts)}</b> {checkedWords(audit.pages.checked, audit.rendering)}
      </p>
      <RenderNote siteId={siteId} audit={audit} />
      <div className="seo-layout">
        <div className="seo-layout__main">
          {GROUP_ORDER.map((group) => (
            <Group
              key={group}
              siteId={siteId}
              group={group}
              findings={byGroup.get(group) ?? []}
              open={open.has(group)}
              onToggle={() => toggle(group)}
              connected={connected}
              address={address}
              fixing={busy}
              onFix={(items) => void fix(items)}
              onWrite={(kind, paths) => setBatch({ kind, ...(paths ? { paths } : {}) })}
            />
          ))}
          <p className="seo-fineprint">
            {/* i18n: Fine print under the Search & AI checks, explaining the label after each finding (Measured, Documented by…, A judgment). */ intl.formatMessage({
              id: "j3zuy5k7",
              defaultMessage: "Each item says whether it is measured on the site, documented by the search engine or AI provider (with a link to their page), or a judgment.",
            })}
          </p>
        </div>
        <aside className="seo-layout__side" aria-label={aiHeading}>
          <h2 className="app-section__title">{aiHeading}</h2>
          <CrawlerPanel siteId={siteId} report={audit.crawlers} onSaved={(next: CrawlerReport) => setQueryData(visibilityKeys.site(siteId), { ...audit, crawlers: next })} />
          <AgentPanel siteId={siteId} report={audit.agentReadable} />
        </aside>
      </div>
    </>
  );
  const batchDialog = (
    <BatchDialog siteId={siteId} open={batch !== null} kind={batch?.kind ?? null} {...(batch?.paths ? { paths: batch.paths } : {})} onClose={() => setBatch(null)} onFinished={() => void refetch()} />
  );

  // Without search data, the checks are the whole screen: no tabs that would each say "connect it first".
  if (!intelReady || !intelState) {
    return (
      <>
        {intelState ? <SearchDataLine off={Boolean(intelState.status.managed && intelState.status.disabled)} /> : null}
        {checks}
        {batchDialog}
      </>
    );
  }

  const tabItems = [
    {
      id: "overview",
      // i18n: Tab on Search & AI with the summary of search data. Keep it short.
      label: intl.formatMessage({ id: "xvrk67lh", defaultMessage: "Overview" }),
      ...(intelState.snapshot?.tallies.strikingDistanceCount ? { count: intelState.snapshot.tallies.strikingDistanceCount } : {}),
    },
    {
      id: "rankings",
      // i18n: Tab on Search & AI with the search queries the site ranks for. Keep it short.
      label: intl.formatMessage({ id: "fvx7g4ql", defaultMessage: "Rankings" }),
      ...(intelState.snapshot?.tallies.rankingKeywords ? { count: intelState.snapshot.tallies.rankingKeywords, quietCount: true } : {}),
    },
    {
      id: "gaps",
      // i18n: Tab on Search & AI comparing the site with competitors' sites. Keep it short.
      label: intl.formatMessage({ id: "kamema4e", defaultMessage: "Competitors" }),
      ...(intelState.snapshot?.competitorGaps.length ? { count: intelState.snapshot.competitorGaps.length, quietCount: true } : {}),
    },
    {
      id: "backlinks",
      // i18n: Tab on Search & AI about links to the site from other sites. Keep it short.
      label: intl.formatMessage({ id: "dhkursjm", defaultMessage: "Backlinks" }),
      ...(intelState.snapshot?.tallies.brokenBacklinkTargets ? { count: intelState.snapshot.tallies.brokenBacklinkTargets } : {}),
    },
    {
      id: "checks",
      // i18n: Tab on Search & AI with the checks of the site's own pages. Keep it short.
      label: intl.formatMessage({ id: "u3fzxdl2", defaultMessage: "Site checks" }),
      ...(audit.counts.must + audit.counts.should > 0 ? { count: audit.counts.must + audit.counts.should, quietCount: true } : {}),
    },
  ];
  const controls = <IntelligenceControlsBar siteId={siteId} state={intelState} refreshing={refreshingIntel} onRefresh={refreshIntel} />;

  return (
    <>
      <Tabs label={/* i18n: Screen reader label of the tabs on the Search & AI screen. */ intl.formatMessage({ id: "nlczyaxe", defaultMessage: "Search and AI sections" })} idBase="seo-view" items={tabItems} value={activeTab} onChange={setChosenTab} className="seo-tabs" />

      <TabPanel idBase="seo-view" id="overview" value={activeTab} className="seo-tabpanel">
        {controls}
        <OverviewIntelligencePanel
          siteId={siteId}
          state={intelState}
          aiConnected={connected}
          tuningKey={tuningKey}
          draftingKey={draftingKey}
          onTune={(path, keyword) => void handleTune(path, keyword)}
          onDraftGap={(keyword, collection) => void handleDraftGap(keyword, collection)}
          onSwitchTab={setChosenTab}
        />
      </TabPanel>

      <TabPanel idBase="seo-view" id="rankings" value={activeTab} className="seo-tabpanel">
        {controls}
        <RankingsExplorerPanel
          siteId={siteId}
          state={intelState}
          aiConnected={connected}
          tuningKey={tuningKey}
          draftingKey={draftingKey}
          onTune={(path, keyword) => void handleTune(path, keyword)}
          onDraftGap={(keyword, collection) => void handleDraftGap(keyword, collection)}
        />
      </TabPanel>

      <TabPanel idBase="seo-view" id="gaps" value={activeTab} className="seo-tabpanel">
        {controls}
        <CompetitorGapsPanel
          state={intelState}
          refreshing={refreshingIntel}
          aiConnected={connected}
          draftingKey={draftingKey}
          onUpdateCompetitors={(competitors) =>
            refreshIntel({
              domain: intelState.config.domain || undefined,
              locationCode: intelState.config.locationCode,
              competitors,
            })
          }
          onDraftGap={(keyword, collection) => void handleDraftGap(keyword, collection)}
        />
      </TabPanel>

      <TabPanel idBase="seo-view" id="backlinks" value={activeTab} className="seo-tabpanel">
        {controls}
        <BacklinksRecoveryPanel siteId={siteId} state={intelState} />
      </TabPanel>

      <TabPanel idBase="seo-view" id="checks" value={activeTab} className="seo-tabpanel">
        <AiCitationsCard siteId={siteId} state={intelState} />
        {checks}
      </TabPanel>

      {batchDialog}
      <TuneResultDialog siteId={siteId} result={tuneResult} onClose={() => setTuneResult(null)} />
    </>
  );
}

/** /sites/:siteId/visibility — how search engines and AI assistants find, read and quote the site. */
export function VisibilityScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const audit = useSiteAudit(siteId);
  // i18n: Breadcrumb, window title and heading of the Search & AI screen: how the site shows up in search engines and AI answers. Glossary term.
  const screenName = intl.formatMessage({ id: "c6uzp8t4", defaultMessage: "Search & AI" });

  useTopBar({ crumbs: [{ label: screenName }] });
  let body;
  if (audit.loading) {
    body = (
      <div aria-busy="true" className="seo-loading">
        <Skeleton height={64} />
        {GROUP_ORDER.map((group) => (
          <Skeleton key={group} height={56} />
        ))}
      </div>
    );
  } else if (!audit.data) {
    body = <ErrorState title={/* i18n: Error on Search & AI when the site's checks couldn't run. */ intl.formatMessage({ id: "mvpthln0", defaultMessage: "Couldn’t check the site" })} error={audit.error} onRetry={() => void audit.refetch()} />;
  } else if (audit.data.pages.checked === 0) {
    body = (
      <EmptyState
        title={/* i18n: Search & AI's empty state title, when the site has no pages yet. */ intl.formatMessage({ id: "fsoqycwk", defaultMessage: "Nothing to check yet." })}
        body={/* i18n: Search & AI's empty state, when the site has no pages yet. */ intl.formatMessage({ id: "wu6tk8m3", defaultMessage: "Once the site has pages, this shows how search engines and AI assistants see them." })}
      />
    );
  } else {
    body = <Body siteId={siteId} audit={audit.data} refetch={audit.refetch} />;
  }
  return (
    <div className="app-screen seo-screen">
      <div className="app-screen__inner">
        <PageHeader
          title={screenName}
          description={
            /* i18n: Under the Search & AI screen's heading. Proof is the screen of changes waiting to be published. Glossary term. */ intl.formatMessage({
              id: "p0hdhbvx",
              defaultMessage: "How search engines and AI assistants find, read and quote this site — what needs fixing, and ideas worth a look. Fixes wait in Proof like any other change.",
            })
          }
          actions={
            <Button
              variant="secondary"
              icon="refresh"
              busy={audit.fetching && !audit.loading}
              busyLabel={/* i18n: The Check again button on Search & AI while the checks run. */ intl.formatMessage({ id: "d3hhbog9", defaultMessage: "Checking…" })}
              onClick={() => void audit.refetch()}
            >
              {/* i18n: Button on Search & AI that runs the site's checks again. */ intl.formatMessage({ id: "mnr7in0x", defaultMessage: "Check again" })}
            </Button>
          }
        />
        {body}
        <SettingsFileLink siteId={siteId} />
      </div>
    </div>
  );
}
