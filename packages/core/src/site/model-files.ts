/**
 * Which file changes reshape the site model. Everything else only touches the
 * content index (one file at a time) and, at most, a collection's count.
 */
import { PRODUCT } from "../brand";
import { scanReaches } from "../content/detect/generic";
import { formatForPath } from "../content/document/parse";
import { collectionForPath, normalizePath } from "../content/entries/paths";
import type { ChangeSet, Collection, SiteModel, SiteService } from "../types";
import { RELEASES, type Releases } from "./releases";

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

/** A collection's folder that moved: where it was, where it is now, and the pages that moved with it. */
export interface FolderMove {
  from: string;
  to: string;
  /** The collection as it is now. */
  collection: Collection;
  /** The pages that moved as they were. */
  pages: MovedPage[];
  /**
   * The pages edited as they moved: the same name in the new folder, other
   * text. Each is a post of its own, and the live site loses it if the move
   * goes live first.
   */
  edited: MovedPage[];
  /**
   * The waiting files that can say where the collection is. While one waits,
   * the live site may read the pages where they were, so they go live with
   * it, from Proof.
   */
  placing: string[];
}

/** Files' text as a commit has it (`bases`, read together) and as it is now (`now`): null when it isn't there or isn't text. */
export interface MoveReads {
  bases(paths: readonly string[], commit: string): Promise<Map<string, string | null>>;
  now(path: string): Promise<string | null>;
}

/** An added page that may be where a deleted one moved: `from` is the folder the deleted one was in, if so. */
interface Candidate {
  path: string;
  collection: Collection;
  from: string;
}

const textOf = (bytes: Uint8Array | null | undefined) => (bytes ? Buffer.from(bytes).toString("utf8") : null);

/** How a site's files are read for its moves: the published text in one git process, through the engine's release support when the site has it. */
export function siteReads(site: Pick<SiteService, "readBase" | "readFile">): MoveReads {
  const releases = (site as unknown as Record<symbol, Releases | undefined>)[RELEASES];

  return {
    async bases(paths, commit) {
      if (releases) return new Map([...(await releases.bases(paths, commit))].map(([path, bytes]) => [path, textOf(bytes)]));
      // A stand-in site without release support: one at a time.
      return new Map(await Promise.all(paths.map(async (path) => [path, textOf(await site.readBase(path))] as const)));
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
 * A new page that only shares a name isn't one, unless a page that is shows
 * the folder moved: then it was edited as it moved. Read from what waits
 * alone, it is the same after a restart and after another version. The
 * deleted pages' published text is read in one go.
 */
export async function movedPages(model: Pick<SiteModel, "collections" | "templates">, changes: Pick<ChangeSet, "files" | "baseCommit">, read: MoveReads): Promise<FolderMove[]> {
  const gone = changes.files.filter((change) => change.status === "deleted" && formatForPath(change.path) !== null && collectionForPath(model, change.path) === null);

  if (gone.length === 0 || changes.baseCommit === null) return [];
  // Each added page by its place inside its collection's folder.
  const added = new Map<string, Array<{ path: string; collection: Collection }>>();

  for (const change of changes.files) {
    const collection = change.status === "added" ? collectionForPath(model, change.path) : null;

    if (collection?.kind !== "entries") continue;
    const base = normalizePath(collection.path);
    const inside = base === "" || base === "." ? change.path : change.path.slice(base.length + 1);

    added.set(inside, [...(added.get(inside) ?? []), { path: change.path, collection }]);
  }
  // Each deleted page's added pages of the same name, at the longest place that matches first, so a page keeps its subfolder.
  const candidates = new Map<string, Candidate[]>(
    gone.map((change) => {
      const parts = change.path.split("/");

      return [change.path, parts.slice(1).flatMap((_, at) => (added.get(parts.slice(at + 1).join("/")) ?? []).map((candidate) => ({ ...candidate, from: parts.slice(0, at + 1).join("/") })))];
    })
  );
  const named = [...candidates].filter(([, list]) => list.length > 0).map(([path]) => path);

  if (named.length === 0) return [];
  const was = await read.bases(named, changes.baseCommit);
  const now = new Map<string, string | null>();
  const nowOf = async (path: string) => {
    if (!now.has(path)) now.set(path, await read.now(path));
    return now.get(path) ?? null;
  };
  const placing = changes.files.filter((change) => placesCollections(change.path)).map((change) => change.path);
  const folders = new Map<string, FolderMove>();
  const taken = new Set<string>();
  const paired = new Set<string>();

  for (const path of named) {
    const text = was.get(path) ?? null;
    let partner: Candidate | null = null;

    for (const candidate of text === null ? [] : (candidates.get(path) ?? [])) {
      if (!taken.has(candidate.path) && (await nowOf(candidate.path)) === text) {
        partner = candidate;
        break;
      }
    }
    if (!partner) continue;
    const key = `${partner.from}\n${partner.collection.id}`;
    const folder = folders.get(key) ?? { from: partner.from, to: normalizePath(partner.collection.path), collection: partner.collection, pages: [], edited: [], placing };

    taken.add(partner.path);
    paired.add(path);
    folder.pages.push({ from: path, to: partner.path });
    folders.set(key, folder);
  }
  // Once a page shows the folder moved, another of the same name there with other text was edited as it moved.
  for (const path of named.filter((gone) => !paired.has(gone))) {
    const candidate = candidates.get(path)?.find((page) => !taken.has(page.path) && folders.has(`${page.from}\n${page.collection.id}`));

    if (!candidate) continue;
    taken.add(candidate.path);
    folders.get(`${candidate.from}\n${candidate.collection.id}`)!.edited.push({ from: path, to: candidate.path });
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
