/**
 * Moving the site's files between the repository and the bucket, and
 * changing the bucket's public address: each shows its plan first (how many
 * files, how many places in how many pages, what stays), then runs as a job
 * whose progress and ending show on the Media screen (MoveStatus), and in the
 * activity tray anywhere else. Safe to run again.
 */
import { useState } from "react";
import { useIntl } from "react-intl";
import type { MediaMovePlan, MediaMoveRequest } from "@galley/core/media-storage/contract";
import { api, errorShape } from "@/lib/api";
import { invalidate } from "@/lib/query";
import { useJobs } from "@/lib/stores/jobs";
import { notify } from "@/lib/stores/toasts";
import { Button, Checkbox, ConfirmDialog, Field, Input } from "@/ui";
import { alsoMentionedWords, planWords } from "./moveWords";
import { storageKeys } from "./useMediaStorage";

export function MoveFiles({ siteId, bucket, images, onStarted }: { siteId: string; bucket: boolean; images: boolean; onStarted: () => void }) {
  const intl = useIntl();
  const [request, setRequest] = useState<MediaMoveRequest | null>(null);
  const [plan, setPlan] = useState<MediaMovePlan | null>(null);
  const [keepCopies, setKeepCopies] = useState(false);
  const [address, setAddress] = useState("");
  const [planning, setPlanning] = useState<string | null>(null);

  const ask = async (next: MediaMoveRequest, label: string) => {
    setPlanning(label);
    try {
      setPlan(await api("POST /api/sites/:siteId/media/storage/move/plan", { params: { siteId }, body: next }));
      setRequest(next);
    } catch (error) {
      notify({ tone: "danger", title: /* i18n: Toast title when the plan of a move of the site's files couldn't be made. */ intl.formatMessage({ id: "v9bxc0mk", defaultMessage: "Couldn’t plan it" }), body: errorShape(error).message });
    } finally {
      setPlanning(null);
    }
  };

  const go = async () => {
    if (!request) return;
    const body = request.kind === "move" && request.from === "repository" ? { ...request, keepCopies } : request;
    const job = await api("POST /api/sites/:siteId/media/storage/move", { params: { siteId }, body });
    useJobs.getState().upsert(job);
    setRequest(null);
    // The Media screen shows its progress and how it ends; elsewhere the activity tray does.
    invalidate(storageKeys.status(siteId));
    onStarted();
  };

  return (
    <section className="media-storage__move" aria-label={/* i18n: Screen reader name of the Move files part of the media storage dialog. */ intl.formatMessage({ id: "tm3em1i9", defaultMessage: "Move files" })}>
      <h3 className="g-eyebrow">{/* i18n: Small heading in the media storage dialog over the buttons that move files between the repository and storage. */ intl.formatMessage({ id: "s36jh1wo", defaultMessage: "Move files" })}</h3>
      <div className="app-media-details__actions">
        {images ? (
          <Button size="sm" variant="secondary" busy={planning === "to-images"} onClick={() => void ask({ kind: "move", from: "repository", to: "images" }, "to-images")}>
            {/* i18n: Button in the media storage dialog; asks before moving. Cloudflare Images is a product name. */ intl.formatMessage({ id: "yjtxbtma", defaultMessage: "Move the repository’s pictures to Cloudflare Images…" })}
          </Button>
        ) : null}
        {bucket ? (
          <Button size="sm" variant="secondary" busy={planning === "to"} onClick={() => void ask({ kind: "move", from: "repository", to: "bucket" }, "to")}>
            {/* i18n: Button in the media storage dialog; asks before moving. */ intl.formatMessage({ id: "eu09i2gy", defaultMessage: "Move the repository’s files to the bucket…" })}
          </Button>
        ) : null}
        {images ? (
          <Button size="sm" variant="secondary" busy={planning === "back-images"} onClick={() => void ask({ kind: "move", from: "images", to: "repository" }, "back-images")}>
            {/* i18n: Button in the media storage dialog: bring the pictures kept in Cloudflare Images back into the repository; asks first. Images is Cloudflare Images. */ intl.formatMessage({ id: "qno9w89b", defaultMessage: "Bring the pictures in Images back…" })}
          </Button>
        ) : null}
        {bucket ? (
          <Button size="sm" variant="secondary" busy={planning === "back"} onClick={() => void ask({ kind: "move", from: "bucket", to: "repository" }, "back")}>
            {/* i18n: Button in the media storage dialog: bring the files kept in the bucket back into the repository; asks first. */ intl.formatMessage({ id: "n9chmxlf", defaultMessage: "Bring the bucket’s files back…" })}
          </Button>
        ) : null}
      </div>
      {bucket ? <form
        className="media-storage__address"
        onSubmit={(event) => {
          event.preventDefault();
          if (address.trim()) void ask({ kind: "address", store: "bucket", publicUrl: address.trim() }, "address");
        }}
      >
        <Field
          // i18n: Label of the box for a new address of the bucket's files, in the media storage dialog.
          label={intl.formatMessage({ id: "c9r9n2e5", defaultMessage: "Change the public address" })}
          // i18n: Under “Change the public address” in the media storage dialog.
          hint={intl.formatMessage({ id: "xvcag9u9", defaultMessage: "When the bucket gets a new address, such as a custom domain: every page is updated to it." })}
        >
          <Input mono size="sm" value={address} /* i18n-ignore: a sample address */ placeholder="https://media.example.com" onChange={(event) => setAddress(event.target.value)} />
        </Field>
        <Button size="sm" variant="secondary" type="submit" busy={planning === "address"} disabled={!address.trim()}>
          {/* i18n: Button beside the new public address in the media storage dialog; shows what would change before anything does. */ intl.formatMessage({ id: "p0h20ffh", defaultMessage: "Check what changes…" })}
        </Button>
      </form> : null}
      <ConfirmDialog
        open={request !== null && plan !== null}
        onClose={() => setRequest(null)}
        title={
          plan?.kind === "address"
            ? /* i18n: Title of the dialog before every page changes to the bucket's new address. */ intl.formatMessage({ id: "ekjd8012", defaultMessage: "Use the new address?" })
            : plan?.to === "repository"
              ? /* i18n: Title of the dialog before files kept in the bucket or Cloudflare Images come back into the repository. */ intl.formatMessage({ id: "jetddesr", defaultMessage: "Bring the files back to the repository?" })
              : plan?.to === "images"
                ? /* i18n: Title of the dialog before the repository's pictures move to Cloudflare Images (a product name). */ intl.formatMessage({ id: "d11r6xhf", defaultMessage: "Move the pictures to Cloudflare Images?" })
                : /* i18n: Title of the dialog before the repository's files move to the bucket. */ intl.formatMessage({ id: "c4ztf1xj", defaultMessage: "Move the files to the bucket?" })
        }
        body={
          plan ? (
            <>
              <p>{planWords(plan)}</p>
              {alsoMentionedWords(plan) ? <p>{alsoMentionedWords(plan)}</p> : null}
              {plan.kind === "move" && plan.from === "repository" ? <Checkbox label={/* i18n: Checkbox in the dialog before moving files out of the repository: don't remove them from it. */ intl.formatMessage({ id: "k1bdfc5y", defaultMessage: "Keep the repository’s copies too" })} checked={keepCopies} onChange={setKeepCopies} /> : null}
            </>
          ) : null
        }
        confirmLabel={
          plan?.kind === "address"
            ? /* i18n: Confirm button of the dialog before changing the bucket's address. Short. */ intl.formatMessage({ id: "lx75t7ba", defaultMessage: "Use it" })
            : /* i18n: Confirm button of the dialog before a move of the site's files. Short. */ intl.formatMessage({ id: "lacg21mr", defaultMessage: "Move them" })
        }
        // i18n: The confirm button while a move of the site's files starts. Short.
        busyLabel={intl.formatMessage({ id: "armsougy", defaultMessage: "Starting" })}
        // i18n: Cancel button of the dialog before a move of the site's files. Short.
        cancelLabel={intl.formatMessage({ id: "hdupij9d", defaultMessage: "Not now" })}
        // i18n: Error title in the dialog when a move of the site's files couldn't start.
        errorTitle={intl.formatMessage({ id: "ww8kzhus", defaultMessage: "Couldn’t start" })}
        onConfirm={go}
      />
    </section>
  );
}
