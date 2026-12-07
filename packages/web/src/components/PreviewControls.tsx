import { useIntl } from "react-intl";
import { notify } from "@/lib/stores/toasts";
import { usePreview, usePreviewStatus } from "@/lib/stores/preview";
import { errorShape } from "@/lib/api";
import { Button } from "@/ui";

/** Start (or restart, after it stopped on a problem) a site's preview that isn't running. Restart and Stop while it runs are in the palette. */
export function PreviewActions({ siteId, size = "sm" }: { siteId: string; size?: "sm" | "md" }) {
  const intl = useIntl();
  const status = usePreviewStatus(siteId);
  const pending = usePreview((s) => s.pending[siteId]);
  const run = usePreview((s) => s.run);
  const state = status?.state ?? "idle";
  const act = (action: "start" | "restart") =>
    run(siteId, action).catch((error: unknown) =>
      notify({
        tone: "danger",
        // i18n: Toast title when the site's preview (its own dev server) fails to start; the body is the reason. Preview is a glossary term.
        title: intl.formatMessage({ id: "wpim8p2d", defaultMessage: "Couldn’t start the preview" }),
        body: errorShape(error).message,
        detail: errorShape(error).detail,
      }),
    );

  return (
    <Button size={size} variant="secondary" icon="play" busy={pending === "start"} busyLabel={/* i18n: The Start preview button while the preview starts. Keep it short. */ intl.formatMessage({ id: "dbkmldnn", defaultMessage: "Starting" })} onClick={() => void act(state === "error" ? "restart" : "start")}>
      {state === "error"
        ? /* i18n: Button that starts the site's preview again after it stopped on a problem. Preview is a glossary term. Keep it short. */ intl.formatMessage({ id: "jwwpxf71", defaultMessage: "Restart preview" })
        : /* i18n: Button that starts the site's preview (its own dev server) when it isn't running. Preview is a glossary term. Keep it short. */ intl.formatMessage({ id: "lzai2n8u", defaultMessage: "Start preview" })}
    </Button>
  );
}
