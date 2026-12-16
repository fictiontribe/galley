/**
 * Site URLs ⇄ repo paths for media, using the site's media roots
 * ("/images/team/ana.webp" ⇄ "public/images/team/ana.webp").
 */
import { isOfficeFile } from "@galley/core/office-files";
import type { MediaConfig, MediaItem } from "@galley/core/types";

/** The repo path behind a site URL, or null for addresses outside the media folders (or other sites). */
export function mediaPathForUrl(url: string, media: MediaConfig | null | undefined): string | null {
  if (!media || !url) return null;
  const stored = storePathForUrl(url, media);
  if (stored) return stored;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")) return null;
  let clean: string;
  try {
    clean = decodeURI(url.split(/[?#]/)[0] ?? "");
  } catch {
    return null; // A stray "%", as in an address half typed.
  }
  const roots = [...media.roots].sort((a, b) => b.publicPath.length - a.publicPath.length);
  for (const root of roots) {
    const prefix = root.publicPath.replace(/\/+$/, "");
    if (prefix === "" ? clean.startsWith("/") : clean === prefix || clean.startsWith(`${prefix}/`)) {
      const rest = clean.slice(prefix.length).replace(/^\/+/, "");
      if (!rest) return null;
      return `${root.dir.replace(/\/+$/, "")}/${rest}`;
    }
  }
  return null;
}

/**
 * The library path ("bucket:lowfield/coat.webp") behind a full address of a
 * file in the site's bucket (inside its folder), or null. The app shows such
 * files through the server, which reads them from the bucket.
 */
export function storePathForUrl(url: string, media: MediaConfig | null | undefined): string | null {
  const storage = media?.storage;
  if (!storage?.publicUrl) return null;
  const base = storage.publicUrl.replace(/\/+$/, "");
  const bare = url.split(/[?#]/)[0] ?? "";
  if (!bare.startsWith(`${base}/`)) return null;
  let key: string;
  try {
    key = bare.slice(base.length + 1).split("/").map(decodeURIComponent).join("/");
  } catch {
    return null;
  }
  const prefix = (storage.prefix ?? "").replace(/^\/+|\/+$/g, "");
  if (!key || key.split("/").includes("..") || (prefix && !key.startsWith(`${prefix}/`))) return null;
  return `bucket:${key}`;
}

/** Where a thumbnail comes from: the working copy (or the site's bucket) through the API, or the address itself when it's on the web. */
export function thumbnailSource(url: string, media: MediaConfig | null | undefined, raw: (path: string) => string): string | null {
  const stored = storePathForUrl(url, media);
  if (stored) return raw(stored);
  if (/^https?:\/\//i.test(url)) return url;
  const path = mediaPathForUrl(url, media);
  return path ? raw(path) : null;
}

/** Whether a field's value names this library item, however it is spelled: its address, or the file behind it (a site address, a bucket address, or its own path). */
export function valueNames(value: string | undefined, item: Pick<MediaItem, "url" | "path">, media: MediaConfig | null | undefined): boolean {
  if (!value) return false;
  return item.url === value || item.path === (mediaPathForUrl(value, media) ?? value);
}

/** The library item a field's value names. */
export function itemForValue(items: readonly MediaItem[], value: string | undefined, media: MediaConfig | null | undefined): MediaItem | null {
  return items.find((item) => valueNames(value, item, media)) ?? null;
}

export type MediaKind = "all" | "image" | "video" | "document";

export function kindOf(item: Pick<MediaItem, "type">): Exclude<MediaKind, "all"> {
  if (item.type.startsWith("image/")) return "image";
  if (item.type.startsWith("video/")) return "video";
  return "document";
}

/** A document's kind as its name says it ("PDF", "XLSX"): its media type is no use to a reader. */
export function documentType(item: Pick<MediaItem, "name">): string {
  return (item.name.split(".").pop() ?? "").toUpperCase();
}

/** Whether a picker of `kind` may choose this file. An Office file is never a picture; other files keep their place in image fields. */
export function choosable(item: Pick<MediaItem, "name">, kind: MediaKind): boolean {
  return kind !== "image" || !isOfficeFile(item.name);
}

/** The document in the site's media folders a link points at, as the app's own address for it; null for a page, another site or any other file. */
export function documentSource(url: string, media: MediaConfig | null | undefined, raw: (path: string) => string): string | null {
  const path = mediaPathForUrl(url, media);
  return path && (isOfficeFile(path) || /\.pdf$/i.test(path)) ? raw(path) : null;
}

/** Library search: name or path contains every word typed. */
export function filterMedia(items: readonly MediaItem[], query: string, kind: MediaKind): MediaItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (kind !== "all" && kindOf(item) !== kind) return false;
    const haystack = `${item.name} ${item.path}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/** Newest first, then by name — changed images float up where people look for them. */
export function sortMedia(items: readonly MediaItem[]): MediaItem[] {
  const rank = (item: MediaItem) => (item.status === "added" ? 0 : item.status === "modified" ? 1 : 2);
  return [...items].sort((a, b) => rank(a) - rank(b) || b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name));
}

/** The folder part of a repo path, as people read it: "public/images/team". */
export function folderOf(path: string): string {
  const at = path.lastIndexOf("/");
  return at === -1 ? "" : path.slice(0, at);
}
