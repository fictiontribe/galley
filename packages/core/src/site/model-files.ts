/**
 * Which file changes reshape the site model. Everything else only touches the
 * content index (one file at a time) and, at most, a collection's count.
 */
import { PRODUCT } from "../brand";
import { scanReaches } from "../content/detect/generic";
import { formatForPath } from "../content/document/parse";
import { collectionForPath, normalizePath } from "../content/entries/paths";
import type { ChangeSet, Collection, SiteModel, SiteService } from "../types";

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

/** A page that moved with its collection's folder: deleted at `from`, added at `to` as it was. */
export interface MovedPage {
  from: string;
  to: string;
}

/** A collection's folder that moved: where it was, where it is now, and the pages that moved with it. */
export interface FolderMove {
  from: string;
  to: string;
  /** The collection as it is now. */
  collection: Collection;
  pages: MovedPage[];
  /**
   * The waiting files that can say where the collection is. While one waits,
   * the live site may read the pages where they were, so they go live with
   * it, from Proof.
   */
  placing: string[];
}

/** A file's text as the last commit has it (`base`) and as it is now (`now`): null when it isn't there or isn't text. */
export interface MoveReads {
  base(path: string): Promise<string | null>;
  now(path: string): Promise<string | null>;
}

/** How a site's files are read for its moves. */
export function siteReads(site: Pick<SiteService, "readBase" | "readFile">): MoveReads {
  return {
    async base(path) {
      const bytes = await site.readBase(path);

      return bytes === null ? null : Buffer.from(bytes).toString("utf8");
    },
    async now(path) {
      try {
        const file = await site.readFile(path);

        return file.binary ? null : file.content;
      } catch {
        return null;
      }
    },
  };
}

/**
 * The collections' folders that moved. A page deleted where no collection
 * owns it now moved with its folder when a page added at the same place
 * inside an entries collection's folder is what it was:
 * src/content/journal/nets.md and src/content/notes/nets.md, the same text.
 * A new page that only shares a name isn't one. Read from what waits alone,
 * it is the same after a restart and after another version.
 */
export async function movedPages(model: Pick<SiteModel, "collections" | "templates">, changes: Pick<ChangeSet, "files">, read: MoveReads): Promise<FolderMove[]> {
  const gone = changes.files.filter((change) => change.status === "deleted" && formatForPath(change.path) !== null && collectionForPath(model, change.path) === null);

  if (gone.length === 0) return [];
  // Each added page by its place inside its collection's folder.
  const added = new Map<string, Array<{ path: string; collection: Collection }>>();

  for (const change of changes.files) {
    const collection = change.status === "added" ? collectionForPath(model, change.path) : null;

    if (collection?.kind !== "entries") continue;
    const base = normalizePath(collection.path);
    const inside = base === "" || base === "." ? change.path : change.path.slice(base.length + 1);

    added.set(inside, [...(added.get(inside) ?? []), { path: change.path, collection }]);
  }
  const placing = changes.files.filter((change) => placesCollections(change.path)).map((change) => change.path);
  const folders = new Map<string, FolderMove>();
  const taken = new Set<string>();
  // The added page that is what the page deleted at `path` was, at the longest place that matches, so a page keeps its subfolder.
  const partnerOf = async (path: string) => {
    const parts = path.split("/");
    let was: string | null | undefined;

    for (let at = 1; at < parts.length; at += 1) {
      for (const candidate of added.get(parts.slice(at).join("/")) ?? []) {
        if (taken.has(candidate.path)) continue;
        was ??= await read.base(path);
        if (was === null) return null;
        if ((await read.now(candidate.path)) === was) return { ...candidate, from: parts.slice(0, at).join("/") };
      }
    }
    return null;
  };

  for (const change of gone) {
    const partner = await partnerOf(change.path);

    if (!partner) continue;
    const key = `${partner.from}\n${partner.collection.id}`;
    const folder = folders.get(key) ?? { from: partner.from, to: normalizePath(partner.collection.path), collection: partner.collection, pages: [], placing };

    taken.add(partner.path);
    folder.pages.push({ from: change.path, to: partner.path });
    folders.set(key, folder);
  }
  return [...folders.values()];
}

/** The collection a page deleted at `path` was in on the live site when it moved with its folder: that collection, at its old folder. */
export function movedFrom(moves: readonly FolderMove[], path: string): Collection | null {
  const move = moves.find((folder) => folder.pages.some((page) => page.from === path));

  return move ? { ...move.collection, path: move.from } : null;
}

/** The moved pages, both places, that go live with a waiting file that can say where their collection is. */
export function movesWithPlacing(moves: readonly FolderMove[]): Set<string> {
  return new Set(moves.filter((folder) => folder.placing.length > 0).flatMap((folder) => folder.pages.flatMap((page) => [page.from, page.to])));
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
