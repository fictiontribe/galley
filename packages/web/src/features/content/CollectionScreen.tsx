import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useIntl } from "react-intl";
import type { ChangeStatus, Collection, EntryQuery, EntrySummary } from "@galley/core/types";
import type { PostPendingView } from "@galley/core/workflow/types";
import "@/styles/content.css";
import { useTopBar } from "@/app/chrome";
import { api, errorShape } from "@/lib/api";
import { collectionNouns } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { invalidate, useQuery } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { usePreviewStatus } from "@/lib/stores/preview";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Icon, Input, PageHeader, SegmentedControl, Select, Skeleton } from "@/ui";
import { EntryRows, PAGE_SIZE } from "./collection/EntryRows";
import { collectionSiteTarget, openPreviewTarget } from "@/features/hosting/previewLinks";
import { needsEntry } from "@/features/preview/entry";
import { useMeta } from "@/lib/stores/meta";
import { NewEntryDialog } from "./collection/NewEntryDialog";
import { useMay } from "@/lib/may";
import { collectionTools } from "./collection/tools";

type StatusFilter = "all" | Exclude<ChangeStatus, "deleted">;
type Sort = "default" | "title" | "date" | "modified";

const SEARCH_DELAY_MS = 250;

const STATUS: Array<{ value: StatusFilter; label: Descriptor }> = [
  { value: "all", label: /* i18n: Filter option above a collection's list of entries: every entry. Short. */ message({ id: "eh0z1f7z", defaultMessage: "All" }) },
  { value: "modified", label: /* i18n: Filter option above a collection's list of entries: entries changed since the last publish. Short. */ message({ id: "aoiw6sv9", defaultMessage: "Edited" }) },
  { value: "added", label: /* i18n: Filter option above a collection's list of entries: entries added since the last publish. Short. */ message({ id: "mvtwjnqp", defaultMessage: "New" }) },
  { value: "clean", label: /* i18n: Filter option above a collection's list of entries: entries not changed since the last publish. Short. */ message({ id: "i9vky5xm", defaultMessage: "Unchanged" }) },
];

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

function sortOptions(collection: Collection, hasHome: boolean): Array<{ value: Sort; label: Descriptor }> {
  return [
    ...(hasHome ? [{ value: "default" as const, label: /* i18n: Sort choice placing the homepage above the other pages, which follow alphabetically. */ message({ id: "e9krrlur", defaultMessage: "Home first" }) }] : []),
    ...(collection.dateField ? [{ value: "date" as const, label: /* i18n: Sort choice for a collection's list of entries: by their date, newest first. */ message({ id: "hpv3pe93", defaultMessage: "Newest first" }) }] : []),
    { value: "title", label: /* i18n: Sort choice for a collection's list of entries: by title, alphabetically. */ message({ id: "cjgbncd5", defaultMessage: "Title A–Z" }) },
    { value: "modified", label: /* i18n: Sort choice for a collection's list of entries: the last changed first. */ message({ id: "ij4nzvbm", defaultMessage: "Recently changed" }) },
  ];
}

const NO_POSTS: PostPendingView[] = [];

/** This collection's deletions waiting to be published, marked deleted: each opens on its own screen, as what is live, to publish or discard. */
function DeletedEntries({ siteId, collection }: { siteId: string; collection: Collection }) {
  const intl = useIntl();
  const posts = useChanges((s) => s.pending?.posts ?? NO_POSTS);
  const deleted = posts.filter((post) => post.file.kind === "waiting" && post.file.change.status === "deleted" && post.file.change.collection === collection.id);
  if (deleted.length === 0) return null;
  // i18n: Heading over a collection's entries that are deleted but not published yet. {many} is what many entries are called, from the site's config, such as “posts”.
  const label = intl.formatMessage({ id: "waev8rx2", defaultMessage: "Deleted {many}, not published yet" }, { many: collectionNouns(collection).many });
  return (
    <section className="app-card app-collection__deleted" aria-label={label}>
      <h2 className="g-eyebrow app-collection__deleted-title">{label}</h2>
      <ul className="app-collection__deleted-list">
        {deleted.map((post) => (
          <li key={post.entry} className="app-collection__deleted-item">
            <Badge tone="delete">{/* i18n: Chip on a deleted entry in a collection's list, until the deletion is published. Short. */ intl.formatMessage({ id: "htt1uqkf", defaultMessage: "Deleted" })}</Badge>
            <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(post.entry)}`}>
              {post.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CollectionList({ siteId, collection }: { siteId: string; collection: Collection }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const media = useSite((s) => s.detail?.model.media ?? null);
  const production = useSite((s) => s.detail?.model.urls.production ?? s.detail?.model.urls.staging ?? null);
  const preview = usePreviewStatus(siteId);
  const publisher = useMay()("POST /api/sites/:siteId/publish") ? "you" : "other";
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), SEARCH_DELAY_MS);
  const [sort, setSort] = useState<Sort>(collection.dateField ? "date" : "default");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<EntrySummary | null>(null);

  const query = useMemo<EntryQuery>(
    () => ({ ...(sort === "default" ? {} : { sort }), ...(search ? { search } : {}), ...(status !== "all" ? { status } : {}) }),
    [sort, search, status],
  );
  const queryKey = useMemo(() => [...keys.entries(siteId, collection.id), JSON.stringify(query)] as const, [siteId, collection.id, query]);
  const fetchPage = useCallback(
    (offset: number, limit: number) => api("GET /api/sites/:siteId/entries", { params: { siteId }, query: { collection: collection.id, ...query, offset, limit } }),
    [siteId, collection.id, query],
  );
  const first = useQuery([...queryKey, 0], () => fetchPage(0, PAGE_SIZE));
  const everything = useQuery([...keys.entries(siteId, collection.id), "total"], () => api("GET /api/sites/:siteId/entries", { params: { siteId }, query: { collection: collection.id, limit: 1 } }));
  const hasHome = !collection.dateField && everything.data?.items[0]?.url === "/";
  const total = first.data?.total ?? 0;
  const filtered = Boolean(search) || status !== "all";
  const changed = useChanges((s) => Boolean(s.changes?.files.some((file) => file.collection === collection.id && file.status !== "deleted")));
  const tools = collectionTools({ total: everything.data?.total ?? 0, changed, filtering: status !== "all" || typed !== "" });

  const siteUrl = useCallback(
    (path: string) => {
      const base = preview?.state === "ready" && preview.url ? preview.url : production;
      return base ? new URL(path, base).toString() : null;
    },
    [preview?.state, preview?.url, production],
  );
  // A hosted install's preview answers only a browser let in through its entry: the row opens it that way.
  const meta = useMeta((s) => s.meta);
  const openSite = useMemo(() => {
    if (!needsEntry(meta)) return undefined;
    return (path: string) => {
      const target = collectionSiteTarget(meta, preview?.state === "ready" && preview.url ? preview.url : null, production, path);
      if (target) openPreviewTarget(siteId, target);
    };
  }, [meta, siteId, preview?.state, preview?.url, production]);

  // An author column appears when the entries carry one.
  const hasAuthor = Boolean(first.data?.items.some((entry) => entry.author));
  const columns = useMemo(() => ({ thumb: Boolean(collection.imageField), author: hasAuthor, date: Boolean(collection.dateField) }), [collection, hasAuthor]);
  const cols = [columns.thumb ? "48px" : "", "minmax(0, 1fr)", columns.author ? "minmax(0, 160px)" : "", columns.date ? "112px" : "", "auto", "28px"].filter(Boolean).join(" ");
  const noun = collection.label.toLowerCase();
  const nouns = collectionNouns(collection);

  const remove = async () => {
    if (!deleting) return;
    const target = deleting;
    await api("DELETE /api/sites/:siteId/entry", { params: { siteId }, query: { path: target.path } });
    invalidate(keys.entries(siteId, collection.id));
    notify({
      tone: "neutral",
      // i18n: Toast title after deleting an entry from a collection's list. {title} is the entry's title.
      title: intl.formatMessage({ id: "pkm3inxw", defaultMessage: "{title} deleted" }, { title: target.title }),
      body: intl.formatMessage(
        /* i18n: Toast body after deleting an entry. Undo is the toast's button. {publisher} is you when the person
           may publish, other when an editor or owner (roles) has to. */
        { id: "b1f0p7xy", defaultMessage: "It leaves the site when {publisher, select, you {you publish} other {an editor or owner publishes}}. Until then, Undo brings it back." },
        { publisher },
      ),
      action: {
        // i18n: Toast button that brings back an entry just deleted. Short.
        label: intl.formatMessage({ id: "qgjf9ski", defaultMessage: "Undo" }),
        onClick: () =>
          void useChanges
            .getState()
            .discard([target.path])
            .then(() => invalidate(keys.entries(siteId, collection.id)))
            .catch((error: unknown) => notify({ tone: "danger", title: /* i18n: Toast title when Undo couldn't bring back a deleted entry; the server's reason follows. */ intl.formatMessage({ id: "pt5uef5w", defaultMessage: "Couldn’t bring it back" }), body: errorShape(error).message })),
      },
    });
  };

  let body;
  if (first.loading) {
    body = (
      <div className="app-rows" aria-busy="true" style={{ ["--row-cols" as string]: cols }}>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className="app-row app-row--skeleton" style={{ top: index * 52 }}>
            {columns.thumb ? <Skeleton width={48} height={36} /> : null}
            <Skeleton width={`${70 - index * 6}%`} height={13} />
            {columns.date ? <Skeleton width={72} height={11} /> : null}
            <span />
            <span />
          </div>
        ))}
      </div>
    );
  } else if (first.status === "error" && !first.data) {
    body = (
      <ErrorState
        // i18n: Error title when a collection's entries can't be loaded. {noun} is the collection's name in lower case, from the site's config, such as “posts”.
        title={intl.formatMessage({ id: "telsf0fb", defaultMessage: "Couldn’t load {noun}" }, { noun })}
        error={first.error}
        onRetry={() => void first.refetch()}
      />
    );
  } else if (total === 0 && !filtered) {
    body = (
      <div className="app-card">
        <EmptyState
          // i18n: Heading of an empty collection. {noun} is the collection's name in lower case, from the site's config, such as “posts”.
          title={intl.formatMessage({ id: "b26u0o2s", defaultMessage: "No {noun} yet." }, { noun })}
          body={
            collection.url
              ? /* i18n: Under “No … yet.” for a collection whose entries are pages on the site. {label} is the collection's name, from the site's config, such as “Posts”. */ intl.formatMessage({ id: "z918wr2p", defaultMessage: "{label} you add show up here and on the site." }, { label: collection.label })
              : /* i18n: Under “No … yet.” for a collection whose entries aren't pages of their own. {label} is the collection's name, from the site's config, such as “Authors”. */ intl.formatMessage({ id: "ddo4tyur", defaultMessage: "{label} you add show up here." }, { label: collection.label })
          }
          actions={
            collection.create ? (
              <Button variant="secondary" icon="plus" onClick={() => setCreating(true)}>
                {/* i18n: Button that adds an entry to a collection. {one} is what one entry is called, from the site's config, such as “post”. Short. */ intl.formatMessage({ id: "mmc4ft2d", defaultMessage: "New {one}" }, { one: collection.singular })}
              </Button>
            ) : null
          }
        />
      </div>
    );
  } else if (total === 0) {
    body = (
      <EmptyState
        className="app-rows__empty"
        compact
        title={
          search
            ? /* i18n: When a search of a collection finds nothing. {noun} is the collection's name in lower case, from the site's config, such as “posts”; {search} is what the person typed. */ intl.formatMessage({ id: "giqnvtar", defaultMessage: "No {noun} mention “{search}”." }, { noun, search })
            : intl.formatMessage(
                /* i18n: When a collection's Edited, New or Unchanged filter shows nothing. {noun} is the collection's name in lower case,
                   from the site's config, such as “posts”; {status} is the filter: modified (Edited), added (New), clean (Unchanged). */
                { id: "r6lupp4x", defaultMessage: "{status, select, modified {No {noun} are edited.} added {No {noun} are new.} other {No {noun} are unchanged.}}" },
                { noun, status },
              )
        }
        body={
          search
            ? /* i18n: Under “No … mention …”, when a search of a collection finds nothing. */ intl.formatMessage({ id: "moe8yvbc", defaultMessage: "Try a shorter word, or clear the search." })
            : /* i18n: Under “No … are edited.” (or new, unchanged), when a collection's filter shows nothing. Show all is the button below. */ intl.formatMessage({ id: "gqmx6apb", defaultMessage: "Show all of them instead." })
        }
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              setTyped("");
              setStatus("all");
            }}
          >
            {/* i18n: Button that clears a collection's search and filter. Short. */ intl.formatMessage({ id: "ig9il7ps", defaultMessage: "Show all" })}
          </Button>
        }
      />
    );
  } else {
    body = (
      <div className="app-rows__frame" style={{ ["--row-cols" as string]: cols }}>
        <EntryRows siteId={siteId} queryKey={queryKey} fetchPage={fetchPage} total={total} columns={columns} media={media} label={collection.label} onDelete={setDeleting} siteUrl={siteUrl} openSite={openSite} />
      </div>
    );
  }

  return (
    <div className="app-screen app-collection">
      <div className="app-screen__inner app-screen__inner--fill">
        <PageHeader
          title={collection.label}
          description={
            collection.description ??
            (everything.data
              ? intl.formatMessage(
                  /* i18n: Under a collection's heading: how many entries it has. {one} and {many} are what one and many entries are called,
                     from the site's config, such as “post” and “posts”. */
                  { id: "agbd37bu", defaultMessage: "{count, plural, one {# {one}} other {# {many}}}" },
                  { count: everything.data.total, one: nouns.one, many: nouns.many },
                )
              : undefined)
          }
          actions={
            // While the collection is empty, its own empty state offers this.
            collection.create && !(first.data && total === 0 && !filtered) ? (
              <Button variant="secondary" icon="plus" onClick={() => setCreating(true)}>
                {/* i18n: Button that adds an entry to a collection. {one} is what one entry is called, from the site's config, such as “post”. Short. */ intl.formatMessage({ id: "zlopreqs", defaultMessage: "New {one}" }, { one: collection.singular })}
              </Button>
            ) : null
          }
        />
        {tools.search || tools.filter ? (
          <div className="app-collection__tools">
            {tools.search ? (
              <>
                <span className="app-collection__search">
                  <Icon name="search" />
                  <Input
                    type="search"
                    value={typed}
                    // i18n: Placeholder of a collection's search box. {noun} is the collection's name in lower case, from the site's config, such as “posts”.
                    placeholder={intl.formatMessage({ id: "zpg1o0sz", defaultMessage: "Search {noun}…" }, { noun })}
                    // i18n: Screen reader name of a collection's search box. {noun} is the collection's name in lower case, from the site's config, such as “posts”.
                    aria-label={intl.formatMessage({ id: "hoszab56", defaultMessage: "Search {noun}" }, { noun })}
                    onChange={(event) => setTyped(event.target.value)}
                  />
                </span>
                <Select
                  // i18n: Screen reader name of the sort choice above a collection's list of entries.
                  aria-label={intl.formatMessage({ id: "bq4ul487", defaultMessage: "Sort" })}
                  value={sort === "default" && !hasHome ? "title" : sort}
                  options={sortOptions(collection, hasHome).map(({ value, label }) => ({ value, label: intl.formatMessage(label) }))}
                  onChange={(value) => setSort(value as Sort)}
                />
              </>
            ) : null}
            {tools.filter ? (
              <SegmentedControl
                // i18n: Screen reader name of the All / Edited / New / Unchanged filter above a collection's list of entries.
                label={intl.formatMessage({ id: "mqvrsjex", defaultMessage: "Show" })}
                options={STATUS.map(({ value, label }) => ({ value, label: intl.formatMessage(label) }))}
                value={status}
                onChange={setStatus}
              />
            ) : null}
            <span className="app-collection__count" aria-live="polite">
              {first.data && filtered ? /* i18n: Beside a collection's search and filter: how many entries match. */ intl.formatMessage({ id: "xnpdxysw", defaultMessage: "{count, plural, one {# match} other {# matches}}" }, { count: total }) : ""}
            </span>
          </div>
        ) : null}
        <DeletedEntries siteId={siteId} collection={collection} />
        {body}
      </div>
      <NewEntryDialog
        siteId={siteId}
        collection={collection}
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(entry) => {
          setCreating(false);
          invalidate(keys.entries(siteId, collection.id));
          // i18n: Toast title after creating an entry. {one} is what one entry is called, from the site's config, as it writes it (usually in lower case, such as “post”). The title's first letter is made a capital.
          const created = intl.formatMessage({ id: "zcib6s9g", defaultMessage: "{one} created" }, { one: collection.singular });
          notify({
            tone: "success",
            title: `${created.charAt(0).toLocaleUpperCase(intl.locale)}${created.slice(1)}`,
            body: intl.formatMessage(
              /* i18n: Toast body after creating an entry. {publisher} is you
                 when the person may publish, other when an editor or owner (roles) has to. */
              { id: "ne9dox0v", defaultMessage: "It isn’t live until {publisher, select, you {you publish it} other {an editor or owner publishes it}}." },
              { publisher },
            ),
          });
          navigate(`/sites/${siteId}/edit?path=${encodeURIComponent(entry.path)}`);
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        // i18n: Title of the dialog that confirms deleting an entry. {title} is the entry's title.
        title={intl.formatMessage({ id: "uvxmfs62", defaultMessage: "Delete “{title}”?" }, { title: deleting?.title ?? "" })}
        body={intl.formatMessage(
          /* i18n: Body of the dialog that confirms deleting an entry. {publisher} is
             you when the person may publish, other when an editor or owner (roles) has to. {one} is what one entry is called, from the site's config, such as “post”. */
          { id: "jtqfnjtt", defaultMessage: "It comes off the site when {publisher, select, you {you publish} other {an editor or owner publishes}} the deletion. Until then the {one} opens on its own page, where the deletion can also be discarded." },
          { publisher, one: collection.singular },
        )}
        // i18n: Confirm button of the dialog that deletes an entry. {one} is what one entry is called, from the site's config, such as “post”. Short.
        confirmLabel={intl.formatMessage({ id: "prqg629b", defaultMessage: "Delete {one}" }, { one: collection.singular })}
        // i18n: The delete dialog's confirm button while the entry is being deleted. Short.
        busyLabel={intl.formatMessage({ id: "gktwpgb7", defaultMessage: "Deleting" })}
        // i18n: Cancel button of the dialog that deletes an entry. {one} is what one entry is called, from the site's config, such as “post”. Short.
        cancelLabel={intl.formatMessage({ id: "pueau8xs", defaultMessage: "Keep {one}" }, { one: collection.singular })}
        // i18n: Title of the error in the delete dialog when the entry couldn't be deleted. {one} is what one entry is called, from the site's config, such as “post”.
        errorTitle={intl.formatMessage({ id: "bjuwg6u6", defaultMessage: "Couldn’t delete the {one}" }, { one: collection.singular })}
        onConfirm={remove}
      />
    </div>
  );
}

/**
 * /sites/:siteId/c/:collectionId — a calm, searchable, sortable list of a
 * collection's entries with "New …". Settings files skip the list.
 */
export function CollectionScreen() {
  const intl = useIntl();
  const { siteId = "", collectionId = "" } = useParams();
  const collection = useSite((s) => s.detail?.model.collections.find((c) => c.id === collectionId));
  const siteStatus = useSite((s) => s.status);
  useTopBar({ crumbs: [{ label: collection?.label ?? /* i18n: Top bar crumb for a collection whose name isn't known yet. Short. */ intl.formatMessage({ id: "iznr5fu9", defaultMessage: "Collection" }) }] });

  if (!collection) {
    if (siteStatus !== "ready") {
      return (
        <div className="app-screen" aria-busy="true">
          <Skeleton width={220} height={34} />
        </div>
      );
    }
    return (
      <div className="app-screen app-screen--center">
        <EmptyState
          // i18n: Heading when the address names a collection this site doesn't have.
          title={intl.formatMessage({ id: "won4ydq7", defaultMessage: "This collection isn’t on this site." })}
          // i18n: Under “This collection isn’t on this site.”
          body={intl.formatMessage({ id: "ost6p75h", defaultMessage: "It may have been renamed or hidden in the site’s settings." })}
          mark="dele"
        />
      </div>
    );
  }
  if (collection.kind === "data") return <Navigate replace to={`/sites/${siteId}/edit?path=${encodeURIComponent(collection.path)}`} />;
  return <CollectionList key={collection.id} siteId={siteId} collection={collection} />;
}
