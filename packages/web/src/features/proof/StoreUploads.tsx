/**
 * Proof's "In the bucket": files put in the site's bucket (or Cloudflare
 * Images) since the last publish. They aren't in any commit and can't be
 * discarded — they are public at their addresses already — so each says
 * whether a page uses it, and the unused ones can be removed for good.
 */
import { useState } from "react";
import { useIntl } from "react-intl";
import type { MediaItem } from "@galley/core/types";
import { errorShape, rawFileUrl } from "@/lib/api";
import { bytes } from "@/lib/format";
import { useMay } from "@/lib/may";
import { useChanges } from "@/lib/stores/changes";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button } from "@/ui";
import { deleteStored } from "@/features/media/storage/useMediaStorage";

export function StoreUploads({ siteId, items }: { siteId: string; items: MediaItem[] }) {
  const intl = useIntl();
  const may = useMay()("POST /api/sites/:siteId/media/storage/delete");
  const refresh = useChanges((s) => s.refresh);
  const [busy, setBusy] = useState<string | null>(null);
  const where = items.some((item) => item.location === "images") ? (items.every((item) => item.location === "images") ? "images" : "both") : "bucket";

  const remove = async (item: MediaItem) => {
    setBusy(item.path);
    try {
      const result = await deleteStored(siteId, [item.path]);
      if (result.refused.length) {
        notify({
          tone: "warning",
          // i18n: Toast title on Proof when an upload couldn't be removed from the media store. {name} is the file name.
          title: intl.formatMessage({ id: "hi1v52gw", defaultMessage: "{name} wasn’t removed" }, { name: item.name }),
          // i18n: Toast body under “… wasn’t removed”: a page started using the file.
          body: intl.formatMessage({ id: "vhhfrj4r", defaultMessage: "A page uses it now. Take it out of the page first." }),
        });
      } else {
        notify({
          tone: "neutral",
          title: intl.formatMessage(
            /* i18n: Toast on Proof after an unused upload was removed for good. {name} is the file name. {where} is images when the
               site's uploads are kept in Cloudflare Images, both when some are there and some in the site's bucket (storage), other
               when they are all in the bucket. */
            { id: "jr7nn993", defaultMessage: "{where, select, images {{name} removed from Cloudflare Images} both {{name} removed from the bucket and Cloudflare Images} other {{name} removed from the bucket}}" },
            { where, name: item.name },
          ),
        });
      }
      await refresh();
    } catch (error) {
      notify({ tone: "danger", title: /* i18n: Toast title on Proof when removing an upload from the media store failed. */ intl.formatMessage({ id: "jarz7ouv", defaultMessage: "Couldn’t remove the file" }), body: errorShape(error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="app-card app-card--pad proof-uploads" aria-labelledby="proof-uploads-title">
      <h2 id="proof-uploads-title" className="proof-uploads__title">
        {intl.formatMessage(
          /* i18n: Heading on Proof over files uploaded to the media store since the last publish. {where} is images when they are kept
             in Cloudflare Images, both when some are there and some in the site's bucket (storage), other when they are all in the bucket. */
          { id: "eh4buq5s", defaultMessage: "{where, select, images {In Cloudflare Images} both {In the bucket and Cloudflare Images} other {In the bucket}}" },
          { where },
        )}
      </h2>
      <p className="proof-uploads__lede">
        {/* i18n: On Proof, under the heading over uploads to the media store (“In the bucket”). */ intl.formatMessage({
          id: "y9s4vx1t",
          defaultMessage:
            "Uploaded since the last publish. They are already public at their addresses, but no published page links to them until you publish the pages that use them. Discarding a page doesn’t remove them.",
        })}
      </p>
      <ul className="proof-uploads__list">
        {items.map((item) => (
          <li key={item.path} className="proof-uploads__item">
            {item.type.startsWith("image/") ? <img src={rawFileUrl(siteId, item.path)} alt="" loading="lazy" /> : <span className="proof-uploads__file g-mono">{item.name.split(".").pop()?.toUpperCase()}</span>}
            <span className="proof-uploads__name">{item.name}</span>
            <span className="g-hint">{bytes(item.size)}</span>
            {item.used ? (
              <Badge tone="insert">{/* i18n: Chip on an upload on Proof: a page uses the file. Short. */ intl.formatMessage({ id: "u7ecju3g", defaultMessage: "Used on a page" })}</Badge>
            ) : (
              <Badge tone="neutral">{/* i18n: Chip on an upload on Proof: no page uses the file, so it can be removed. Short. */ intl.formatMessage({ id: "u6i3kc0n", defaultMessage: "Not used by any page" })}</Badge>
            )}
            {!item.used && may ? (
              <Button size="sm" variant="danger-quiet" icon="trash" busy={busy === item.path} onClick={() => void remove(item)}>
                {/* i18n: Button on an unused upload on Proof that deletes it from the media store for good. Short. */ intl.formatMessage({ id: "d9i30hcj", defaultMessage: "Remove" })}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
