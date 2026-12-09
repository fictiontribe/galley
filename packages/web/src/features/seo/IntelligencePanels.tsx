import { useMemo, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type {
  BrokenBacklinkTarget,
  KeywordExploreResult,
  RankedKeywordItem,
  SearchIntelligenceState,
  SearchIntent,
  TuneEntryResult,
} from "@galley/core/seo/types";
import { api, errorShape } from "@/lib/api";
import { message } from "@/lib/intl";
import { useMay } from "@/lib/may";
import { setQueryData } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, Dialog, EmptyState, Icon, Input, Select, buttonClass } from "@/ui";
import { CHATGPT, GOOGLE, PAGE_RANK } from "./logic";
import { visibilityKeys } from "./useVisibility";
import { absoluteTime, commaList, money, numberText } from "@/lib/format";

/** The regions search data can be fetched for, by the search data provider's location code. */
const LOCATIONS = [
  { value: "2840", label: /* i18n: A country in the menu of regions to fetch search data for (Search & AI). */ message({ id: "abs9ukql", defaultMessage: "United States" }) },
  { value: "2826", label: /* i18n: A country in the menu of regions to fetch search data for (Search & AI). */ message({ id: "j3i2muxe", defaultMessage: "United Kingdom" }) },
  { value: "2124", label: /* i18n: A country in the menu of regions to fetch search data for (Search & AI). */ message({ id: "slvyk107", defaultMessage: "Canada" }) },
  { value: "2036", label: /* i18n: A country in the menu of regions to fetch search data for (Search & AI). */ message({ id: "c7pik3r7", defaultMessage: "Australia" }) },
  { value: "2276", label: /* i18n: A country in the menu of regions to fetch search data for (Search & AI). */ message({ id: "xsfqgmhk", defaultMessage: "Germany" }) },
  { value: "2250", label: /* i18n: A country in the menu of regions to fetch search data for (Search & AI). */ message({ id: "zhfydhia", defaultMessage: "France" }) },
] as const;

/** The search intent behind a query, as a badge: what the person searching wants. */
const INTENT_LABEL = {
  // i18n: Badge on a search query (Search & AI): the person searching wants to buy or act. An SEO term; lower case in English. Keep it short.
  transactional: message({ id: "ee6o8az6", defaultMessage: "transactional" }),
  // i18n: Badge on a search query (Search & AI): the person searching is comparing before buying. An SEO term; lower case in English. Keep it short.
  commercial: message({ id: "zef6f3s0", defaultMessage: "commercial" }),
  // i18n: Badge on a search query (Search & AI): the person searching wants to learn something. An SEO term; lower case in English. Keep it short.
  informational: message({ id: "tp7hkrk5", defaultMessage: "informational" }),
  // i18n: Badge on a search query (Search & AI): the person searching wants a particular site. An SEO term; lower case in English. Keep it short.
  navigational: message({ id: "if8fept6", defaultMessage: "navigational" }),
} satisfies Record<SearchIntent, unknown>;

/** The tables' column headings. */
const COLUMN = {
  // i18n: Column heading in a Search & AI table: the search query typed into a search engine. Keep it short.
  query: message({ id: "sn4jh8q6", defaultMessage: "Query" }),
  // i18n: Column heading in a Search & AI table: a search query (an SEO keyword). Keep it short.
  keyword: message({ id: "cjqadi06", defaultMessage: "Keyword" }),
  // i18n: Column heading in a Search & AI table, short for “position”: where the page ranks in search results (#1 is first). Keep it very short.
  position: message({ id: "taq1j070", defaultMessage: "Pos" }),
  // i18n: Column heading in a Search & AI table, short for “search volume per month”: how often the query is searched each month. Keep it very short.
  volume: message({ id: "bqhlh310", defaultMessage: "Vol / mo" }),
  // i18n: Column heading in a Search & AI table: the site's page. Keep it short.
  page: message({ id: "ieanr1rx", defaultMessage: "Page" }),
  // i18n: Column heading in a Search & AI table over each row's button. Keep it short.
  action: message({ id: "r3hhso7k", defaultMessage: "Action" }),
  // i18n: Column heading in a Search & AI table: a subject a competitor ranks for. Keep it short.
  topic: message({ id: "fq9b8109", defaultMessage: "Topic" }),
  // i18n: Column heading in a Search & AI table, short for “keyword difficulty” (an SEO score of how hard it is to rank, 0–100). Keep it very short.
  difficulty: message({ id: "eob8joen", defaultMessage: "KD" }),
  // i18n: Column heading in a Search & AI table: the competitor's site that ranks for the query. Keep it short.
  rival: message({ id: "uwqmhl49", defaultMessage: "Rival" }),
  // i18n: Column heading in a Search & AI table, short for “cost per click” (what advertisers pay for the query). Keep it very short.
  cpc: message({ id: "tu8ullhi", defaultMessage: "CPC" }),
  // i18n: Column heading in a Search & AI table: the search intent (what the person searching wants). Keep it short.
  intent: message({ id: "pmgln4n7", defaultMessage: "Intent" }),
  // i18n: Column heading in a Search & AI table: which of the site's pages already covers the query. Keep it short.
  coverage: message({ id: "gt6z0ahh", defaultMessage: "Site coverage" }),
  // i18n: Column heading in a Search & AI table: where on the site a new page for the query would fit (a collection and section types). Keep it short.
  fit: message({ id: "wzeo29g4", defaultMessage: "Suggested fit" }),
  // i18n: Column heading in a Search & AI table: an address on the site that no longer exists but other sites still link to. Keep it short.
  brokenPath: message({ id: "ybfxqfix", defaultMessage: "Broken path" }),
  // i18n: Column heading in a Search & AI table: how many links from other sites point at the address. Keep it short.
  links: message({ id: "lnmifjwp", defaultMessage: "Links" }),
  // i18n: Column heading in a Search & AI table: the address a redirect sends visitors to. Keep it short.
  destination: message({ id: "a8b8vypb", defaultMessage: "Redirect destination" }),
  // i18n: Column heading in a Search & AI table: another site's domain, such as example.com. Keep it short.
  domain: message({ id: "uon8gu27", defaultMessage: "Domain" }),
  // i18n: Column heading in a Search & AI table: a domain's authority score from the search data provider. Keep it short.
  rank: message({ id: "buz1mzqv", defaultMessage: "Rank" }),
  // i18n: Column heading in a Search & AI table: how many links from that domain point at the site. Keep it short.
  backlinks: message({ id: "cinsq8iw", defaultMessage: "Backlinks" }),
  // i18n: Column heading in a Search & AI table: the date a link from that domain was first found. Keep it short.
  firstSeen: message({ id: "vwigmw40", defaultMessage: "First seen" }),
  // i18n: Column heading in a Search & AI table: a question asked of an AI assistant. Keep it short.
  prompt: message({ id: "asm7anq1", defaultMessage: "Prompt" }),
  // i18n: Column heading in a Search & AI table: the AI product that answered, such as ChatGPT. Keep it short.
  platform: message({ id: "yin2jnuu", defaultMessage: "Platform" }),
  // i18n: Column heading in a Search & AI table: the site's page the AI answer cited. Keep it short.
  citedPage: message({ id: "lut8odo8", defaultMessage: "Cited page" }),
  // i18n: Column heading in a Search & AI table: whether the AI answer named the site's brand. Keep it short.
  brand: message({ id: "bzp3z40a", defaultMessage: "Brand" }),
};

// i18n: Label of a figure on Search & AI: how many other sites (domains) link to this one. Keep it short.
const REFERRING_DOMAINS = message({ id: "oxpsek5e", defaultMessage: "Referring domains" });
// i18n: Label of a figure and heading on Search & AI: how often AI assistants' answers cite the site. Keep it short.
const AI_CITATIONS = message({ id: "kumnpiji", defaultMessage: "AI answer citations" });

/** The buttons the tables share: improve a page for a query, or draft a new page for it, each waiting in Proof. */
const ACTION = {
  // i18n: Button in a Search & AI table: the assistant improves the page's title, description and opening for the search query, and the changes wait in Proof (the screen of changes waiting to be published; glossary term). Keep it short.
  tuneInProof: message({ id: "cwrcjnu1", defaultMessage: "Tune in Proof" }),
  // i18n: A Tune button in a Search & AI table while the assistant works on the page.
  tuning: message({ id: "gx5d56ki", defaultMessage: "Tuning…" }),
  // i18n: Button in a Search & AI table: the assistant drafts a new page for the search query, which waits in Proof (the screen of changes waiting to be published; glossary term). Keep it short.
  draft: message({ id: "a08v5y9g", defaultMessage: "Draft page → Proof" }),
  // i18n: A Draft page button in a Search & AI table while the assistant drafts the page.
  drafting: message({ id: "fok4ieg2", defaultMessage: "Drafting…" }),
};

const INTENT_TONE: Record<SearchIntent, "accent" | "success" | "warning" | "neutral"> = {
  transactional: "success",
  commercial: "accent",
  informational: "neutral",
  navigational: "warning",
};

/** A whole number in the format locale, or "—" when there is none. */
function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return numberText(Math.round(n));
}

function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return money(n);
}

function fmtDate(iso: string): string {
  return Number.isNaN(new Date(iso).getTime()) ? iso : absoluteTime(iso);
}

function posDelta(item: RankedKeywordItem): { text: string; tone: "up" | "down" } | null {
  if (item.previousPosition === null || item.previousPosition === undefined) return null;
  const diff = item.previousPosition - item.position;

  if (diff === 0) return null;
  return diff > 0 ? { text: `+${diff}`, tone: "up" } : { text: `${diff}`, tone: "down" };
}

/** Before search data is connected: one line over the site checks, saying what it adds and where it is connected. */
export function SearchDataLine({ off }: { off: boolean }) {
  const intl = useIntl();
  const mayConnect = useMay()("PUT /api/secrets/:name");

  if (off) return <p className="seo-connect-line">{/* i18n: Search & AI, over the site checks, when Galley Cloud has search data switched off for this site. Search data is a glossary term. */ intl.formatMessage({ id: "nbhsu022", defaultMessage: "Search data is switched off for this site." })}</p>;
  return (
    <p className="seo-connect-line">
      {mayConnect
        ? intl.formatMessage(
            // i18n: Search & AI, over the site checks, before search data is connected. The tag is a link to where it is connected (App settings). Search data is a glossary term.
            { id: "yqeknu45", defaultMessage: "<link>Connect search data</link> to see rankings, competitors and backlinks." },
            {
              link: (chunks) => (
                <Link className="g-link" to="/settings#search-data">
                  {chunks}
                </Link>
              ),
            },
          )
        : /* i18n: Search & AI, over the site checks, before search data is connected, for someone who may not connect it. Owner is a role. Search data is a glossary term. */ intl.formatMessage({
            id: "m0rjyket",
            defaultMessage: "Ask an owner to connect search data to see rankings, competitors and backlinks.",
          })}
    </p>
  );
}

interface ControlsProps {
  siteId: string;
  state: SearchIntelligenceState;
  refreshing: boolean;
  onRefresh: (body: { domain?: string; locationCode?: number; competitors?: string[] }) => Promise<void>;
}

/** Domain, region and the fetch button, once search data is connected or included. */
export function IntelligenceControlsBar({ state, refreshing, onRefresh }: ControlsProps) {
  const intl = useIntl();
  // i18n: Search & AI, label of the field for the domain whose search data is fetched (such as example.com).
  const trackedDomain = intl.formatMessage({ id: "tv4gy27a", defaultMessage: "Tracked domain" });
  const [domain, setDomain] = useState(state.config.domain);
  const [locationCode, setLocationCode] = useState(String(state.config.locationCode || 2840));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onRefresh({
      domain: domain.trim() || undefined,
      locationCode: Number(locationCode) || 2840,
      competitors: state.config.competitors,
    });
  };

  return (
    <form className="app-card seo-intel-bar" onSubmit={submit} aria-label={/* i18n: Screen reader label of the bar of search data settings on Search & AI (domain, region, fetch button). */ intl.formatMessage({ id: "clxihtoz", defaultMessage: "Search data settings" })}>
      <div className="seo-intel-bar__fields">
        <label className="seo-intel-bar__field">
          <span className="g-eyebrow">{trackedDomain}</span>
          <Input
            size="sm"
            value={domain}
            /* i18n-ignore: a sample domain. */ placeholder="example.com"
            onChange={(event) => setDomain(event.target.value)}
            aria-label={trackedDomain}
          />
        </label>
        <label className="seo-intel-bar__field seo-intel-bar__field--narrow">
          <span className="g-eyebrow">{/* i18n: Search & AI, label of the menu of countries to fetch search data for. Keep it short. */ intl.formatMessage({ id: "tpd1164e", defaultMessage: "Region" })}</span>
          <Select
            value={locationCode}
            options={LOCATIONS.map((location) => ({ value: location.value, label: intl.formatMessage(location.label) }))}
            onChange={(next) => setLocationCode(next)}
            aria-label={/* i18n: Screen reader label of the menu of countries to fetch search data for (Search & AI). */ intl.formatMessage({ id: "qhieza6h", defaultMessage: "Search region" })}
          />
        </label>
      </div>
      <div className="seo-intel-bar__end">
        {state.status.managed ? <Badge tone="success">{/* i18n: Badge on Search & AI when Galley Cloud's plan includes search data. Keep it short. */ intl.formatMessage({ id: "tovyif7r", defaultMessage: "Included in plan" })}</Badge> : null}
        {state.snapshot ? (
          <span className="seo-intel-bar__time">
            {intl.formatMessage(
              // i18n: Search & AI, when search data was last fetched. {when} is a short date and time, already in this language, such as “Nov 30, 10:15 AM”.
              { id: "qicgrjqf", defaultMessage: "Updated {when}" },
              { when: fmtDate(state.snapshot.fetchedAt) },
            )}
          </span>
        ) : null}
        <Button type="submit" size="sm" variant="secondary" icon="refresh" busy={refreshing} busyLabel={/* i18n: The fetch button on Search & AI while search data is fetched. */ intl.formatMessage({ id: "rfiu4cev", defaultMessage: "Refreshing…" })}>
          {state.snapshot
            ? /* i18n: Button on Search & AI that fetches search data again. Search data is a glossary term. */ intl.formatMessage({ id: "w1z0csl4", defaultMessage: "Refresh search data" })
            : /* i18n: Button on Search & AI that fetches search data for the first time. Search data is a glossary term. */ intl.formatMessage({ id: "dfewv0os", defaultMessage: "Fetch search data" })}
        </Button>
      </div>
    </form>
  );
}

/** Modal displaying live Top-3 SERP context and before/after diffs written to Proof by Tune page. */
export function TuneResultDialog({
  siteId,
  result,
  onClose,
}: {
  siteId: string;
  result: TuneEntryResult | null;
  onClose: () => void;
}) {
  const intl = useIntl();
  // i18n: In the dialog after the assistant tuned a page for a search query (Search & AI): an empty value before the change.
  const empty = intl.formatMessage({ id: "zzueavg2", defaultMessage: "(empty)" });

  return (
    <Dialog
      open={result !== null}
      onClose={onClose}
      title={
        result
          ? /* i18n: Title of the dialog after the assistant tuned a page for a search query (Search & AI). {keyword} is the query. */ intl.formatMessage({ id: "m53nq4ht", defaultMessage: "Tuned for “{keyword}”" }, { keyword: result.keyword })
          : /* i18n: Title of the dialog after the assistant tuned a page for a search query (Search & AI), before its result is known. */ intl.formatMessage({ id: "p5c2lzxs", defaultMessage: "Tuned page" })
      }
      description={
        result
          ? `${result.path} · ${
              result.applied
                ? /* i18n: In the dialog after the assistant tuned a page (Search & AI), after the page's file. Proof is the screen of changes waiting to be published. Glossary term. */ intl.formatMessage({ id: "k04yrl53", defaultMessage: "Changes are waiting in Proof." })
                : /* i18n: In the dialog after the assistant tuned a page (Search & AI), after the page's file: the page was already good. */ intl.formatMessage({ id: "idqz4tgt", defaultMessage: "No changes were needed." })
            }`
          : undefined
      }
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            {/* i18n: Button that closes the dialog after the assistant tuned a page (Search & AI). */ intl.formatMessage({ id: "i068veqk", defaultMessage: "Close" })}
          </Button>
          {result && result.applied > 0 ? (
            <Link className={buttonClass("primary", "md")} to={`/sites/${siteId}/proof`}>
              {/* i18n: Button in the dialog after the assistant tuned a page (Search & AI): opens Proof, the screen of changes waiting to be published. Glossary term. */ intl.formatMessage({ id: "gd6n5prc", defaultMessage: "Review in Proof" })}
            </Link>
          ) : null}
        </>
      }
    >
      {result ? (
        <div className="seo-tune-dialog">
          <p className="seo-tune-dialog__summary">{result.summary}</p>
          {result.title?.changed ? (
            <div className="seo-tune-diff">
              <span className="g-eyebrow">{/* i18n: In the dialog after the assistant tuned a page (Search & AI): label over the page title before and after. */ intl.formatMessage({ id: "jn39364l", defaultMessage: "Title" })}</span>
              <p className="seo-tune-diff__before">{result.title.before || empty}</p>
              <p className="seo-tune-diff__after">{result.title.after}</p>
            </div>
          ) : null}
          {result.description?.changed ? (
            <div className="seo-tune-diff">
              <span className="g-eyebrow">{/* i18n: In the dialog after the assistant tuned a page (Search & AI): label over the page's description (shown in search results) before and after. */ intl.formatMessage({ id: "vfg5wbyc", defaultMessage: "Description" })}</span>
              <p className="seo-tune-diff__before">{result.description.before || empty}</p>
              <p className="seo-tune-diff__after">{result.description.after}</p>
            </div>
          ) : null}
          {result.opening?.changed ? (
            <div className="seo-tune-diff">
              <span className="g-eyebrow">{/* i18n: In the dialog after the assistant tuned a page (Search & AI): label over the page's first paragraph before and after. */ intl.formatMessage({ id: "zv3y5i78", defaultMessage: "Opening paragraph" })}</span>
              <p className="seo-tune-diff__before">{result.opening.before}</p>
              <p className="seo-tune-diff__after">{result.opening.after}</p>
            </div>
          ) : null}
          {result.serpTop.length > 0 ? (
            <div className="seo-serp-list">
              <span className="g-eyebrow">{/* i18n: In the dialog after the assistant tuned a page (Search & AI): label over the top search results the page was compared with. */ intl.formatMessage({ id: "k3zhx3b2", defaultMessage: "Top live search results compared" })}</span>
              <ul>
                {result.serpTop.map((item) => (
                  <li key={`${item.position}-${item.url}`}>
                    <span className="seo-serp-list__pos">#{item.position}</span>
                    <div>
                      <div className="seo-serp-list__title">{item.title}</div>
                      <div className="seo-serp-list__domain g-mono">{item.domain}</div>
                      {item.description ? <p className="seo-serp-list__desc">{item.description}</p> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}

interface OverviewProps {
  siteId: string;
  state: SearchIntelligenceState;
  aiConnected: boolean;
  tuningKey: string | null;
  draftingKey: string | null;
  onTune: (path: string, keyword: string) => void;
  onDraftGap: (keyword: string, collection?: string | null) => void;
  onSwitchTab: (tab: string) => void;
}

export function OverviewIntelligencePanel({
  siteId,
  state,
  aiConnected,
  tuningKey,
  draftingKey,
  onTune,
  onDraftGap,
  onSwitchTab,
}: OverviewProps) {
  const intl = useIntl();
  const snapshot = state.snapshot;
  const referringDomains = intl.formatMessage(REFERRING_DOMAINS);
  const aiCitations = intl.formatMessage(AI_CITATIONS);

  if (!snapshot) {
    return (
      <EmptyState
        title={/* i18n: Empty state title of the Overview tab on Search & AI, before any search data was fetched. Search data is a glossary term. */ intl.formatMessage({ id: "js9q9jh5", defaultMessage: "Ready to fetch search data." })}
        body={
          /* i18n: Empty state of the Overview tab on Search & AI. “Fetch search data” is the label of the button above; use the same words. Striking-distance quick wins are queries the site ranks 4th to 20th for. */ intl.formatMessage({
            id: "l64okwl9",
            defaultMessage: "Choose your tracked domain above and select Fetch search data to load rankings, striking-distance quick wins, competitor gaps, backlinks, and AI citations.",
          })
        }
      />
    );
  }

  return (
    <div className="seo-intel-stack">
      {snapshot.warnings.length > 0 ? (
        <div className="seo-note" role="status">
          <Icon name="warning" />
          <span>{snapshot.warnings.join(" ")}</span>
        </div>
      ) : null}

      <div className="seo-kpis" role="group" aria-label={/* i18n: Screen reader label of the row of search data figures on Search & AI's Overview tab. */ intl.formatMessage({ id: "zdmxe47c", defaultMessage: "Search data summary" })}>
        <div className="seo-kpi">
          <span className="seo-kpi__value">{fmtNum(snapshot.tallies.rankingKeywords)}</span>
          <span className="seo-kpi__label">{/* i18n: Label of a figure on Search & AI's Overview tab: how many search queries the site ranks for. Keep it short. */ intl.formatMessage({ id: "gr734hss", defaultMessage: "Ranking keywords" })}</span>
          <span className="seo-kpi__sub">
            {intl.formatMessage(
              // i18n: Under the ranking keywords figure on Search & AI's Overview tab. {count} is how many of those queries rank in the first three results, as a number already formatted.
              { id: "jt7nld9l", defaultMessage: "{count} in the top 3" },
              { count: fmtNum(snapshot.tallies.top3Count) },
            )}
          </span>
        </div>
        <div className="seo-kpi">
          <span className="seo-kpi__value">{fmtNum(snapshot.tallies.estimatedMonthlyVisits)}</span>
          <span className="seo-kpi__label">{/* i18n: Label of a figure on Search & AI's Overview tab, short for “estimated visits per month”. Keep it short. */ intl.formatMessage({ id: "e56q566d", defaultMessage: "Est. visits / mo" })}</span>
          <span className="seo-kpi__sub">{/* i18n: Under the estimated visits figure on Search & AI's Overview tab: the visits come from unpaid search results. */ intl.formatMessage({ id: "pv529gnt", defaultMessage: "from organic search" })}</span>
        </div>
        <div className="seo-kpi seo-kpi--accent">
          <span className="seo-kpi__value">{fmtNum(snapshot.tallies.strikingDistanceCount)}</span>
          <span className="seo-kpi__label">{/* i18n: Label of a figure on Search & AI's Overview tab: queries the site ranks 4th to 20th for, which small changes could lift. Keep it short. */ intl.formatMessage({ id: "y8pje66o", defaultMessage: "Quick wins (#4–#20)" })}</span>
          <span className="seo-kpi__sub">{/* i18n: Under the quick wins figure on Search & AI's Overview tab: the SEO term for ranking just below the top results. */ intl.formatMessage({ id: "lm0hpsp0", defaultMessage: "striking distance" })}</span>
        </div>
        <div className="seo-kpi">
          <span className="seo-kpi__value">{fmtNum(snapshot.tallies.referringDomains)}</span>
          <span className="seo-kpi__label">{referringDomains}</span>
          <span className="seo-kpi__sub">
            {snapshot.tallies.brokenBacklinkTargets > 0
              ? intl.formatMessage(
                  // i18n: Under the referring domains figure on Search & AI's Overview tab: how many missing addresses (404) on the site other sites still link to. {count} is how many.
                  { id: "xtw4acbi", defaultMessage: "{count, plural, other {# broken 404 targets}}" },
                  { count: snapshot.tallies.brokenBacklinkTargets },
                )
              : /* i18n: Under the referring domains figure on Search & AI's Overview tab: no missing addresses (404) on the site have links from other sites. */ intl.formatMessage({ id: "d1fpvaah", defaultMessage: "no broken 404 targets" })}
          </span>
        </div>
        <div className="seo-kpi">
          <span className="seo-kpi__value">{snapshot.aiCitations.available ? fmtNum(snapshot.tallies.aiCitationsCount) : "—"}</span>
          <span className="seo-kpi__label">{aiCitations}</span>
          <span className="seo-kpi__sub">
            {snapshot.aiCitations.available
              ? intl.formatMessage(
                  /* i18n: Under the AI answer citations figure on Search & AI's Overview tab: where the citations were
                     looked for. {chatgpt} is “ChatGPT”, a product name. AI Overviews is a Google feature: use the name
                     Google shows in this language. */
                  { id: "tvyg89tl", defaultMessage: "{chatgpt} & AI Overviews" },
                  { chatgpt: CHATGPT },
                )
              : /* i18n: Under the AI answer citations figure on Search & AI's Overview tab: the search data account (its key) doesn't include citation tracking. */ intl.formatMessage({ id: "q0ewh0uq", defaultMessage: "not enabled on key" })}
          </span>
        </div>
      </div>

      {/* Striking-distance quick wins */}
      <section className="app-card seo-card-section">
        <header className="seo-card-section__head">
          <div>
            <h2 className="seo-card-section__title">{/* i18n: Heading on Search & AI's Overview tab: search queries the site ranks 4th to 20th for, which small changes could lift. */ intl.formatMessage({ id: "x47cev3k", defaultMessage: "Striking-distance quick wins (#4–#20)" })}</h2>
            <p className="seo-card-section__desc">{/* i18n: Under the striking-distance quick wins heading on Search & AI. “Page 1–2” means the first and second page of search results. */ intl.formatMessage({ id: "gig2dxh7", defaultMessage: "Pages already on page 1–2 where sharper titles, descriptions, or openings can lift clicks right away." })}</p>
          </div>
          {snapshot.rankings.length > 0 ? (
            <Button size="sm" variant="quiet" onClick={() => onSwitchTab("rankings")}>
              {intl.formatMessage(
                // i18n: Button on Search & AI's Overview tab that opens the Rankings tab. {count} is how many queries the site ranks for. Keep it short.
                { id: "nyqc3hf9", defaultMessage: "{count, plural, other {All # rankings}}" },
                { count: snapshot.rankings.length },
              )}
            </Button>
          ) : null}
        </header>
        {snapshot.strikingDistance.length === 0 ? (
          <p className="seo-card-section__empty">
            {intl.formatMessage(
              // i18n: Search & AI's Overview tab when no query ranks 4th to 20th. {domain} is the site's domain, such as example.com. A snapshot is the search data as fetched at one time.
              { id: "tx6o4g9n", defaultMessage: "No striking-distance keywords (#4–#20) found for {domain} in this snapshot." },
              { domain: snapshot.domain },
            )}
          </p>
        ) : (
          <div className="seo-table-wrap">
            <table className="seo-table">
              <thead>
                <tr>
                  <th scope="col">{intl.formatMessage(COLUMN.query)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.position)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.volume)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.page)}</th>
                  <th scope="col" className="seo-table__right">
                    {intl.formatMessage(COLUMN.action)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {snapshot.strikingDistance.slice(0, 12).map((item) => {
                  const key = `${item.entryPath ?? item.urlPath}:${item.keyword}`;
                  const delta = posDelta(item);

                  return (
                    <tr key={`${item.keyword}-${item.urlPath}`}>
                      <td>
                        <div className="seo-table__primary">{item.keyword}</div>
                        {item.intent ? <Badge tone={INTENT_TONE[item.intent]}>{intl.formatMessage(INTENT_LABEL[item.intent])}</Badge> : null}
                      </td>
                      <td className="g-mono">
                        #{item.position}
                        {delta ? <span className={`seo-delta seo-delta--${delta.tone}`}> {delta.text}</span> : null}
                      </td>
                      <td className="g-mono">{fmtNum(item.searchVolume)}</td>
                      <td>
                        {item.entryPath ? (
                          <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(item.entryPath)}`}>
                            {item.entryTitle ?? item.entryPath}
                          </Link>
                        ) : (
                          <span className="g-mono g-faint">{item.urlPath}</span>
                        )}
                      </td>
                      <td className="seo-table__right">
                        {item.entryPath ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon="proof"
                            disabled={!aiConnected}
                            busy={tuningKey === key}
                            busyLabel={intl.formatMessage(ACTION.tuning)}
                            title={
                              aiConnected
                                ? /* i18n: Tooltip on the Tune in Proof button (Search & AI). Proof is the screen of changes waiting to be published. Glossary term. */ intl.formatMessage({ id: "h4zo7lw5", defaultMessage: "Compare against top 3 live results and stage improvements in Proof" })
                                : /* i18n: Tooltip on the Tune in Proof button (Search & AI) when no assistant is connected. App settings is a screen. */ intl.formatMessage({ id: "wnibtef4", defaultMessage: "Connect the assistant in App settings to tune pages" })
                            }
                            onClick={() => onTune(item.entryPath!, item.keyword)}
                          >
                            {intl.formatMessage(ACTION.tuneInProof)}
                          </Button>
                        ) : (
                          <span className="g-hint">{/* i18n: Search & AI, in a table row whose address matches none of the site's pages. Keep it short. */ intl.formatMessage({ id: "j3p4duqi", defaultMessage: "Unmatched route" })}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Callouts: broken backlinks + cannibalization */}
      {(snapshot.backlinks.brokenTargets.length > 0 || snapshot.cannibalization.length > 0) ? (
        <div className="seo-callouts">
          {snapshot.backlinks.brokenTargets.length > 0 ? (
            <section className="app-card seo-callout">
              <div className="seo-callout__head">
                <Badge tone="warning">
                  {intl.formatMessage(
                    // i18n: Badge on Search & AI's Overview tab: how many missing addresses on the site other sites still link to. {count} is how many. Keep it short.
                    { id: "qrlor94l", defaultMessage: "{count, plural, other {# broken}}" },
                    { count: snapshot.backlinks.brokenTargets.length },
                  )}
                </Badge>
                <h3>{/* i18n: Heading on Search & AI's Overview tab: links from other sites to missing pages, which a permanent (301) redirect can send to a live page. */ intl.formatMessage({ id: "aopcdy33", defaultMessage: "Broken backlinks you can recover with a 301 redirect" })}</h3>
              </div>
              <p className="seo-callout__text">
                {intl.formatMessage(
                  // i18n: Search & AI's Overview tab, about links from other sites to missing pages. {count} is how many missing addresses; {domain} is the site's domain, such as example.com.
                  { id: "e5ivjzrv", defaultMessage: "External sites still link to {count, plural, one {# missing URL} other {# missing URLs}} on {domain}. Redirect them to live pages in 1 click." },
                  { count: snapshot.backlinks.brokenTargets.length, domain: snapshot.domain },
                )}
              </p>
              <Button size="sm" variant="secondary" icon="link" onClick={() => onSwitchTab("backlinks")}>
                {/* i18n: Button on Search & AI's Overview tab that opens the Backlinks tab, where broken backlinks get redirects. */ intl.formatMessage({ id: "t4q0qkpx", defaultMessage: "Recover broken backlinks" })}
              </Button>
            </section>
          ) : null}
          {snapshot.cannibalization.length > 0 ? (
            <section className="app-card seo-callout">
              <div className="seo-callout__head">
                <Badge tone="warning">
                  {intl.formatMessage(
                    // i18n: Badge on Search & AI's Overview tab: how many search queries several of the site's pages compete for. {count} is how many. Keep it short.
                    { id: "nurbj0k5", defaultMessage: "{count, plural, other {# competing}}" },
                    { count: snapshot.cannibalization.length },
                  )}
                </Badge>
                <h3>{/* i18n: Heading on Search & AI's Overview tab: search queries for which several of the site's own pages compete (the SEO term “keyword cannibalization”). */ intl.formatMessage({ id: "fl1vjpap", defaultMessage: "Keyword cannibalization alerts" })}</h3>
              </div>
              <ul className="seo-cannibal-list">
                {snapshot.cannibalization.slice(0, 4).map((alert) => (
                  <li key={alert.keyword}>
                    <strong>{alert.keyword}</strong>{" "}
                    {intl.formatMessage(
                      // i18n: Search & AI, after a search query: how often it is searched each month. {volume} is the number, already formatted.
                      { id: "sq0ymwqr", defaultMessage: "({volume}/mo)" },
                      { volume: fmtNum(alert.searchVolume) },
                    )}{" "}
                    —{" "}
                    {alert.pages.map((p, idx) => (
                      <span key={p.urlPath}>
                        {idx > 0 ? ` ${/* i18n: Search & AI, between two of the site's pages that compete for the same search query, as in “/coats/ (#5) vs /shop/coats/ (#9)”. A space goes on each side of it. Keep it short. */ intl.formatMessage({ id: "up120rru", defaultMessage: "vs" })} ` : ""}
                        {intl.formatMessage(PAGE_RANK, { page: <span className="g-mono">{p.urlPath}</span>, position: p.position })}
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* Top competitor gaps preview */}
      {snapshot.competitorGaps.length > 0 ? (
        <section className="app-card seo-card-section">
          <header className="seo-card-section__head">
            <div>
              <h2 className="seo-card-section__title">{/* i18n: Heading on Search & AI's Overview tab: topics competitors rank for and the site doesn't. */ intl.formatMessage({ id: "bd5iv4mz", defaultMessage: "Top competitor content gaps" })}</h2>
              <p className="seo-card-section__desc">
                {intl.formatMessage(
                  // i18n: Under the competitor content gaps heading on Search & AI. {domain} is the site's domain, such as example.com.
                  { id: "vzd8nkjz", defaultMessage: "Topics where rivals rank in the top 10 and {domain} has no ranking page yet." },
                  { domain: snapshot.domain },
                )}
              </p>
            </div>
            <Button size="sm" variant="quiet" onClick={() => onSwitchTab("gaps")}>
              {intl.formatMessage(
                // i18n: Button on Search & AI's Overview tab that opens the Competitors tab. {count} is how many content gaps there are. Keep it short.
                { id: "sm8mct3j", defaultMessage: "{count, plural, other {View all #}}" },
                { count: snapshot.competitorGaps.length },
              )}
            </Button>
          </header>
          <div className="seo-table-wrap">
            <table className="seo-table">
              <thead>
                <tr>
                  <th scope="col">{intl.formatMessage(COLUMN.topic)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.volume)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.difficulty)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.rival)}</th>
                  <th scope="col" className="seo-table__right">
                    {intl.formatMessage(COLUMN.action)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {snapshot.competitorGaps.slice(0, 5).map((gap) => (
                  <tr key={gap.keyword}>
                    <td className="seo-table__primary">{gap.keyword}</td>
                    <td className="g-mono">{fmtNum(gap.searchVolume)}</td>
                    <td className="g-mono">{gap.keywordDifficulty ?? "—"}</td>
                    <td>
                      <span className="g-mono">{gap.competitor}</span> <span className="g-faint">#{gap.competitorPosition}</span>
                    </td>
                    <td className="seo-table__right">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon="plus"
                        disabled={!aiConnected}
                        busy={draftingKey === gap.keyword}
                        busyLabel={intl.formatMessage(ACTION.drafting)}
                        onClick={() => onDraftGap(gap.keyword, gap.suggestedCollection)}
                      >
                        {intl.formatMessage(ACTION.draft)}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

interface RankingsProps {
  siteId: string;
  state: SearchIntelligenceState;
  aiConnected: boolean;
  tuningKey: string | null;
  draftingKey: string | null;
  onTune: (path: string, keyword: string) => void;
  onDraftGap: (keyword: string, collection?: string | null) => void;
}

export function RankingsExplorerPanel({
  siteId,
  state,
  aiConnected,
  tuningKey,
  draftingKey,
  onTune,
  onDraftGap,
}: RankingsProps) {
  const intl = useIntl();
  const [seed, setSeed] = useState("");
  const [exploring, setExploring] = useState(false);
  const [exploreResult, setExploreResult] = useState<KeywordExploreResult | null>(null);
  const [filterText, setFilterText] = useState("");
  const [posFilter, setPosFilter] = useState<"all" | "top3" | "striking" | "unmatched">("all");

  const runExplore = async (event: FormEvent) => {
    event.preventDefault();
    const keyword = seed.trim();

    if (!keyword) return;
    setExploring(true);
    try {
      const result = await api("POST /api/sites/:siteId/visibility/intelligence/explore", {
        params: { siteId },
        body: { keyword, locationCode: state.config.locationCode },
      });

      setExploreResult(result);
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: Toast title when the keyword explorer on Search & AI couldn't fetch data for a search query. The toast's text is the error, from the server.
        title: intl.formatMessage({ id: "dxu99o77", defaultMessage: "Couldn’t explore that keyword" }),
        body: errorShape(caught).message,
      });
    } finally {
      setExploring(false);
    }
  };

  const rankings = state.snapshot?.rankings ?? [];
  const filteredRankings = useMemo(() => {
    const q = filterText.trim().toLowerCase();

    return rankings.filter((item) => {
      if (posFilter === "top3" && item.position > 3) return false;
      if (posFilter === "striking" && (item.position < 4 || item.position > 20)) return false;
      if (posFilter === "unmatched" && item.entryPath !== null) return false;
      if (!q) return true;
      return (
        item.keyword.toLowerCase().includes(q) ||
        item.urlPath.toLowerCase().includes(q) ||
        (item.entryTitle ?? "").toLowerCase().includes(q)
      );
    });
  }, [rankings, filterText, posFilter]);

  return (
    <div className="seo-intel-stack">
      <section className="app-card seo-card-section">
        <header className="seo-card-section__head">
          <div>
            <h2 className="seo-card-section__title">{/* i18n: Heading on Search & AI's Rankings tab: a tool that looks up search queries live. */ intl.formatMessage({ id: "giaxxviv", defaultMessage: "Live keyword explorer" })}</h2>
            <p className="seo-card-section__desc">{/* i18n: Under the live keyword explorer heading on Search & AI. Search volume, keyword difficulty and intent are SEO terms. */ intl.formatMessage({ id: "m869vty6", defaultMessage: "Check search volume, keyword difficulty, intent, and whether your site already covers a topic." })}</p>
          </div>
        </header>
        <form className="seo-explore-form" onSubmit={runExplore}>
          <Input
            size="sm"
            value={seed}
            placeholder={/* i18n: Placeholder of the keyword explorer's field on Search & AI, with a sample query. */ intl.formatMessage({ id: "xbcd8z63", defaultMessage: "Try a topic or query (e.g. planned maintenance software)" })}
            onChange={(event) => setSeed(event.target.value)}
            aria-label={/* i18n: Screen reader label of the keyword explorer's field on Search & AI: the query to start from. */ intl.formatMessage({ id: "iq189g0p", defaultMessage: "Seed keyword" })}
          />
          <Button type="submit" size="sm" variant="secondary" icon="search" busy={exploring} busyLabel={/* i18n: The Explore button on Search & AI while it looks the query up. */ intl.formatMessage({ id: "jlyggznz", defaultMessage: "Exploring…" })}>
            {/* i18n: Button of the keyword explorer on Search & AI: looks the query up. */ intl.formatMessage({ id: "w8c9n3a3", defaultMessage: "Explore" })}
          </Button>
        </form>
        {exploreResult ? (
          <div className="seo-explore-results">
            <div className="seo-table-wrap">
              <table className="seo-table">
                <thead>
                  <tr>
                    <th scope="col">{intl.formatMessage(COLUMN.keyword)}</th>
                    <th scope="col">{intl.formatMessage(COLUMN.volume)}</th>
                    <th scope="col">{intl.formatMessage(COLUMN.difficulty)}</th>
                    <th scope="col">{intl.formatMessage(COLUMN.cpc)}</th>
                    <th scope="col">{intl.formatMessage(COLUMN.intent)}</th>
                    <th scope="col">{intl.formatMessage(COLUMN.coverage)}</th>
                    <th scope="col" className="seo-table__right">
                      {intl.formatMessage(COLUMN.action)}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {exploreResult.suggestions.map((item) => (
                    <tr key={item.keyword}>
                      <td className="seo-table__primary">{item.keyword}</td>
                      <td className="g-mono">{fmtNum(item.searchVolume)}</td>
                      <td className="g-mono">{item.keywordDifficulty ?? "—"}</td>
                      <td className="g-mono">{fmtUsd(item.cpc)}</td>
                      <td>{item.intent ? <Badge tone={INTENT_TONE[item.intent]}>{intl.formatMessage(INTENT_LABEL[item.intent])}</Badge> : "—"}</td>
                      <td>
                        {item.coveredBy ? (
                          <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(item.coveredBy.entryPath)}`}>
                            {item.coveredBy.position ? intl.formatMessage(PAGE_RANK, { page: item.coveredBy.entryTitle, position: item.coveredBy.position }) : item.coveredBy.entryTitle}
                          </Link>
                        ) : (
                          <span className="g-faint">{/* i18n: Search & AI's keyword explorer, when none of the site's pages covers the query. */ intl.formatMessage({ id: "jhsi99co", defaultMessage: "Not covered yet" })}</span>
                        )}
                      </td>
                      <td className="seo-table__right">
                        {item.coveredBy ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon="proof"
                            disabled={!aiConnected}
                            busy={tuningKey === `${item.coveredBy.entryPath}:${item.keyword}`}
                            busyLabel={intl.formatMessage(ACTION.tuning)}
                            onClick={() => onTune(item.coveredBy!.entryPath, item.keyword)}
                          >
                            {intl.formatMessage(ACTION.tuneInProof)}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon="plus"
                            disabled={!aiConnected}
                            busy={draftingKey === item.keyword}
                            busyLabel={intl.formatMessage(ACTION.drafting)}
                            onClick={() => onDraftGap(item.keyword)}
                          >
                            {intl.formatMessage(ACTION.draft)}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {exploreResult.serpTop.length > 0 ? (
              <div className="seo-serp-list seo-serp-list--padded">
                <span className="g-eyebrow">
                  {intl.formatMessage(
                    // i18n: Label over the top search results for a query in Search & AI's keyword explorer. {keyword} is the query.
                    { id: "wxgm9667", defaultMessage: "Top live results for “{keyword}”" },
                    { keyword: exploreResult.keyword },
                  )}
                </span>
                <ul>
                  {exploreResult.serpTop.map((s) => (
                    <li key={`${s.position}-${s.url}`}>
                      <span className="seo-serp-list__pos">#{s.position}</span>
                      <div>
                        <div className="seo-serp-list__title">{s.title}</div>
                        <div className="seo-serp-list__domain g-mono">{s.domain}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="app-card seo-card-section">
        <header className="seo-card-section__head">
          <div>
            <h2 className="seo-card-section__title">
              {intl.formatMessage(
                // i18n: Heading on Search & AI's Rankings tab: the search queries the site's domain ranks for. {count} is how many are shown.
                { id: "dpid9u4m", defaultMessage: "Domain rankings ({count})" },
                { count: filteredRankings.length },
              )}
            </h2>
            <p className="seo-card-section__desc">{/* i18n: Under the domain rankings heading on Search & AI. Organic means unpaid search results. */ intl.formatMessage({ id: "fy0u7xrm", defaultMessage: "Every organic keyword your domain ranks for, matched to the page behind it." })}</p>
          </div>
          <div className="seo-filter-row">
            <Input
              size="sm"
              value={filterText}
              placeholder={/* i18n: Placeholder of the field that filters the rankings table on Search & AI. Routes are the site's addresses. */ intl.formatMessage({ id: "udypseq1", defaultMessage: "Filter keywords or routes…" })}
              onChange={(event) => setFilterText(event.target.value)}
              aria-label={/* i18n: Screen reader label of the field that filters the rankings table on Search & AI. */ intl.formatMessage({ id: "n70nu0e1", defaultMessage: "Filter rankings" })}
            />
            <Select
              value={posFilter}
              options={[
                { value: "all", label: /* i18n: Choice in the position filter of Search & AI's rankings table: every ranking. */ intl.formatMessage({ id: "hpkoswcm", defaultMessage: "All positions" }) },
                { value: "top3", label: /* i18n: Choice in the position filter of Search & AI's rankings table: the first three results. */ intl.formatMessage({ id: "nuytqwsq", defaultMessage: "Top 3" }) },
                { value: "striking", label: /* i18n: Choice in the position filter of Search & AI's rankings table: ranked 4th to 20th (the SEO term “striking distance”). */ intl.formatMessage({ id: "azpfx1il", defaultMessage: "Striking distance (#4–#20)" }) },
                { value: "unmatched", label: /* i18n: Choice in the position filter of Search & AI's rankings table: rankings whose address matches none of the site's pages. */ intl.formatMessage({ id: "nq1d30ff", defaultMessage: "Unmatched routes" }) },
              ]}
              onChange={(val) => setPosFilter(val as typeof posFilter)}
              aria-label={/* i18n: Screen reader label of the position filter of Search & AI's rankings table. */ intl.formatMessage({ id: "ro1ot3e9", defaultMessage: "Filter by position" })}
            />
          </div>
        </header>
        {filteredRankings.length === 0 ? (
          <p className="seo-card-section__empty">
            {rankings.length === 0
              ? /* i18n: Search & AI's rankings table before search data was fetched. */ intl.formatMessage({ id: "k1h64zvy", defaultMessage: "Fetch search data above to load domain rankings." })
              : /* i18n: Search & AI's rankings table when the filter leaves nothing. */ intl.formatMessage({ id: "i5e1a0wu", defaultMessage: "No rankings match this filter." })}
          </p>
        ) : (
          <div className="seo-table-wrap">
            <table className="seo-table">
              <thead>
                <tr>
                  <th scope="col">{intl.formatMessage(COLUMN.keyword)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.position)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.volume)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.difficulty)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.intent)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.page)}</th>
                  <th scope="col" className="seo-table__right">
                    {intl.formatMessage(COLUMN.action)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRankings.slice(0, 100).map((item) => {
                  const key = `${item.entryPath ?? item.urlPath}:${item.keyword}`;
                  const delta = posDelta(item);

                  return (
                    <tr key={`${item.keyword}-${item.urlPath}-${item.position}`}>
                      <td className="seo-table__primary">{item.keyword}</td>
                      <td className="g-mono">
                        #{item.position}
                        {delta ? <span className={`seo-delta seo-delta--${delta.tone}`}> {delta.text}</span> : null}
                      </td>
                      <td className="g-mono">{fmtNum(item.searchVolume)}</td>
                      <td className="g-mono">{item.keywordDifficulty ?? "—"}</td>
                      <td>{item.intent ? <Badge tone={INTENT_TONE[item.intent]}>{intl.formatMessage(INTENT_LABEL[item.intent])}</Badge> : "—"}</td>
                      <td>
                        {item.entryPath ? (
                          <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(item.entryPath)}`}>
                            {item.entryTitle ?? item.entryPath}
                          </Link>
                        ) : (
                          <span className="g-mono g-faint">{item.urlPath}</span>
                        )}
                      </td>
                      <td className="seo-table__right">
                        {item.entryPath ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon="proof"
                            disabled={!aiConnected}
                            busy={tuningKey === key}
                            busyLabel={intl.formatMessage(ACTION.tuning)}
                            onClick={() => onTune(item.entryPath!, item.keyword)}
                          >
                            {/* i18n: Button in Search & AI's rankings table: the assistant improves the page for the query, and the changes wait in Proof. Keep it short. */ intl.formatMessage({ id: "hpaxmtvk", defaultMessage: "Tune" })}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

interface GapsProps {
  state: SearchIntelligenceState;
  refreshing: boolean;
  aiConnected: boolean;
  draftingKey: string | null;
  onUpdateCompetitors: (next: string[]) => Promise<void>;
  onDraftGap: (keyword: string, collection?: string | null) => void;
}

export function CompetitorGapsPanel({
  state,
  refreshing,
  aiConnected,
  draftingKey,
  onUpdateCompetitors,
  onDraftGap,
}: GapsProps) {
  const intl = useIntl();
  const [newComp, setNewComp] = useState("");
  const competitors = state.config.competitors;
  const gaps = state.snapshot?.competitorGaps ?? [];

  const addCompetitor = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = newComp.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? "";

    if (!cleaned || competitors.includes(cleaned) || competitors.length >= 3) return;
    setNewComp("");
    void onUpdateCompetitors([...competitors, cleaned]);
  };

  return (
    <div className="seo-intel-stack">
      <section className="app-card seo-card-section">
        <header className="seo-card-section__head">
          <div>
            <h2 className="seo-card-section__title">{/* i18n: Heading on Search & AI's Competitors tab: the competitors' domains to compare with (at most three). */ intl.formatMessage({ id: "m3xzm6b9", defaultMessage: "Competitor domains (up to 3)" })}</h2>
            <p className="seo-card-section__desc">{/* i18n: Under the competitor domains heading on Search & AI. High-intent keywords are queries from people likely to act. */ intl.formatMessage({ id: "tjdz1m1y", defaultMessage: "Find high-intent keywords where competitors rank in the top 10 and your site has no ranking page yet." })}</p>
          </div>
        </header>
        <div className="seo-comp-bar">
          <div className="seo-comp-chips">
            {competitors.length === 0 ? (
              <span className="g-hint">{/* i18n: Search & AI's Competitors tab before any competitor domain was added. */ intl.formatMessage({ id: "vfd7dagk", defaultMessage: "No competitors added yet." })}</span>
            ) : (
              competitors.map((comp) => (
                <span key={comp} className="seo-comp-chip">
                  <span className="g-mono">{comp}</span>
                  <button
                    type="button"
                    className="seo-comp-chip__remove"
                    aria-label={intl.formatMessage(
                      // i18n: Screen reader label of the button that removes a competitor on Search & AI. {domain} is the competitor's domain, such as example.com.
                      { id: "jk6iu5hj", defaultMessage: "Remove {domain}" },
                      { domain: comp },
                    )}
                    disabled={refreshing}
                    onClick={() => void onUpdateCompetitors(competitors.filter((item) => item !== comp))}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </span>
              ))
            )}
          </div>
          {competitors.length < 3 ? (
            <form className="seo-comp-form" onSubmit={addCompetitor}>
              <Input
                size="sm"
                value={newComp}
                /* i18n-ignore: a sample domain. */ placeholder="competitor.com"
                onChange={(event) => setNewComp(event.target.value)}
                aria-label={/* i18n: Screen reader label of the field for a competitor's domain on Search & AI. */ intl.formatMessage({ id: "losq1fpw", defaultMessage: "Add competitor domain" })}
              />
              <Button type="submit" size="sm" variant="secondary" icon="plus" busy={refreshing} busyLabel={/* i18n: The Add & compare button on Search & AI while search data is fetched for the competitors. */ intl.formatMessage({ id: "gldioakj", defaultMessage: "Comparing…" })}>
                {/* i18n: Button on Search & AI's Competitors tab: adds the competitor and fetches search data to compare. Keep it short. */ intl.formatMessage({ id: "st1qjc8p", defaultMessage: "Add & compare" })}
              </Button>
            </form>
          ) : null}
        </div>
      </section>

      <section className="app-card seo-card-section">
        <header className="seo-card-section__head">
          <div>
            <h2 className="seo-card-section__title">
              {intl.formatMessage(
                // i18n: Heading on Search & AI's Competitors tab: queries competitors rank for and the site doesn't. {count} is how many.
                { id: "j2a8i2f5", defaultMessage: "Content gaps ({count})" },
                { count: gaps.length },
              )}
            </h2>
            <p className="seo-card-section__desc">{/* i18n: Under the content gaps heading on Search & AI: each gap is matched to a place in the site's content model (its collections and section types). */ intl.formatMessage({ id: "t0v3f739", defaultMessage: "Paired with the collection and section types already defined in your site’s schema." })}</p>
          </div>
        </header>
        {gaps.length === 0 ? (
          <p className="seo-card-section__empty">
            {competitors.length === 0
              ? /* i18n: Search & AI's content gaps before any competitor was added. */ intl.formatMessage({ id: "l31geonv", defaultMessage: "Add a competitor domain above to uncover content gaps." })
              : /* i18n: Search & AI's content gaps when none was found. A snapshot is the search data as fetched at one time. */ intl.formatMessage({ id: "pbz6cpde", defaultMessage: "No top-10 competitor gaps found in the latest snapshot." })}
          </p>
        ) : (
          <div className="seo-table-wrap">
            <table className="seo-table">
              <thead>
                <tr>
                  <th scope="col">{intl.formatMessage(COLUMN.keyword)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.rival)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.volume)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.difficulty)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.fit)}</th>
                  <th scope="col" className="seo-table__right">
                    {intl.formatMessage(COLUMN.action)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {gaps.map((gap) => (
                  <tr key={gap.keyword}>
                    <td>
                      <div className="seo-table__primary">{gap.keyword}</div>
                      {gap.intent ? <Badge tone={INTENT_TONE[gap.intent]}>{intl.formatMessage(INTENT_LABEL[gap.intent])}</Badge> : null}
                    </td>
                    <td>
                      <span className="g-mono">{gap.competitor}</span> <span className="g-faint">#{gap.competitorPosition}</span>
                    </td>
                    <td className="g-mono">{fmtNum(gap.searchVolume)}</td>
                    <td className="g-mono">{gap.keywordDifficulty ?? "—"}</td>
                    <td>
                      {gap.suggestedCollection ? (
                        <div className="seo-fit-meta">
                          <span className="g-mono">{gap.suggestedCollection}</span>
                          {gap.suggestedSections.length > 0 ? (
                            <span className="g-faint"> · {commaList(gap.suggestedSections.slice(0, 3))}</span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="g-faint">—</span>
                      )}
                    </td>
                    <td className="seo-table__right">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon="plus"
                        disabled={!aiConnected}
                        busy={draftingKey === gap.keyword}
                        busyLabel={intl.formatMessage(ACTION.drafting)}
                        title={
                          aiConnected
                            ? /* i18n: Tooltip on the Draft page button (Search & AI): the draft fits the site's content model. Proof is the screen of changes waiting to be published. Glossary term. */ intl.formatMessage({ id: "rg1emi41", defaultMessage: "Create a schema-valid draft in Proof" })
                            : /* i18n: Tooltip on the Draft page button (Search & AI) when no assistant is connected. App settings is a screen. */ intl.formatMessage({ id: "vk1bmjww", defaultMessage: "Connect the assistant in App settings to draft pages" })
                        }
                        onClick={() => onDraftGap(gap.keyword, gap.suggestedCollection)}
                      >
                        {intl.formatMessage(ACTION.draft)}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

interface BacklinksProps {
  siteId: string;
  state: SearchIntelligenceState;
}

export function BacklinksRecoveryPanel({ siteId, state }: BacklinksProps) {
  const intl = useIntl();
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [savingPath, setSavingPath] = useState<string | null>(null);
  const [recovered, setRecovered] = useState<ReadonlySet<string>>(() => new Set());
  const backlinks = state.snapshot?.backlinks;

  if (!backlinks) {
    return (
      <EmptyState
        title={/* i18n: Empty state title of Search & AI's Backlinks tab, before search data was fetched. */ intl.formatMessage({ id: "c79t1w0d", defaultMessage: "No backlink data loaded yet." })}
        body={
          /* i18n: Empty state of Search & AI's Backlinks tab. “Fetch search data” is the label of the button above; use the same words. */ intl.formatMessage({
            id: "pqnedagw",
            defaultMessage: "Select Fetch search data above to inspect referring domains and broken 404 URLs that still hold live external links.",
          })
        }
      />
    );
  }

  const addRedirect = async (item: BrokenBacklinkTarget) => {
    const destination = (targets[item.urlPath] ?? item.suggestedTarget ?? "/").trim();

    if (!destination.startsWith("/")) {
      notify({
        tone: "warning",
        // i18n: Toast title on Search & AI's Backlinks tab when a redirect's destination isn't an address on the site (it must start with “/”).
        title: intl.formatMessage({ id: "qkzqukfj", defaultMessage: "Destination must start with /" }),
        // i18n: Toast on Search & AI's Backlinks tab when a redirect's destination isn't an address on the site. /pricing/ and / are sample addresses.
        body: intl.formatMessage({ id: "ernrdtcd", defaultMessage: "Enter a route on this site, like /pricing/ or /." }),
      });
      return;
    }
    setSavingPath(item.urlPath);
    try {
      const overview = await api("GET /api/sites/:siteId/redirects", { params: { siteId } });
      const exists = overview.redirects.some((r) => r.from.replace(/\/+$/, "") === item.urlPath.replace(/\/+$/, ""));

      if (!exists) {
        await api("PUT /api/sites/:siteId/redirects", {
          params: { siteId },
          body: {
            baseHash: overview.hash,
            redirects: [
              ...overview.redirects,
              {
                from: item.urlPath,
                to: destination,
                status: 301,
                note: intl.formatMessage(
                  // i18n: The note saved with a redirect made on Search & AI's Backlinks tab, shown later on the Redirects screen. {count} is how many other sites linked to the missing address.
                  { id: "aajxosjd", defaultMessage: "{count, plural, one {Recovered # referring domain} other {Recovered # referring domains}}" },
                  { count: item.referringDomains },
                ),
                source: "manual",
              },
            ],
          },
        });
      }
      setRecovered((prev) => new Set([...prev, item.urlPath]));
      // Remove recovered item optimistically from the cached intelligence snapshot.
      setQueryData(visibilityKeys.intelligence(siteId), {
        ...state,
        snapshot: state.snapshot
          ? {
              ...state.snapshot,
              tallies: {
                ...state.snapshot.tallies,
                brokenBacklinkTargets: Math.max(0, state.snapshot.tallies.brokenBacklinkTargets - 1),
              },
              backlinks: {
                ...state.snapshot.backlinks,
                brokenTargets: state.snapshot.backlinks.brokenTargets.filter((b) => b.urlPath !== item.urlPath),
              },
            }
          : null,
      });
      notify({
        tone: "success",
        // i18n: Toast title after a permanent (301) redirect was added on Search & AI's Backlinks tab. Proof is the screen of changes waiting to be published. Glossary term.
        title: intl.formatMessage({ id: "sg81wean", defaultMessage: "301 redirect added to Proof" }),
        body: intl.formatMessage(
          // i18n: Toast after a redirect was added on Search & AI's Backlinks tab. {from} is the missing address and {to} where it now sends visitors. Proof is a screen (glossary term).
          { id: "vx4a5omr", defaultMessage: "{from} → {to} is staged in your redirects list. Review and publish from Proof." },
          { from: item.urlPath, to: destination },
        ),
      });
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: Toast title when a redirect couldn't be added on Search & AI's Backlinks tab. The toast's text is the error, from the server.
        title: intl.formatMessage({ id: "mqvcroof", defaultMessage: "Couldn’t add redirect" }),
        body: errorShape(caught).message,
      });
    } finally {
      setSavingPath(null);
    }
  };

  const remainingBroken = backlinks.brokenTargets.filter((item) => !recovered.has(item.urlPath));

  return (
    <div className="seo-intel-stack">
      <div className="seo-kpis" role="group" aria-label={/* i18n: Screen reader label of the row of backlink figures on Search & AI's Backlinks tab. */ intl.formatMessage({ id: "p2029yox", defaultMessage: "Backlink summary" })}>
        <div className="seo-kpi">
          <span className="seo-kpi__value">{fmtNum(backlinks.referringDomains)}</span>
          <span className="seo-kpi__label">{intl.formatMessage(REFERRING_DOMAINS)}</span>
        </div>
        <div className="seo-kpi">
          <span className="seo-kpi__value">{fmtNum(backlinks.totalBacklinks)}</span>
          <span className="seo-kpi__label">{/* i18n: Label of a figure on Search & AI's Backlinks tab: how many links from other sites point at this one. Keep it short. */ intl.formatMessage({ id: "zh8mm6f6", defaultMessage: "Total backlinks" })}</span>
        </div>
        <div className="seo-kpi">
          <span className="seo-kpi__value">{backlinks.rank ?? "—"}</span>
          <span className="seo-kpi__label">{/* i18n: Label of a figure on Search & AI's Backlinks tab: the domain's authority score from the search data provider. Keep it short. */ intl.formatMessage({ id: "t84uxzbu", defaultMessage: "Domain rank" })}</span>
        </div>
        <div className="seo-kpi seo-kpi--accent">
          <span className="seo-kpi__value">{fmtNum(remainingBroken.length)}</span>
          <span className="seo-kpi__label">{/* i18n: Label of a figure on Search & AI's Backlinks tab: missing addresses (404) on the site that other sites still link to. Keep it short. */ intl.formatMessage({ id: "ybc81uid", defaultMessage: "Broken 404 targets" })}</span>
        </div>
      </div>

      <section className="app-card seo-card-section">
        <header className="seo-card-section__head">
          <div>
            <h2 className="seo-card-section__title">{/* i18n: Heading on Search & AI's Backlinks tab: redirecting missing addresses (404) that other sites link to. */ intl.formatMessage({ id: "utzfc7kg", defaultMessage: "Broken 404 backlink recovery" })}</h2>
            <p className="seo-card-section__desc">
              {/* i18n: Under the backlink recovery heading on Search & AI. Proof is the screen of changes waiting to be published (glossary term); a redirect costs no AI credits. */ intl.formatMessage({
                id: "pxp8xz65",
                defaultMessage: "External sites still point at these missing routes. Stage a permanent 301 redirect directly into Proof with zero AI credits.",
              })}
            </p>
          </div>
        </header>
        {remainingBroken.length === 0 ? (
          <p className="seo-card-section__empty">{/* i18n: Search & AI's Backlinks tab when every missing address with links already has a redirect. */ intl.formatMessage({ id: "t43ol3sg", defaultMessage: "No unredirected broken backlink targets found." })}</p>
        ) : (
          <div className="seo-table-wrap">
            <table className="seo-table">
              <thead>
                <tr>
                  <th scope="col">{intl.formatMessage(COLUMN.brokenPath)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.links)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.destination)}</th>
                  <th scope="col" className="seo-table__right">
                    {intl.formatMessage(COLUMN.action)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {remainingBroken.map((item) => (
                  <tr key={item.urlPath}>
                    <td>
                      <div className="g-mono seo-table__primary">{item.urlPath}</div>
                      <span className="g-faint">
                        {item.statusCode
                          ? /* i18n-ignore: an HTTP status code, the same in every language. */ `HTTP ${item.statusCode}`
                          : /* i18n: Search & AI's Backlinks tab, under a missing address that matches none of the site's pages. */ intl.formatMessage({ id: "e3xc08bk", defaultMessage: "Not in site routes" })}
                      </span>
                    </td>
                    <td className="g-mono">
                      {intl.formatMessage(
                        // i18n: Search & AI's Backlinks tab: how many other sites (domains) and how many links point at a missing address. {domains} and {links} are numbers.
                        { id: "h3rg25b0", defaultMessage: "{domains, plural, other {# domains}} · {links, plural, other {# links}}" },
                        { domains: Math.round(item.referringDomains), links: Math.round(item.backlinks) },
                      )}
                    </td>
                    <td>
                      <Input
                        size="sm"
                        mono
                        value={targets[item.urlPath] ?? item.suggestedTarget ?? "/"}
                        onChange={(event) => setTargets((prev) => ({ ...prev, [item.urlPath]: event.target.value }))}
                        aria-label={intl.formatMessage(
                          // i18n: Screen reader label of the field for where a missing address should redirect (Search & AI). {path} is the missing address, such as /old-catalogue/.
                          { id: "xu6c0p9s", defaultMessage: "Redirect target for {path}" },
                          { path: item.urlPath },
                        )}
                      />
                    </td>
                    <td className="seo-table__right">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon="link"
                        busy={savingPath === item.urlPath}
                        busyLabel={/* i18n: The Add 301 button on Search & AI's Backlinks tab while the redirect is added. */ intl.formatMessage({ id: "r5zmpzd0", defaultMessage: "Adding…" })}
                        onClick={() => void addRedirect(item)}
                      >
                        {/* i18n: Button on Search & AI's Backlinks tab: adds a permanent (301) redirect, which waits in Proof (the screen of changes waiting to be published; glossary term). Keep it short. */ intl.formatMessage({ id: "q9a893us", defaultMessage: "Add 301 → Proof" })}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="app-card seo-card-section">
        <header className="seo-card-section__head">
          <div>
            <h2 className="seo-card-section__title">{/* i18n: Heading on Search & AI's Backlinks tab: the other sites that link to this one most. */ intl.formatMessage({ id: "dpbv27ul", defaultMessage: "Top referring domains" })}</h2>
            <p className="seo-card-section__desc">
              {intl.formatMessage(
                // i18n: Under the top referring domains heading on Search & AI. {domain} is the site's domain, such as example.com.
                { id: "zh2bhgio", defaultMessage: "External domains linking to {domain}." },
                { domain: state.snapshot?.domain ?? "" },
              )}
            </p>
          </div>
        </header>
        {backlinks.topDomains.length === 0 ? (
          <p className="seo-card-section__empty">{/* i18n: Search & AI's Backlinks tab when the search data had no referring domains. A snapshot is the search data as fetched at one time. */ intl.formatMessage({ id: "ahqtnvj9", defaultMessage: "No referring domains returned in this snapshot." })}</p>
        ) : (
          <div className="seo-table-wrap">
            <table className="seo-table">
              <thead>
                <tr>
                  <th scope="col">{intl.formatMessage(COLUMN.domain)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.rank)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.backlinks)}</th>
                  <th scope="col">{intl.formatMessage(COLUMN.firstSeen)}</th>
                </tr>
              </thead>
              <tbody>
                {backlinks.topDomains.slice(0, 30).map((dom) => (
                  <tr key={dom.domain}>
                    <td className="g-mono seo-table__primary">{dom.domain}</td>
                    <td className="g-mono">{dom.rank ?? "—"}</td>
                    <td className="g-mono">{fmtNum(dom.backlinks)}</td>
                    <td className="g-faint">{dom.firstSeen ? dom.firstSeen.slice(0, 10) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** Live AI answer citations, at the top of the Site checks tab. */
export function AiCitationsCard({ siteId, state }: { siteId: string; state: SearchIntelligenceState | undefined }) {
  const intl = useIntl();
  if (!state || (!state.status.configured && !state.status.managed)) return null;
  const ai = state.snapshot?.aiCitations;

  return (
    <section className="app-card seo-card-section seo-citations-card">
      <header className="seo-card-section__head">
        <div>
          <h2 className="seo-card-section__title">{intl.formatMessage(AI_CITATIONS)}</h2>
          <p className="seo-card-section__desc">
            {intl.formatMessage(
              /* i18n: Under the AI answer citations heading on Search & AI. {chatgpt} is “ChatGPT” and {google} is
                 “Google” (names). AI Overviews is a Google feature: use the name Google shows in this language. */
              { id: "vs5nydom", defaultMessage: "Prompts in {chatgpt} and {google} AI Overviews where your domain or brand appears." },
              { chatgpt: CHATGPT, google: GOOGLE },
            )}
          </p>
        </div>
        {ai?.available ? (
          <Badge tone="accent">
            {intl.formatMessage(
              // i18n: Badge on Search & AI: how many AI answers cite the site. {count} is how many. Keep it short.
              { id: "kg5374e7", defaultMessage: "{count, plural, other {# citations}}" },
              { count: ai.items.length },
            )}
          </Badge>
        ) : null}
      </header>
      {!state.snapshot ? (
        <p className="seo-card-section__empty">{/* i18n: Search & AI's AI answer citations before search data was fetched. Overview is a tab on the same screen. */ intl.formatMessage({ id: "pmf7xizi", defaultMessage: "Fetch search data from Overview to check AI answer citations." })}</p>
      ) : !ai?.available ? (
        <p className="seo-card-section__empty">{ai?.note ?? /* i18n: Search & AI's AI answer citations when the search data account doesn't include them. */ intl.formatMessage({ id: "h7vd887w", defaultMessage: "AI answer citation tracking isn't enabled on this search data account." })}</p>
      ) : ai.items.length === 0 ? (
        <p className="seo-card-section__empty">
          {intl.formatMessage(
            // i18n: Search & AI's AI answer citations when none was found. {domain} is the site's domain, such as example.com.
            { id: "rjrv5jiv", defaultMessage: "No AI answer citations found for {domain} yet." },
            { domain: state.snapshot.domain },
          )}
        </p>
      ) : (
        <div className="seo-table-wrap">
          <table className="seo-table">
            <thead>
              <tr>
                <th scope="col">{intl.formatMessage(COLUMN.prompt)}</th>
                <th scope="col">{intl.formatMessage(COLUMN.platform)}</th>
                <th scope="col">{intl.formatMessage(COLUMN.citedPage)}</th>
                <th scope="col">{intl.formatMessage(COLUMN.brand)}</th>
              </tr>
            </thead>
            <tbody>
              {ai.items.map((item, index) => (
                <tr key={`${item.prompt}-${index}`}>
                  <td className="seo-table__primary">{item.prompt}</td>
                  <td>
                    <Badge tone="neutral">{item.platform}</Badge>
                  </td>
                  <td>
                    {item.entryPath ? (
                      <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(item.entryPath)}`}>
                        {item.entryTitle ?? item.entryPath}
                      </Link>
                    ) : item.urlPath ? (
                      <span className="g-mono g-faint">{item.urlPath}</span>
                    ) : (
                      <span className="g-faint">—</span>
                    )}
                  </td>
                  <td>
                    <Badge tone={item.mentionedBrand ? "success" : "neutral"}>
                      {item.mentionedBrand
                        ? /* i18n: Badge in Search & AI's AI answer citations: the answer named the site's brand. Keep it short. */ intl.formatMessage({ id: "clrlsj7h", defaultMessage: "Mentioned" })
                        : /* i18n: Badge in Search & AI's AI answer citations: the answer only linked the site as a source. Keep it short. */ intl.formatMessage({ id: "la0x8k0z", defaultMessage: "Source" })}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
