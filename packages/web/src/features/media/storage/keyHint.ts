/**
 * The hint under a key's box in the media storage form: the service's help
 * (where to find the key), then where this editor keeps it, in its own
 * words. The server's help never says where a key is kept: the editor knows
 * where it runs.
 */
import type { MediaStoreField } from "@galley/core/media-storage/contract";
import { currentIntl } from "@/lib/intl";

export function keyHint(field: Pick<MediaStoreField, "help" | "secret">, hosted: boolean): string {
  if (!field.secret) return field.help;
  const kept = currentIntl().formatMessage(
    /* i18n: In the media storage form, under a key's box: where the pasted key is kept. {place} is hosted when this editor runs
       on a server, other on a person's own computer. */
    { id: "cq0wg6e0", defaultMessage: "{place, select, hosted {Kept on the server, in this editor’s own data, never in the site's files, and never shown again.} other {Kept on this computer only, never in the site's files, and never shown again.}}" },
    { place: hosted ? "hosted" : "other" },
  );

  return field.help ? `${field.help} ${kept}` : kept;
}
