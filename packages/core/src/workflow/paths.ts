/**
 * A site's workflow folder, `<home>/state/<siteId>/workflow/`, and every name
 * in it, so nothing else takes one of them.
 */
import { join } from "node:path";
import { checkSiteId } from "../forms/store";

export function workflowPaths(home: string, siteId: string) {
  const dir = join(home, "state", checkSiteId(siteId), "workflow");

  return {
    dir,
    entries: join(dir, "entries.json"),
    /** Held across processes while a call reads or writes (site/file-hold.ts). */
    lock: join(dir, "store.lock"),
    /** One file per version, named by its id. */
    versions: join(dir, "versions"),
    // Kept for what the store doesn't hold yet.
    comments: join(dir, "comments"),
    notices: join(dir, "notices"),
    outbox: join(dir, "outbox.jsonl"),
    links: join(dir, "links.json"),
    snapshots: join(dir, "snapshots"),
  };
}

export type WorkflowPaths = ReturnType<typeof workflowPaths>;
