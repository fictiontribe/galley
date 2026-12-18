/**
 * Which file changes reshape the site model. Everything else only touches the
 * content index (one file at a time) and, at most, a collection's count.
 */
import { PRODUCT } from "../brand";
import { scanReaches } from "../content/detect/generic";
import { formatForPath } from "../content/document/parse";
import { collectionForPath, normalizePath } from "../content/entries/paths";
import type { ChangeSet, Collection, SiteModel } from "../types";

const CONTENT_CONFIG = /^(?:src\/)?(?:content\.config|content\/config|contentlayer\.config|velite\.config)\.[cm]?[jt]s$/;
const FRAMEWORK_CONFIG =
  /^(astro|svelte|nuxt|next|docusaurus|vite|eleventy|gatsby)\.config\.[cm]?[jt]s$|^\.eleventy\.[cm]?js$|^(hugo|config)\.(toml|ya?ml|json)$|^_config\.ya?ml$/;
const LOCKFILES = /^(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/;
/** Folders where a new file can mean a new collection when detection doesn't say (it offers each data file as one). */
const COLLECTION_HOMES = ["src/content", "src/data", "content", "data", "_data"];

/** Whether `path` is in one of the folders the site's detection scans for collections. */
function inCollectionHome(model: SiteModel, path: string): boolean {
  return (model.contentHomes ?? COLLECTION_HOMES).some((home) => (home === "." ? scanReaches(path) : path.startsWith(`${home}/`)));
}

/**
 * Whether a file whose status changed at `changedMs` may have changed after
 * detection started at `startedMs`. Some file systems stamp whole seconds,
 * so the start is taken back to the start of its second.
 */
export function changedSince(changedMs: number, startedMs: number): boolean {
  return changedMs >= Math.floor(startedMs / 1000) * 1000;
}

/** The config file, the content config or the framework's config: a file that can say where collections are. */
function placesCollections(path: string): boolean {
  return path === PRODUCT.configFile || CONTENT_CONFIG.test(path) || FRAMEWORK_CONFIG.test(path);
}

/** The config file, the content config, the framework's config, package.json or a lockfile. */
function configShapes(path: string): boolean {
  return placesCollections(path) || path === "package.json" || LOCKFILES.test(path);
}

/** A page that moved with its collection's folder: deleted at `from`, added at `to`. */
export interface MovedPage {
  from: string;
  to: string;
}

type PlacedModel = Pick<SiteModel, "collections" | "templates">;

export interface PageMoves<M extends PlacedModel> {
  /** The model a deleted file is read with: each collection that moved owns its old folder too. */
  live: M;
  moved: MovedPage[];
  /** Each folder a collection moved from, with the folder it is in now. */
  folders: Array<{ from: string; to: string }>;
  /**
   * The waiting files that can say where collections are. While one waits,
   * the live site may read the moved pages where they were, so they go live
   * with it, from Proof.
   */
  placing: string[];
}

/**
 * The pages that moved with their collection's folder, and the model a
 * deleted file is read with. A page deleted where no collection owns it now,
 * with one added at the same place inside an entries collection's folder,
 * moved with that folder: src/content/journal/nets.md and
 * src/content/notes/nets.md. In `live` each such collection owns its old
 * folder too, so the deleted page is still that collection's, as it is on
 * the live site. Read from what waits alone, it is the same after a restart
 * and after another version.
 */
export function movedPages<M extends PlacedModel>(model: M, changes: Pick<ChangeSet, "files">): PageMoves<M> {
  const gone = changes.files.filter((change) => change.status === "deleted" && formatForPath(change.path) !== null && collectionForPath(model, change.path) === null);

  if (gone.length === 0) return { live: model, moved: [], folders: [], placing: [] };
  // Each added page by its place inside its collection's folder.
  const added = new Map<string, { path: string; collection: Collection }>();

  for (const change of changes.files) {
    const collection = change.status === "added" ? collectionForPath(model, change.path) : null;

    if (collection?.kind !== "entries") continue;
    const base = normalizePath(collection.path);
    const inside = base === "" || base === "." ? change.path : change.path.slice(base.length + 1);

    if (!added.has(inside)) added.set(inside, { path: change.path, collection });
  }
  const homes = new Map<string, Collection>();
  const moved: MovedPage[] = [];

  for (const change of gone) {
    const parts = change.path.split("/");

    // The longest place that matches, so a page keeps its subfolder.
    for (let at = 1; at < parts.length; at += 1) {
      const partner = added.get(parts.slice(at).join("/"));

      if (!partner) continue;
      const folder = parts.slice(0, at).join("/");

      moved.push({ from: change.path, to: partner.path });
      if (!homes.has(folder)) homes.set(folder, partner.collection);
      break;
    }
  }
  return {
    live: homes.size === 0 ? model : { ...model, collections: [...model.collections, ...[...homes].map(([path, collection]) => ({ ...collection, path }))] },
    moved,
    folders: [...homes].map(([from, collection]) => ({ from, to: normalizePath(collection.path) })),
    placing: moved.length === 0 ? [] : changes.files.filter((change) => placesCollections(change.path)).map((change) => change.path),
  };
}

/**
 * True when `path` changing means detection must run again: the config file,
 * the content config, the framework's config, package.json or a lockfile — or
 * a content-looking file appearing where no collection owns it yet.
 */
export function shapesModel(model: SiteModel, path: string, exists: boolean): boolean {
  if (configShapes(path)) return true;
  if (formatForPath(path) === null || !inCollectionHome(model, path)) return false;
  const owner = collectionForPath(model, path);

  // A data collection's own file going away removes that collection; a new
  // file nobody owns may be a new one. Entries in a known collection only
  // change its count, which is recounted without re-detecting.
  if (owner) return owner.kind === "data" && !exists;
  return exists;
}
