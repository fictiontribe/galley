import { useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import type { PendingResponse, PostPendingView } from "@galley/core/workflow/types";
import { invalidate } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Button, ConfirmDialog } from "@/ui";

/**
 * What discarding a waiting post takes: its own file and the new media only
 * it uses. New media another waiting post or a site file uses stays.
 */
export function discardOf(pending: PendingResponse, post: PostPendingView): { paths: string[]; kept: number } {
  const others = pending.posts.filter((item) => item.entry !== post.entry);
  const shared = (path: string) => others.some((item) => item.uses.some((file) => file.path === path) || item.media.some((file) => file.path === path)) || pending.site.files.some((file) => file.path === path);
  const media = [...new Map([...post.media, ...post.uses].map((file) => [file.path, file])).values()];
  const only = media.filter((file) => !shared(file.path)).map((file) => file.path);
  return { paths: [post.entry, ...only], kept: media.length - only.length };
}

/** The top bar's Discard changes… on a post's own screen: that post's work, after a confirmation. It is off for a scheduled post, which is unscheduled first. */
export function PostDiscardButton({ siteId, path }: { siteId: string; path: string }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const pending = useChanges((s) => s.pending);
  const discard = useChanges((s) => s.discard);
  const post = pending?.posts.find((item) => item.entry === path) ?? null;
  const [open, setOpen] = useState(false);
  const held = post?.file.kind === "held";
  const state = post?.file.kind === "waiting" ? post.file.change.status : "modified";
  const scope = pending && post ? discardOf(pending, post) : { paths: [path], kept: 0 };
  const title = post?.title ?? path;
  const blocked = !post
    ? intl.formatMessage(
        // i18n: Tooltip of the disabled Discard changes button on a post's screen when nothing in the post waits to be published.
        { id: "clwydot4", defaultMessage: "Nothing in this post waits to be published" },
      )
    : held
      ? intl.formatMessage(
          // i18n: Tooltip of the disabled Discard changes button on a post that is in a scheduled release. Unschedule is the button on Proof's list of scheduled releases.
          { id: "szowmxo3", defaultMessage: "It is in a scheduled release. Unschedule it first, then discard its changes." },
        )
      : undefined;

  return (
    <>
      <Button variant="danger-quiet" size="sm" disabled={blocked !== undefined} title={blocked} onClick={() => setOpen(true)}>
        {/* i18n: Top bar button on a post's screen that throws away that post's unpublished work, after a confirmation. */ intl.formatMessage({ id: "vbbwr0kt", defaultMessage: "Discard changes…" })}
      </Button>
      {open && post && !held ? (
        <ConfirmDialog
          open
          onClose={() => setOpen(false)}
          title={intl.formatMessage(
            /* i18n: Title of the dialog that discards a post's unpublished work. {state} is added (the post is new), deleted (it was
               deleted) or modified. {title} is the post's title. */
            { id: "gf1efp54", defaultMessage: "{state, select, added {Discard “{title}”?} deleted {Bring back “{title}”?} other {Discard the changes to “{title}”?}}" },
            { state, title },
          )}
          body={intl.formatMessage(
            /* i18n: Body of that dialog: what goes and what stays. {count} is how many new images or files only this post uses, which go
               with it; {kept} how many new ones it uses that another page, post or site file uses too, which stay. */
            {
              id: "flqo1qj4",
              defaultMessage:
                "{state, select, added {It isn’t live, so it goes{count, plural, =0 {.} =1 {, with the 1 new file only it uses.} other {, with the # new files only it uses.}}} deleted {The deletion is undone. It stays on the site as it is live now.} other {It goes back to its live version{count, plural, =0 {.} =1 {, and the 1 new file only it uses goes.} other {, and the # new files only it uses go.}}}}{kept, plural, =0 {} =1 { 1 new file it shares with other work stays.} other { # new files it shares with other work stay.}}",
            },
            { state, count: scope.paths.length - 1, kept: scope.kept },
          )}
          confirmLabel={
            state === "deleted"
              ? /* i18n: Confirm button of the dialog that undoes a post's deletion. */ intl.formatMessage({ id: "iqz579g9", defaultMessage: "Bring it back" })
              : /* i18n: Confirm button of the dialog that discards a post's unpublished work. */ intl.formatMessage({ id: "ba91rvaz", defaultMessage: "Discard" })
          }
          // i18n: That dialog's confirm button while the work is being discarded.
          busyLabel={intl.formatMessage({ id: "wj0tfuy5", defaultMessage: "Discarding…" })}
          // i18n: Error heading in that dialog when discarding failed.
          errorTitle={intl.formatMessage({ id: "ke3t4w6y", defaultMessage: "Couldn’t discard" })}
          onConfirm={async () => {
            await discard(scope.paths);
            invalidate(keys.entry(siteId, path));
            notify({
              tone: "neutral",
              title:
                state === "deleted"
                  ? /* i18n: Toast after a post's deletion was undone. {title} is its title. */ intl.formatMessage({ id: "ufa5jyox", defaultMessage: "“{title}” is back" }, { title })
                  : /* i18n: Toast after a post's unpublished work was discarded. {title} is its title. */ intl.formatMessage({ id: "zi9rts4d", defaultMessage: "Discarded the changes to “{title}”" }, { title }),
            });
            // A new post is gone: its collection is where to go on.
            if (state === "added" && post.file.kind === "waiting") navigate(post.file.change.collection ? `/sites/${siteId}/c/${encodeURIComponent(post.file.change.collection)}` : `/sites/${siteId}`);
          }}
        />
      ) : null}
    </>
  );
}
