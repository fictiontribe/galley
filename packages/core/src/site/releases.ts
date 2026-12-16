/**
 * Scheduled releases, as the site sees them: sealing a release's files, so
 * what goes live at its time is the file as it was when it was scheduled,
 * named by its git file id, and the paths releases hold, as Proof lists them.
 *
 * The path in is a symbol on the open site, not a method of SiteService, as
 * RECORD_SETTINGS is: the scheduler calls it, and no route, assistant or
 * plugin's tool is offered it.
 */
import { lstat } from "node:fs/promises";
import { GalleyError, saidOf } from "../errors";
import { speak } from "../messages/language";
import { english, say } from "../messages/said";
import type { HoldingRelease } from "../schedules/held";
import type { ChangeSet, HeldChange, SiteService } from "../types";
import { bytesId, headIds, workingIds } from "../workspace/commit-version";
import type { Git } from "../workspace/git";
import { normalizeRepoPath } from "../workspace/paths";
import type { Workspace } from "../workspace/workspace";

/** One file as it was sealed: `bytes` null for a deletion. `base` is HEAD's file id at the path (null: none); `sealed` the bytes' id (null: a deletion). */
export interface SealedFile {
  path: string;
  base: string | null;
  sealed: string | null;
  bytes: Uint8Array | null;
}

export interface Releases {
  /**
   * Seals the working files at `paths` (site-relative) and hands them to
   * `record`, all inside one hold of the site's save lock, so nothing the
   * app writes lands between reading a file and recording it. `record` must
   * not write to the site. Throws "forbidden" for a path reached through a
   * link, "invalid" for a folder.
   */
  seal<T>(paths: string[], record: (files: SealedFile[]) => Promise<T>): Promise<T>;
}

export const RELEASES: unique symbol = Symbol("site releases");

/** The engine's own release work on an open site. Throws for a stand-in that has none. */
export function releasesOf(site: SiteService): Releases {
  const releases = (site as unknown as Record<symbol, Releases | undefined>)[RELEASES];

  if (!releases) throw new GalleyError("internal", english("This site has no release support."));
  return releases;
}

export function createReleases(workspace: Workspace, repo: Git): Releases {
  return {
    seal(paths, record) {
      return workspace.exclusive(async () => {
        const read: Array<{ path: string; bytes: Uint8Array | null }> = [];

        for (const named of paths) {
          const path = normalizeRepoPath(named);
          const kind = await lstat(workspace.resolvePath(path)).catch(() => null);

          if (kind?.isSymbolicLink() || workspace.realPathOf(path) !== path) {
            throw new GalleyError("forbidden", say({ id: "cpsgogh9", defaultMessage: "Scheduled publishing can't read or write through a symbolic link." }), path);
          }
          if (kind?.isDirectory()) throw new GalleyError("invalid", say({ id: "gqq2wnj9", defaultMessage: "That's a folder, not a file." }), path);
          read.push({ path, bytes: kind ? await workspace.readBytes(path) : null });
        }
        const bases = await headIds(repo, read.map((file) => file.path));
        const files: SealedFile[] = [];

        for (const file of read) {
          files.push({ ...file, base: bases.get(file.path) ?? null, sealed: file.bytes ? await bytesId(repo, file.path, file.bytes) : null });
        }
        return record(files);
      });
    },
  };
}

/**
 * The change set with the paths releases hold taken out of `files` and
 * `totals` and listed under `held`, each saying whether its working file is
 * still the one sealed. When the holds can't be read, `heldProblem` says so
 * and `files` lists every pending path.
 */
export async function withHeld(changes: ChangeSet, held: () => Promise<Map<string, HoldingRelease>>, repo: Git, root: string): Promise<ChangeSet> {
  let holders: Map<string, HoldingRelease>;

  try {
    holders = await held();
  } catch (error) {
    return { ...changes, heldProblem: speak(saidOf(error, english(error instanceof Error ? error.message : String(error)))) };
  }
  if (holders.size === 0) return changes;
  const paths = [...holders.keys()].sort();
  const working = await workingIds(repo, root, paths);
  const listed: HeldChange[] = paths.map((path) => {
    const holder = holders.get(path)!;
    const sealed = holder.files.find((file) => file.path === path)?.sealed;

    return { path, releaseId: holder.id, scheduledAt: holder.scheduledAt, ...(holder.timezone ? { timezone: holder.timezone } : {}), changed: sealed !== undefined && working.get(path) !== sealed };
  });
  const files = changes.files.filter((file) => !holders.has(file.path));

  return {
    ...changes,
    files,
    totals: { files: files.length, additions: files.reduce((sum, file) => sum + file.additions, 0), deletions: files.reduce((sum, file) => sum + file.deletions, 0) },
    held: listed,
  };
}
