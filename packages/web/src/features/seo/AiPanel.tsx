import { useEffect, useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import type { AgentReadableReport, AgentView, CrawlerChoice, CrawlerReport, CrawlerStatus } from "@galley/core/seo/types";
import { agentFileTarget, PreviewTabLink } from "@/features/hosting/previewLinks";
import { api } from "@/lib/api";
import { message } from "@/lib/intl";
import { useMeta } from "@/lib/stores/meta";
import { useNameOf } from "@/lib/names";
import { useQuery } from "@/lib/query";
import { useSite } from "@/lib/stores/site";
import { usePreviewStatus } from "@/lib/stores/preview";
import { notify } from "@/lib/stores/toasts";
import { Button, Icon, SegmentedControl, Select, Skeleton } from "@/ui";
import { audienceChoice, AUDIENCE_OF, crawlerChangeWords, GOOGLE, rebaseChoices, type CrawlerAudience } from "./logic";
import { useMay, useMayBuild } from "@/lib/may";

/** Where the crawler choices would be, for someone whose role doesn't include changing robots.txt (part of the site's code). */
// i18n: Search & AI, under the AI crawler choices, for someone whose role may not change them (robots.txt is part of the site's code). Editor and owner are roles.
export const CRAWLERS_BY_OTHERS = message({ id: "gvbh7ntr", defaultMessage: "An editor or owner can change these rules." });

/** What each kind of crawler is for, under its name. */
const PURPOSE = {
  // i18n: Search & AI, under an AI crawler's name: it finds pages to show and link in an AI assistant's answers. Keep it short.
  search: message({ id: "dp3ar26w", defaultMessage: "Answers with links" }),
  // i18n: Search & AI, under an AI crawler's name: it collects pages to train AI models. Keep it short.
  training: message({ id: "dea1z3c0", defaultMessage: "Model training" }),
  // i18n: Search & AI, under an AI crawler's name: it visits a page when a person asks an AI assistant something. Keep it short.
  user: message({ id: "yvkru071", defaultMessage: "Fetches for a person" }),
  // i18n: Search & AI, under a crawler's name: it collects pages into a public archive of the web (Common Crawl), which AI companies train on. Keep it short.
  dataset: message({ id: "qgg4ezl1", defaultMessage: "Open archive" }),
} satisfies Record<CrawlerStatus["purpose"], unknown>;

function CrawlerRow({ crawler, value, editable, onChange }: { crawler: CrawlerStatus; value: CrawlerChoice; editable: boolean; onChange: (next: CrawlerChoice) => void }) {
  const intl = useIntl();
  const choices = [
    { value: "allow" as const, label: /* i18n: Search & AI, one side of a switch beside an AI crawler: let it read the site. Keep it short. */ intl.formatMessage({ id: "lufywjw3", defaultMessage: "Allow" }) },
    { value: "block" as const, label: /* i18n: Search & AI, one side of a switch beside an AI crawler: keep it from reading the site. Keep it short. */ intl.formatMessage({ id: "iovo1fxz", defaultMessage: "Block" }) },
  ];

  return (
    <li className="seo-crawler">
      <div className="seo-crawler__control">
        <span className="seo-crawler__name">
          {crawler.label}
          <span className="seo-crawler__purpose">{intl.formatMessage(PURPOSE[crawler.purpose])}</span>
        </span>
        {editable ? (
          <SegmentedControl label={`${crawler.label}`} options={choices} value={value} onChange={onChange} />
        ) : (
          <span className="seo-crawler__state" data-allowed={value === "allow"}>
            {value === "allow"
              ? /* i18n: Search & AI, beside an AI crawler someone may not change: it may read the site. Keep it short. */ intl.formatMessage({ id: "czo8dga3", defaultMessage: "Allowed" })
              : /* i18n: Search & AI, beside an AI crawler someone may not change: it may not read the site. Keep it short. */ intl.formatMessage({ id: "lf7r10or", defaultMessage: "Blocked" })}
          </span>
        )}
      </div>
      <details className="seo-crawler__more">
        <summary>
          {intl.formatMessage(
            // i18n: Search & AI, a disclosure under an AI crawler that opens what it does. {token} is the crawler's name in robots.txt, such as GPTBot, shown in code type.
            { id: "uyphlxjg", defaultMessage: "What it does · <code>{token}</code>" },
            { token: crawler.token, code: (chunks) => <span className="g-mono">{chunks}</span> },
          )}
        </summary>
        <p className="seo-crawler__what">{crawler.what}</p>
        <p className="seo-crawler__if">
          {intl.formatMessage(
            /* i18n: Search & AI, under an AI crawler: what blocking it does, then a link to the company's own page
               about its crawlers. {consequence} is a sentence from that page (in English); {vendor} is the
               company's name as it writes it, such as OpenAI or Anthropic. */
            { id: "ujacc85i", defaultMessage: "If blocked: {consequence} <link>{vendor}’s page</link>" },
            {
              consequence: crawler.ifBlocked,
              vendor: crawler.vendor,
              link: (chunks) => (
                <a href={crawler.source.url} target="_blank" rel="noreferrer" className="g-link">
                  {chunks}
                  <Icon name="external" size={12} />
                </a>
              ),
            },
          )}
        </p>
        {crawler.caveat ? <p className="seo-crawler__caveat">{crawler.caveat}</p> : null}
      </details>
    </li>
  );
}

const AUDIENCES = [
  { id: "assistants", label: /* i18n: Search & AI, a checkbox over the AI crawlers: whether AI assistants (ChatGPT, Claude, Perplexity…) may find and quote the site in their answers. */ message({ id: "ifk5id4z", defaultMessage: "AI assistants may find and quote the site" }) },
  { id: "training", label: /* i18n: Search & AI, a checkbox over the AI crawlers: whether AI companies may train their models on the site. */ message({ id: "u22yzvjm", defaultMessage: "AI companies may train on it" }) },
] as const satisfies ReadonlyArray<{ id: CrawlerAudience; label: unknown }>;

/** One of the two choices. A mix of allowed and blocked crawlers shows as mixed (indeterminate), never as on or off. */
function AudienceChoice({ label, choice, editable, onChange }: { label: string; choice: ReturnType<typeof audienceChoice>; editable: boolean; onChange: (next: CrawlerChoice) => void }) {
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (box.current) box.current.indeterminate = choice.state === "mixed";
  }, [choice.state]);
  return (
    <label className="app-check">
      <input ref={box} type="checkbox" className="app-check__box" checked={choice.state === "allow"} disabled={!editable} onChange={(event) => onChange(event.target.checked ? "allow" : "block")} />
      <span className="app-check__text">
        <span>{label}</span>
        {choice.note ? <span className="g-hint">{choice.note}</span> : null}
      </span>
    </label>
  );
}

/** The AI-crawler policy as two choices, with a choice per crawler behind them, when the rules are a file the app may change. */
export function CrawlerPanel({ siteId, report, onSaved }: { siteId: string; report: CrawlerReport; onSaved: (next: CrawlerReport) => void }) {
  const initial = useMemo(() => Object.fromEntries(report.crawlers.map((c) => [c.token, c.allowed ? "allow" : "block"])) as Record<string, CrawlerChoice>, [report]);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const intl = useIntl();
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");
  const mayBuild = useMayBuild();
  // The kit's data file is content; a robots.txt file is the site's code (build mode).
  const editable = report.editable && (report.where.kind === "kit" || mayBuild);
  const changed = Object.keys(draft).filter((token) => draft[token] !== initial[token]);
  const vendors = [...new Set(report.crawlers.map((c) => c.vendor))];
  const choose = (audience: CrawlerAudience, to: CrawlerChoice) =>
    setDraft({ ...draft, ...Object.fromEntries(report.crawlers.filter((c) => AUDIENCE_OF[c.purpose] === audience).map((c) => [c.token, to])) });
  const pending = crawlerChangeWords(report.crawlers.filter((c) => changed.includes(c.token)).map((c) => ({ label: c.label, to: draft[c.token] ?? "allow" })));

  // A fresh report (the audit reruns after every change) keeps the choices waiting to be confirmed.
  const seen = useRef(initial);
  useEffect(() => {
    if (seen.current === initial) return;
    const before = seen.current;
    seen.current = initial;
    setDraft((current) => rebaseChoices(current, before, initial));
  }, [initial]);
  const save = async () => {
    setSaving(true);
    try {
      const next = await api("PUT /api/sites/:siteId/visibility/crawlers", { params: { siteId }, body: { choices: Object.fromEntries(changed.map((token) => [token, draft[token]!])) } });

      onSaved(next);
      const publisher = mayPublish ? "you" : "other";
      notify({
        tone: "success",
        // i18n: Toast title after the AI crawler choices were saved (Search & AI).
        title: intl.formatMessage({ id: "eqp7d5lf", defaultMessage: "Crawler rules changed" }),
        body:
          report.where.kind === "kit"
            ? intl.formatMessage(
                /* i18n: Toast after the AI crawler choices were saved, on a site whose site kit writes robots.txt.
                   {publisher} is “you” for someone who may publish, else “other” (only an editor or owner, roles,
                   may publish). Proof is the screen of changes waiting to be published. Glossary term. */
                { id: "q1ru9zyn", defaultMessage: "The change to the crawler choices is waiting in Proof. The site writes them into robots.txt once {publisher, select, you {you publish} other {an editor or owner publishes}}." },
                { publisher },
              )
            : intl.formatMessage(
                /* i18n: Toast after the AI crawler choices were saved into the site's robots.txt file. {publisher} is
                   “you” for someone who may publish, else “other” (only an editor or owner, roles, may publish).
                   Proof is the screen of changes waiting to be published. Glossary term. */
                { id: "u88shhm1", defaultMessage: "The new robots.txt is waiting in Proof. Crawlers see it once {publisher, select, you {you publish} other {an editor or owner publishes}}." },
                { publisher },
              ),
      });
    } catch (error) {
      notify({
        tone: "danger",
        // i18n: Toast title when the AI crawler choices couldn't be saved (Search & AI). The toast's text is the error, from the server.
        title: intl.formatMessage({ id: "p0yo9d7l", defaultMessage: "Couldn’t change the crawler rules" }),
        body: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="app-card seo-panel seo-panel--crawlers" aria-labelledby="seo-crawlers-title">
      <header className="seo-panel__head">
        <h3 id="seo-crawlers-title" className="seo-panel__title">
          {/* i18n: Heading of the AI crawlers panel on Search & AI: bots that read the site for AI companies. */ intl.formatMessage({ id: "s6inwrbh", defaultMessage: "AI crawlers" })}
        </h3>
        <p className="seo-panel__lede">{/* i18n: Under the AI crawlers heading on Search & AI. */ intl.formatMessage({ id: "oj8r4146", defaultMessage: "Following these rules is up to each crawler: reputable ones say they do." })}</p>
      </header>
      {report.readable ? (
        <>
          <div className="seo-choices">
            {AUDIENCES.map((audience) => (
              <AudienceChoice key={audience.id} label={intl.formatMessage(audience.label)} choice={audienceChoice(report.crawlers, draft, audience.id)} editable={editable} onChange={(to) => choose(audience.id, to)} />
            ))}
          </div>
          <details className="app-details seo-crawlers-each">
            <summary>
              {editable
                ? /* i18n: Search & AI, a disclosure under the two AI crawler choices that opens one switch per crawler. */ intl.formatMessage({ id: "x9pk837t", defaultMessage: "Choose crawler by crawler" })
                : /* i18n: Search & AI, a disclosure under the two AI crawler choices that opens each crawler's state, for someone who may not change them. */ intl.formatMessage({ id: "qghn9qer", defaultMessage: "Crawler by crawler" })}
            </summary>
            {vendors.map((vendor) => (
              <div key={vendor} className="seo-crawlers">
                <h4 className="seo-crawlers__vendor">{vendor}</h4>
                <ul className="seo-crawlers__list">
                  {report.crawlers
                    .filter((c) => c.vendor === vendor)
                    .map((crawler) => (
                      <CrawlerRow key={crawler.token} crawler={crawler} value={draft[crawler.token] ?? "allow"} editable={editable} onChange={(next) => setDraft({ ...draft, [crawler.token]: next })} />
                    ))}
                </ul>
              </div>
            ))}
          </details>
        </>
      ) : report.summary[0] ? (
        <p className="seo-panel__note">{report.summary[0]}</p>
      ) : null}
      {report.editNote ? <p className="seo-panel__note">{report.editNote}</p> : null}
      {report.editable && !editable ? <p className="seo-panel__note">{intl.formatMessage(CRAWLERS_BY_OTHERS)}</p> : null}
      {editable && pending ? (
        // Stays in view at the foot of the screen while choices are waiting, so the confirm step is next to the switch just used.
        <div className="seo-savebar" role="region" aria-label={/* i18n: Screen reader label of the bar of AI crawler choices not yet saved (Search & AI). */ intl.formatMessage({ id: "ysf31yfu", defaultMessage: "Unsaved crawler choices" })}>
          <p className="seo-savebar__text" role="status">
            <b>{pending.title}</b> {pending.detail}
          </p>
          <div className="seo-savebar__actions">
            <Button variant="secondary" size="sm" onClick={() => setDraft(initial)}>
              {/* i18n: Button on the bar of AI crawler choices not yet saved (Search & AI): drops them. */ intl.formatMessage({ id: "u28ah613", defaultMessage: "Keep as it is" })}
            </Button>
            <Button variant="secondary" size="sm" busy={saving} busyLabel={/* i18n: The save button of the AI crawler choices while they are saved (Search & AI). */ intl.formatMessage({ id: "cmr988sn", defaultMessage: "Saving…" })} onClick={() => void save()}>
              {pending.confirm}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** The site kit's markdown address for a page: /about/ → /about.md, the home page → /index.md. */
function twinOf(path: string): string {
  return path === "/" ? "/index.md" : `${path.replace(/\/$/, "")}.md`;
}

/** Whether an agent-readable version is served, and what an agent receives for one page. */
export function AgentPanel({ siteId, report }: { siteId: string; report: AgentReadableReport }) {
  const all = useSite((s) => s.detail?.model.collections);
  const collections = useMemo(() => (all ?? []).filter((c) => c.kind === "entries" && c.url), [all]);
  const lists = useQuery(["site", siteId, "visibility", "pages", collections.map((c) => c.id).join(",")], async () => {
    const all = await Promise.all(collections.slice(0, 4).map((c) => api("GET /api/sites/:siteId/entries", { params: { siteId }, query: { collection: c.id, limit: 40, sort: "title" } })));

    return all.flatMap((list) => list.items).filter((item) => item.url);
  }, { enabled: collections.length > 0 });
  const intl = useIntl();
  const name = useNameOf();
  const options = useMemo(() => (lists.data ?? []).map((item) => ({ value: item.url!, label: `${name(item)} · ${item.url}` })), [lists.data, name]);
  const [url, setUrl] = useState("/");
  const previewUrl = usePreviewStatus(siteId)?.url ?? null;
  // On a hosted install the preview opens through its entry (features/hosting/previewLinks.tsx).
  const meta = useMeta((s) => s.meta);
  const published = report.kit
    ? [
        report.kit.markdownTwins ? /* i18n: Search & AI, an item in the list of what the site publishes for AI agents (“This site publishes …”): a markdown copy of each page. */ intl.formatMessage({ id: "xrlsxzm6", defaultMessage: "a markdown version of every page" }) : null,
        // i18n-ignore: a file name.
        report.kit.llmsTxt ? "llms.txt" : null,
        report.kit.llmsFullTxt ? /* i18n: Search & AI, an item in the list of what the site publishes for AI agents (“This site publishes …”). llms-full.txt is a file name. */ intl.formatMessage({ id: "hncxj8xc", defaultMessage: "llms-full.txt (the whole site in one file)" }) : null,
        report.kit.agentPage ? /* i18n: Search & AI, an item in the list of what the site publishes for AI agents (“This site publishes …”). agent.md is a file name. */ intl.formatMessage({ id: "rj17sstf", defaultMessage: "agent.md (a short guide for agents)" }) : null,
      ].filter((part): part is string => part !== null)
    : [];
  const [view, setView] = useState<AgentView | null>(null);
  const [loading, setLoading] = useState(false);
  const show = async () => {
    setLoading(true);
    try {
      setView(await api("GET /api/sites/:siteId/visibility/agent-view", { params: { siteId }, query: { url } }));
    } catch (error) {
      notify({
        tone: "danger",
        // i18n: Toast title when the page an AI agent would read couldn't be fetched (Search & AI). The toast's text is the error, from the server.
        title: intl.formatMessage({ id: "bla9yglp", defaultMessage: "Couldn’t read that page" }),
        body: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="app-card seo-panel" aria-labelledby="seo-agent-title">
      <header className="seo-panel__head">
        <h3 id="seo-agent-title" className="seo-panel__title">
          {/* i18n: Heading of the Search & AI panel that shows what an AI agent receives when it reads one of the site's pages. */ intl.formatMessage({ id: "r86e3d0a", defaultMessage: "What an AI agent reads" })}
        </h3>
        {/* On a kit site the note below says what is published; the lede keeps only what was found served. */}
        <p className="seo-panel__lede">{report.kit ? (report.summary.split(`${report.kit.file}. `)[1] ?? report.summary) : report.summary}</p>
      </header>
      {report.kit ? (
        <p className="seo-panel__note">
          {published.length
            ? intl.formatMessage(
                /* i18n: Search & AI, what the site kit is set to publish for AI agents. {files} is a comma list of
                   what it publishes, such as “llms.txt, agent.md (a short guide for agents)”; {file} is the site's
                   settings file, shown in code type. */
                { id: "c9eurkpo", defaultMessage: "This site publishes {files}, set in <code>{file}</code>." },
                { files: intl.formatList(published, { style: "narrow" }), file: report.kit.file, code: (chunks) => <span className="g-mono">{chunks}</span> },
              )
            : intl.formatMessage(
                // i18n: Search & AI, when the site kit is set to publish nothing for AI agents. {file} is the site's settings file, shown in code type.
                { id: "oas2ak0o", defaultMessage: "This site is set to publish no agent-readable version, in <code>{file}</code>." },
                { file: report.kit.file, code: (chunks) => <span className="g-mono">{chunks}</span> },
              )}{" "}
          {previewUrl
            ? intl.formatMessage(
                /* i18n: Search & AI, links that open what the site publishes for AI agents in the running preview:
                   the llms.txt file (a file name), and the markdown copy of the page chosen below. */
                { id: "uwyuvi2s", defaultMessage: "In the preview: <llms>llms.txt</llms> · <twin>this page’s markdown version</twin>" },
                {
                  llms: (chunks) => (
                    <PreviewTabLink siteId={siteId} target={agentFileTarget(meta, previewUrl, "/llms.txt")} className="g-link" entryClassName="app-link-button">
                      {chunks}
                      <Icon name="external" size={12} />
                    </PreviewTabLink>
                  ),
                  twin: (chunks) => (
                    <PreviewTabLink siteId={siteId} target={agentFileTarget(meta, previewUrl, twinOf(url))} className="g-link" entryClassName="app-link-button">
                      {chunks}
                      <Icon name="external" size={12} />
                    </PreviewTabLink>
                  ),
                },
              )
            : /* i18n: Search & AI, after what the site publishes for AI agents, when no preview runs to open those files in. */ intl.formatMessage({ id: "dvyczbsg", defaultMessage: "Start the preview to open them." })}
        </p>
      ) : null}
      <p className="seo-panel__small">
        {report.kit ? "" : `${/* i18n: Search & AI, explaining agent-readable versions on a site without the site kit. llms.txt is a file name. */ intl.formatMessage({ id: "rtawd9b8", defaultMessage: "An agent-readable version is an llms.txt file and a plain-text copy of each page." })} `}
        {intl.formatMessage(
          // i18n: Search & AI, about agent-readable versions (llms.txt and markdown copies of pages). {google} is “Google”, the company.
          { id: "v82ltbbd", defaultMessage: "{google} says its search doesn’t use them, and so far there is little evidence that other AI systems read them. Offering one is a choice, not a requirement." },
          { google: GOOGLE },
        )}{" "}
        <a className="g-link" href="https://llmstxt.org/" target="_blank" rel="noreferrer">
          {/* i18n: Search & AI, link to the llms.txt proposal (the document that describes it). */ intl.formatMessage({ id: "vb85pc3s", defaultMessage: "The proposal" })}
          <Icon name="external" size={12} />
        </a>
      </p>
      <div className="seo-agent__pick">
        {options.length ? (
          <Select
            aria-label={/* i18n: Screen reader label of the menu of pages, in the Search & AI panel that shows what an AI agent reads. */ intl.formatMessage({ id: "c9ryc1km", defaultMessage: "Page to read" })}
            value={url}
            onChange={setUrl}
            options={[{ value: "/", label: `${/* i18n: The site's first page, at “/”, in a menu of pages. Glossary term. */ intl.formatMessage({ id: "xuna67bl", defaultMessage: "Home page" })} · /` }, ...options.filter((o) => o.value !== "/")]}
          />
        ) : (
          <Skeleton height={32} />
        )}
        <Button variant="secondary" size="sm" icon="eye" busy={loading} busyLabel={/* i18n: The Show button while it reads the page (Search & AI). */ intl.formatMessage({ id: "r9bqtyra", defaultMessage: "Reading…" })} onClick={() => void show()}>
          {/* i18n: Button in the Search & AI panel: shows what an AI agent receives for the chosen page. */ intl.formatMessage({ id: "zfxou2h5", defaultMessage: "Show" })}
        </Button>
      </div>
      {view ? (
        <div className="seo-agent__view">
          <p className="seo-panel__small">
            {view.kind === "markdown"
              ? /* i18n: Search & AI, over what an AI agent receives for a page. {from} is the address it was read from. */ intl.formatMessage({ id: "feluzv7j", defaultMessage: "The page’s own markdown version: {from}." }, { from: view.from })
              : view.kind === "text"
                ? /* i18n: Search & AI, over what an AI agent receives for a page that has no markdown version. {from} is the address it was read from. */ intl.formatMessage({ id: "j49mierk", defaultMessage: "No markdown version, so this is the page’s text as sent, before any script runs — {from}." }, { from: view.from })
                : /* i18n: Search & AI, over what an AI agent receives for a page. {from} is where it was read (a file or an address). */ intl.formatMessage({ id: "lv1czh24", defaultMessage: "Read from {from}." }, { from: view.from })}
          </p>
          <pre className="seo-agent__text" tabIndex={0} aria-label={/* i18n: Screen reader label of the text an AI agent receives for a page (Search & AI). */ intl.formatMessage({ id: "js39t0mj", defaultMessage: "What an agent receives" })}>
            {view.text || /* i18n: Search & AI, in place of what an AI agent receives for a page, when it is empty. */ intl.formatMessage({ id: "lq12av83", defaultMessage: "(nothing)" })}
            {view.truncated ? "\n…" : ""}
          </pre>
        </div>
      ) : null}
    </section>
  );
}
