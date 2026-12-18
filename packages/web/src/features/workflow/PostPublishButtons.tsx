import { lazy, Suspense, useState } from "react";
import { useIntl } from "react-intl";
import { useChanges } from "@/lib/stores/changes";
import { Button } from "@/ui";
import type { PublishPostMode } from "./PublishPostDialog";

const PublishPostDialog = lazy(() => import("./PublishPostDialog"));

/** The top bar's buttons on a post's own screen: Schedule… and Publish, for that post alone. A scheduled post offers Reschedule… and Publish now. */
export function PostPublishButtons({ siteId, path, url }: { siteId: string; path: string; url?: string | null }) {
  const intl = useIntl();
  const post = useChanges((s) => s.pending?.posts.find((item) => item.entry === path) ?? null);
  // Its file waits with the site's, such as a page that moved with its folder while the settings file that moves it waits.
  const inProof = useChanges((s) => s.pending?.site.files.some((file) => file.path === path) ?? false);
  const [mode, setMode] = useState<PublishPostMode | null>(null);
  const held = post?.file.kind === "held";
  const nothing = post
    ? undefined
    : inProof
      ? intl.formatMessage(
          // i18n: Tooltip of the disabled Publish and Schedule buttons on a page's screen when the page's file waits in Proof with the site's own changes (settings, code), so it publishes from there. Proof is a screen name (glossary term).
          { id: "o7a07woz", defaultMessage: "This waits in Proof with the site's own changes. Publish it from Proof." },
        )
      : intl.formatMessage(
          // i18n: Tooltip of the disabled Publish and Schedule buttons on a post's screen when nothing in the post waits to be published.
          { id: "su8q0l45", defaultMessage: "Nothing in this post waits to be published" },
        );

  return (
    <>
      <Button variant="secondary" size="sm" disabled={!post} title={nothing} onClick={() => setMode("schedule")}>
        {held
          ? /* i18n: Top bar button on a scheduled post's screen that moves it to another time. */ intl.formatMessage({ id: "qtkwyyej", defaultMessage: "Reschedule…" })
          : /* i18n: Top bar button on a post's screen that schedules that post alone. */ intl.formatMessage({ id: "tkk8kwgk", defaultMessage: "Schedule…" })}
      </Button>
      <Button variant="primary" size="sm" disabled={!post} title={nothing} onClick={() => setMode("now")}>
        {held
          ? /* i18n: Top bar button on a scheduled post's screen that publishes it now, before its time. */ intl.formatMessage({ id: "f2y7nmms", defaultMessage: "Publish now" })
          : /* i18n: Top bar button (a verb) on a post's screen that publishes that post alone, with the new images it uses. */ intl.formatMessage({ id: "lfhktnxu", defaultMessage: "Publish" })}
      </Button>
      {mode ? (
        <Suspense fallback={null}>
          <PublishPostDialog siteId={siteId} path={path} url={url} mode={mode} open onClose={() => setMode(null)} />
        </Suspense>
      ) : null}
    </>
  );
}
