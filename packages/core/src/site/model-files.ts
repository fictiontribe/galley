/**
 * Which file changes reshape the site model. Everything else only touches the
 * content index (one file at a time) and, at most, a collection's count.
 */
import { PRODUCT } from "../brand";
import { scanReaches } from "../content/detect/generic";
import { collectionForPath, formatForPath } from "../content/index";
import type { FileChange, SiteModel } from "../types";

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

/** The config file, the content config, the framework's config, package.json or a lockfile. */
function configShapes(path: string): boolean {
  return path === PRODUCT.configFile || path === "package.json" || CONTENT_CONFIG.test(path) || FRAMEWORK_CONFIG.test(path) || LOCKFILES.test(path);
}

/**
 * Whether a waiting change can make the site read differently from its last
 * commit: a file that shapes the model changed, or a page or data file that
 * was there is gone from where no collection owns it now, as when a
 * collection's folder moves or its last pages are deleted.
 */
export function readsDifferently(model: SiteModel, change: Pick<FileChange, "path" | "status">): boolean {
  if (configShapes(change.path)) return true;
  return change.status === "deleted" && formatForPath(change.path) !== null && collectionForPath(model, change.path) === null;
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
