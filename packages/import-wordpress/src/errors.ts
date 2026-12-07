import { GalleyError, say } from "@galley/core";
import type { Said } from "@galley/core";

export type ImportErrorReason = "blocked" | "not-wordpress" | "unreachable" | "auth" | "file" | "aborted" | "question" | "refused";

/**
 * An import problem the person can act on. It is a GalleyError, so the
 * server turns it into `{ error }` with a status like any engine error, and
 * `reason` lets the CLI and the app pick the next step to offer (for
 * "blocked": the export-file route).
 */
export class ImportError extends GalleyError {
  override readonly reason: ImportErrorReason;

  constructor(reason: ImportErrorReason, said: Said | string, detail?: string) {
    super(reason === "auth" ? "unauthorized" : reason === "file" || reason === "question" || reason === "refused" ? "invalid" : reason === "aborted" ? "busy" : "not-found", said, detail);
    this.name = "ImportError";
    this.reason = reason;
  }
}

export const EXPORT_FILE_ROUTE =
  say({ id: "ds0sr9re", defaultMessage: "Export a file instead: in WordPress, open Tools › Export, choose “All content”, download the file, and import that." });
