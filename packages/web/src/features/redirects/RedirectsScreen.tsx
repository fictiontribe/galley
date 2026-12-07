/**
 * /sites/:siteId/redirects — the site's redirects: the list (search, filter
 * by problem, edit in place, add one, delete with Undo), "Add many", "Try an
 * address", where they take effect on this site's host (and on Cloudflare
 * itself), and their health. Every change is a pending change for Proof.
 */
import { useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { useParams, useSearchParams } from "react-router-dom";
import type { Redirect, RedirectImportSource } from "@galley/core/redirects-info";
import { useTopBar } from "@/app/chrome";
import { useServerEvent } from "@/lib/events";
import { invalidate } from "@/lib/query";
import { Button, EmptyState, ErrorState, Input, Menu, PageHeader, Select, Skeleton } from "@/ui";
import { AddManyDialog } from "./AddManyDialog";
import { CloudflareDialog } from "./CloudflareDialog";
import { chooseHost, exportUrl, redirectKeys, saveList, useRedirects } from "./data";
import { HealthCard } from "./HealthCard";
import { RedirectEditor, RedirectTable, type Row } from "./RedirectTable";
import { TryAddress } from "./TryAddress";
import { WhereCard } from "./WhereCard";
import { detectedHost, importToOpen, issuesByRow, matchesSearch, problemFilters, waitingImports } from "./words";
import { useMaySiteSettings } from "@/lib/may";
import "./redirects.css";

const EMPTY: Redirect = { from: "", to: "", status: 301, source: "manual" };

export function RedirectsScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const query = useRedirects(siteId);
  const overview = query.data;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [many, setMany] = useState<{ open: boolean; start: RedirectImportSource | null }>({ open: false, start: null });
  const [cloudflare, setCloudflare] = useState(false);
  const [params, setParams] = useSearchParams();
  const wanted = params.get("add");
  // The host is saved in the site's settings, which not every role may change.
  const maySettings = useMaySiteSettings();

  // A link that asks for an import's list (the WordPress report's “Review redirects”) opens its review straight away, once.
  useEffect(() => {
    if (!wanted || !overview) return;
    const source = importToOpen(overview.imports, wanted);

    if (source) setMany({ open: true, start: source });
    setParams(
      (current) => {
        const next = new URLSearchParams(current);

        next.delete("add");
        return next;
      },
      { replace: true }
    );
  }, [wanted, overview, setParams]);

  useTopBar({ crumbs: [{ label: /* i18n: Top bar crumb of the Redirects screen. Redirects is a screen name. */ intl.formatMessage({ id: "p5y4l5e8", defaultMessage: "Redirects" }) }] });
  // The list or the host's file changed (here, in Proof, by the assistant, outside the app): read it again.
  useServerEvent("changes.updated", (event) => {
    if (event.siteId === siteId) invalidate(redirectKeys.all(siteId));
  });
  useServerEvent("site.updated", (event) => {
    if (event.siteId === siteId) invalidate(redirectKeys.all(siteId));
  });
  useServerEvent("job", (event) => {
    if (event.job.kind === "redirects" && event.job.siteId === siteId && event.job.state !== "running") invalidate(redirectKeys.all(siteId));
  });

  const rows: Row[] = useMemo(() => {
    if (!overview) return [];
    const byRow = issuesByRow(overview.issues);
    const out: Row[] = [];

    overview.redirects.forEach((redirect, index) => {
      if (!matchesSearch(redirect, search)) return;
      if (filter === "problems" && !byRow.has(index)) return;
      if (filter !== "all" && filter !== "problems" && !(byRow.get(index) ?? []).some((issue) => issue.code === filter)) return;
      out.push({ redirect, index });
    });
    return out;
  }, [overview, search, filter]);

  if (query.loading) {
    return (
      <div className="app-screen" aria-busy="true">
        <div className="app-screen__inner">
          <Skeleton width={220} height={32} />
          <Skeleton lines={8} style={{ marginBlockStart: 24 }} />
        </div>
      </div>
    );
  }
  if (!overview) {
    return (
      <div className="app-screen">
        <div className="app-screen__inner">
          <ErrorState
            // i18n: Redirects: error title when the list couldn't be loaded. The reason and a retry button follow.
            title={intl.formatMessage({ id: "cao9o25f", defaultMessage: "Couldn’t load the redirects" })}
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        </div>
      </div>
    );
  }

  const detected = maySettings ? detectedHost(overview) : null;
  const filters = problemFilters(overview.issues);
  const problemRows = issuesByRow(overview.issues).size;
  const save = (next: Redirect[], undo?: string) => saveList(siteId, overview, next, undo ? { undo: { label: undo, previous: overview.redirects } } : {});
  const remove = (index: number) => {
    const target = overview.redirects[index]!;

    setEditing(null);
    void save(
      overview.redirects.filter((_, at) => at !== index),
      // i18n: Redirects: toast title after a redirect was deleted, with Undo. {from} is its old address, such as /old-page/.
      intl.formatMessage({ id: "gi640t87", defaultMessage: "Removed the redirect from {from}" }, { from: target.from }),
    );
  };
  const update = async (index: number, redirect: Redirect) => {
    const ok = await save(overview.redirects.map((current, at) => (at === index ? redirect : current)));

    if (ok) setEditing(null);
    return Boolean(ok);
  };
  const add = async (redirect: Redirect) => {
    if (detected) await chooseHost(siteId, detected);
    const ok = await save(
      [...overview.redirects, redirect],
      // i18n: Redirects: toast title after a redirect was added, with Undo. {from} is its old address, such as /old-page/.
      intl.formatMessage({ id: "ij1z5qgb", defaultMessage: "Added a redirect from {from}" }, { from: redirect.from }),
    );

    if (ok) setAdding(false);
    return Boolean(ok);
  };
  const exportItems = [
    { id: "csv", label: /* i18n: Redirects, Download menu: the list as a spreadsheet. CSV is a file format. */ intl.formatMessage({ id: "qpyxckn4", defaultMessage: "Spreadsheet (CSV)" }) },
    { id: "redirects-file", label: /* i18n: Redirects, Download menu: the list as a _redirects file (a file name: keep it as it is). */ intl.formatMessage({ id: "r701p5qk", defaultMessage: "_redirects file" }) },
    // i18n-ignore: a product name and its file name
    { id: "vercel-json", label: "Vercel (vercel.json)" },
    { id: "cloudflare-csv", label: /* i18n: Redirects, Download menu: the list in the format Cloudflare's Bulk Redirects (a Cloudflare product name) imports. */ intl.formatMessage({ id: "y421cp4h", defaultMessage: "Cloudflare Bulk Redirects list" }) },
    { id: "nginx", label: /* i18n: Redirects, Download menu: the list as lines of nginx configuration. nginx is a product name. */ intl.formatMessage({ id: "aslawhhb", defaultMessage: "nginx configuration" }) },
    // i18n-ignore: a product name and its file name
    { id: "apache", label: "Apache (.htaccess)" },
  ] as const;

  return (
    <div className="app-screen">
      <div className="app-screen__inner redir-screen">
        <PageHeader
          // i18n: Redirects: the screen's title. Redirects is a screen name.
          title={intl.formatMessage({ id: "sdycdglw", defaultMessage: "Redirects" })}
          // i18n: Redirects: under the screen's title.
          description={intl.formatMessage({ id: "p922paq6", defaultMessage: "When a page moves, a redirect sends visitors and search engines from its old address to the new one." })}
          actions={
            <>
              {overview.redirects.length ? (
                <Menu
                  // i18n: Redirects: screen reader label of the menu of formats to download the list in.
                  label={intl.formatMessage({ id: "dn0ggme6", defaultMessage: "Download" })}
                  placement="bottom-end"
                  items={exportItems.map((item) => ({ id: item.id, label: item.label, icon: "download" as const, onSelect: () => window.open(exportUrl(siteId, item.id), "_blank", "noopener") }))}
                  trigger={(props) => (
                    <Button variant="secondary" icon="download" {...props}>
                      {/* i18n: Redirects: button that opens the menu of formats to download the list in. Short. */ intl.formatMessage({ id: "n4qgbciu", defaultMessage: "Download" })}
                    </Button>
                  )}
                />
              ) : null}
              {/* Empty, the empty state carries the actions. */}
              {overview.redirects.length ? (
                <Button variant="secondary" icon="plus" disabled={Boolean(overview.problem)} onClick={() => setMany({ open: true, start: null })}>
                  {/* i18n: Redirects: button that opens Add many, for pasting a list or dropping a file of redirects. Short. */ intl.formatMessage({ id: "ca6guznn", defaultMessage: "Add many" })}
                </Button>
              ) : null}
            </>
          }
        />
        {overview.problem ? (
          <ErrorState
            compact
            // i18n: Redirects: error title when the site's redirects file can't be read. The reason follows.
            title={intl.formatMessage({ id: "p7wglxdw", defaultMessage: "The redirects file can’t be read" })}
            message={overview.problem}
          />
        ) : null}
        <div className="redir-layout">
          <div className="redir-main">
            {overview.redirects.length === 0 && !adding ? (
              <div className="app-card redir-empty">
                <EmptyState
                  // i18n: Redirects: title of the screen before the first redirect.
                  title={intl.formatMessage({ id: "tc5mqp40", defaultMessage: "No redirects yet." })}
                  // i18n: Redirects: under “No redirects yet.”
                  body={intl.formatMessage({ id: "o2oyh73m", defaultMessage: "A redirect sends visitors from an old address to a new one, so old links and search results keep working after a page moves." })}
                  mark="pilcrow"
                  actions={
                    <>
                      <Button variant="secondary" onClick={() => setAdding(true)} disabled={Boolean(overview.problem)}>
                        {/* i18n: Redirects: button that adds one redirect. Short. */ intl.formatMessage({ id: "bw06ivgh", defaultMessage: "Add one" })}
                      </Button>
                      <Button variant="quiet" onClick={() => setMany({ open: true, start: null })} disabled={Boolean(overview.problem)}>
                        {/* i18n: Redirects: button that opens Add many, for pasting a list or dropping a file of redirects. Short. */ intl.formatMessage({ id: "ca6guznn", defaultMessage: "Add many" })}
                      </Button>
                    </>
                  }
                />
                {overview.imports.length ? (
                  <div className="redir-empty__offers">
                    {overview.imports.map((source) => (
                      <Button key={source.path} variant="quiet" icon="download" onClick={() => setMany({ open: true, start: source })}>
                        {/* i18n: Redirects, before the first redirect: a button that reads a list of redirects already in the site. {source} names it (such as “the WordPress import's redirects”); {count} is how many it has. */ intl.formatMessage(
                          { id: "vlmffyx7", defaultMessage: "Bring in {source} ({count, number})" },
                          // i18n-server-text: source.label is the server's English; the regex only lowers a leading "The". S gives the label a mid-sentence form.
                          { source: source.label.replace(/^The /, "the "), count: source.count },
                        )}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                {waitingImports(overview.imports)
                  .filter((source) => source.path.startsWith("wordpress-import/"))
                  .map((source) => (
                    <div key={source.path} className="app-card redir-offer" role="note">
                      <span>
                        {/* i18n: Redirects: above the list, when the WordPress import brought redirects not added yet. {source} names that list (“The WordPress import's redirects”); {count} is how many aren't in the list. */ intl.formatMessage(
                          { id: "kgayvre6", defaultMessage: "{source}: {count, plural, one {# isn’t} other {# aren’t}} in the list yet." },
                          { source: source.label, count: source.waiting ?? source.count },
                        )}
                      </span>
                      <Button size="sm" variant="secondary" icon="download" disabled={Boolean(overview.problem)} onClick={() => setMany({ open: true, start: source })}>
                        {/* i18n: Redirects: button that opens the imported redirects not added yet, to check and add them. Short. */ intl.formatMessage({ id: "lpyc4x9v", defaultMessage: "Review them" })}
                      </Button>
                    </div>
                  ))}
                <div className="redir-toolbar">
                  <Input
                    size="sm"
                    type="search"
                    value={search}
                    // i18n: Redirects: placeholder of the search box over the list.
                    placeholder={intl.formatMessage({ id: "t5lxyccr", defaultMessage: "Find an address or note" })}
                    // i18n: Redirects: screen reader label of the search box over the list.
                    aria-label={intl.formatMessage({ id: "b2ycqdil", defaultMessage: "Find a redirect" })}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  <Select
                    value={filter}
                    onChange={setFilter}
                    // i18n: Redirects: screen reader label of the menu that filters the list (All, With problems, a kind of problem).
                    aria-label={intl.formatMessage({ id: "clawkll1", defaultMessage: "Show" })}
                    options={[
                      { value: "all", label: /* i18n: Redirects: filter menu option: every redirect. {count} is how many. Short. */ intl.formatMessage({ id: "wnpxg09u", defaultMessage: "All ({count, number})" }, { count: overview.redirects.length }) },
                      ...(problemRows
                        ? [{ value: "problems", label: /* i18n: Redirects: filter menu option: redirects with any problem. {count} is how many. Short. */ intl.formatMessage({ id: "v2jgwhwr", defaultMessage: "With problems ({count, number})" }, { count: problemRows }) }]
                        : []),
                      ...filters.map((item) => ({
                        value: item.code,
                        label: /* i18n: Redirects: filter menu option for one kind of problem. {problem} is the kind (Go round in a circle, Lead nowhere…); {count} is how many redirects have it. */ intl.formatMessage(
                          { id: "e794xz5y", defaultMessage: "{problem} ({count, number})" },
                          { problem: item.label, count: item.count },
                        ),
                      })),
                    ]}
                  />
                  <span className="redir-toolbar__count g-faint">
                    {/* i18n: Redirects: beside the filter menu, how many redirects the list has. */ intl.formatMessage(
                      { id: "x1dochk7", defaultMessage: "{count, plural, one {# redirect} other {# redirects}}" },
                      { count: overview.redirects.length },
                    )}
                  </span>
                  <Button size="sm" variant="secondary" icon="plus" onClick={() => (setAdding(true), setEditing(null))} disabled={adding || Boolean(overview.problem)}>
                    {/* i18n: Redirects: button that adds one redirect. Short. */ intl.formatMessage({ id: "bw06ivgh", defaultMessage: "Add one" })}
                  </Button>
                </div>
                {adding ? (
                  <div className="app-card redir-adding">
                    <RedirectEditor
                      initial={EMPTY}
                      // i18n: Redirects: the button that saves a new redirect. Short.
                      saveLabel={intl.formatMessage({ id: "ps56rozt", defaultMessage: "Add" })}
                      onCancel={() => setAdding(false)}
                      onSave={add}
                    />
                  </div>
                ) : null}
                {rows.length ? (
                  <RedirectTable rows={rows} issues={overview.issues} total={overview.redirects.length} editing={editing} onEdit={setEditing} onSave={update} onDelete={remove} />
                ) : overview.redirects.length ? (
                  <EmptyState
                    compact
                    // i18n: Redirects: when no redirect matches the search or filter.
                    title={intl.formatMessage({ id: "mslx00vh", defaultMessage: "Nothing matches." })}
                    body={
                      search
                        ? /* i18n: Redirects: under “Nothing matches.” after a search. {search} is what the person typed. */ intl.formatMessage({ id: "fmc3rmbu", defaultMessage: "No redirect mentions “{search}”." }, { search })
                        : /* i18n: Redirects: under “Nothing matches.” when filtering by a kind of problem. */ intl.formatMessage({ id: "qjhbi6dh", defaultMessage: "No redirect has that problem." })
                    }
                    actions={
                      <Button variant="secondary" size="sm" onClick={() => (setSearch(""), setFilter("all"))}>
                        {/* i18n: Redirects: clears the search and the filter. Short. */ intl.formatMessage({ id: "hsrllezw", defaultMessage: "Show all" })}
                      </Button>
                    }
                  />
                ) : null}
                <p className="redir-order g-hint">
                  {/* i18n: Redirects: under the list, why it can't be reordered. A wildcard is an old address that covers everything under it (/blog/*). */ intl.formatMessage({
                    id: "z0uwlx2y",
                    defaultMessage: "Exact addresses come first and wildcards after, the most specific first — the order every host needs. The list keeps it by itself.",
                  })}
                </p>
              </>
            )}
          </div>
          <aside className="redir-aside" aria-label={/* i18n: Redirects: screen reader label of the side column (where the redirects take effect, Try an address, Health). */ intl.formatMessage({ id: "se5jphxq", defaultMessage: "Where redirects take effect" })}>
            <WhereCard siteId={siteId} overview={overview} detected={detected} onImport={(path) => setMany({ open: true, start: { path, label: path, count: 0 } })} onCloudflare={() => setCloudflare(true)} />
            {overview.redirects.length ? <TryAddress siteId={siteId} /> : null}
            <HealthCard siteId={siteId} overview={overview} />
          </aside>
        </div>
      </div>
      <AddManyDialog siteId={siteId} open={many.open} start={many.start} overview={overview} detected={detected} onClose={() => setMany({ open: false, start: null })} />
      {overview.cloudflare ? <CloudflareDialog siteId={siteId} open={cloudflare} onClose={() => setCloudflare(false)} overview={overview} /> : null}
    </div>
  );
}
