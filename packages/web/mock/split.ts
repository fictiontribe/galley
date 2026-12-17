/**
 * Pending work split by post, as the engine splits it (core's workflow/split.ts),
 * in a smaller form the mock can load anywhere: the dev server loads the mock
 * outside Vite's transform, and the demo runs it in the browser, so it may only
 * import core's types and modules without imports of their own.
 *
 * A post is a pending entry of an entries collection, but not the site kit's
 * forms, which are the site's. New media is a post's
 * when its text names the media's address or its path in the repository, and
 * the site's when no post uses it or a waiting site file uses it too. The
 * engine also reads relative paths, the site's own domain and escapes.
 */
import type { ChangeSet, FileChange, HeldChange } from "@galley/core/types";
import type { EntryKey, PendingFile, PostPending, SitePending } from "@galley/core/workflow/types";
import type { MockSite } from "./site.ts";

/** The address a media file is served at, and its path in the repository, each as a whole reference. */
function referencesTo(site: MockSite, path: string): RegExp[] {
  const { dir, publicPath } = site.model().media;
  const inside = path.startsWith(`${dir.replace(/\/$/, "")}/`) ? `${publicPath.replace(/\/$/, "")}/${path.slice(dir.replace(/\/$/, "").length + 1)}` : null;

  return [inside, `/${path}`].flatMap((reference) => (reference ? [new RegExp(`(?<![A-Za-z0-9._~%/+-])${reference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_~%/+-])`)] : []));
}

function totalsOf(files: readonly FileChange[]): ChangeSet["totals"] {
  return { files: files.length, additions: files.reduce((sum, file) => sum + file.additions, 0), deletions: files.reduce((sum, file) => sum + file.deletions, 0) };
}

export function splitPending(site: MockSite, changes: ChangeSet): SitePending {
  // The site kit's forms are the site's, as in the engine: the kit marks its collection.
  const isPost = (path: string) => {
    const collection = site.collectionOf(path);
    return collection?.kind === "entries" && collection.kit !== "forms";
  };
  const textOf = (path: string) => site.read(path)?.toString("utf8") ?? null;
  const found: Array<{ entry: EntryKey; file: PendingFile }> = [];
  const siteHeld: HeldChange[] = [];

  for (const change of changes.files) if (isPost(change.path)) found.push({ entry: change.path as EntryKey, file: { kind: "waiting", change } });
  for (const held of changes.held ?? []) {
    if (isPost(held.path)) found.push({ entry: held.path as EntryKey, file: { kind: "held", held } });
    else siteHeld.push(held);
  }
  found.sort((a, b) => (a.entry < b.entry ? -1 : a.entry > b.entry ? 1 : 0));

  const counted = new Map<EntryKey, FileChange[]>();
  const used = new Map<EntryKey, FileChange[]>();
  const withPost = new Set<string>(found.map((post) => (post.file.kind === "waiting" ? post.file.change.path : post.file.held.path)));
  const add = (into: Map<EntryKey, FileChange[]>, entry: EntryKey, file: FileChange) => into.set(entry, [...(into.get(entry) ?? []), file]);
  const siteTexts = changes.files.filter((change) => !isPost(change.path) && change.status !== "deleted" && !change.binary).map((change) => textOf(change.path));

  for (const file of changes.files.filter((change) => change.status === "added" && change.kind === "media")) {
    const references = referencesTo(site, file.path);
    const names = (text: string | null) => text !== null && references.some((reference) => reference.test(text));
    const users = found.filter((post) => (post.file.kind === "held" || post.file.change.status !== "deleted") && names(textOf(post.entry)));
    const owner = users.find((user) => user.file.kind === "waiting") ?? users[0];

    for (const user of users) add(used, user.entry, file);
    if (owner === undefined || siteTexts.some(names)) continue;
    add(counted, owner.entry, file);
    withPost.add(file.path);
  }

  const files = changes.files.filter((change) => !withPost.has(change.path));
  const rest: ChangeSet = { ...changes, files, totals: totalsOf(files) };

  if (siteHeld.length > 0) rest.held = siteHeld;
  else delete rest.held;
  return { posts: new Map<EntryKey, PostPending>(found.map(({ entry, file }) => [entry, { entry, file, media: counted.get(entry) ?? [], uses: used.get(entry) ?? [] }])), site: rest };
}
