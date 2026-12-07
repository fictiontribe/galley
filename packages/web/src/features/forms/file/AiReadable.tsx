/**
 * One quiet line for a site that got the site kit before it could publish
 * the version AI assistants read (markdown copies of the pages, llms.txt):
 * a button that runs only that step of "Set it up for me" — the kit's build
 * step in astro.config and src/data/visibility.json, as pending changes.
 */
import { useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import type { Job } from "@galley/core/types";
import { errorShape } from "@/lib/api";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { Button } from "@/ui";
import { useMayBuild } from "@/lib/may";
import { message } from "@/lib/intl";
import { startKitSetup, useKitStatus } from "./kit";

/** In place of "Turn it on", for someone whose role doesn't include changing the site's code. */
/* i18n: Forms: in place of the “Turn it on” button for the AI-readable version of the site, for a Contributor (whose role
   doesn't include build mode). Editor and owner are roles. */
export const AI_READABLE_BY_OTHERS = message({ id: "u73jste6", defaultMessage: "An editor or owner can turn it on." });

export function AiReadableOffer() {
  const intl = useIntl();
  const navigate = useNavigate();
  const siteId = useSite((s) => s.detail?.id ?? "");
  const status = useKitStatus(siteId);
  const [busy, setBusy] = useState(false);
  const mayBuild = useMayBuild();
  const step = status.data?.steps.find((candidate) => candidate.id === "visibility");
  if (!status.data?.kit || !status.data.buildAllowed || step?.state !== "ready") return null;
  const ended = (done: Job) => {
    setBusy(false);
    if (done.state === "error") {
      notify({
        tone: "danger",
        // i18n: Toast title when turning on the AI-readable version of the site failed.
        title: intl.formatMessage({ id: "jkux416k", defaultMessage: "Couldn’t turn it on" }),
        body: done.detail ?? /* i18n: Toast body when a set-up step failed without saying why. */ intl.formatMessage({ id: "m4sg92hj", defaultMessage: "Nothing was changed." }),
      });
    } else {
      notify({
        tone: done.output ? "warning" : "success",
        // i18n: Toast title once the site publishes a version AI assistants can read (plain copies of its pages and a contents file); the changes wait in Proof.
        title: intl.formatMessage({ id: "wl8wn9ra", defaultMessage: "The AI-readable version is on" }),
        body: done.detail,
        ...(done.output ? { detail: done.output } : {}),
        action: { label: /* i18n: Toast button that opens Proof, the screen of changes waiting to be published. Short. */ intl.formatMessage({ id: "udnzphrs", defaultMessage: "Open Proof" }), onClick: () => navigate(`/sites/${siteId}/proof`) },
        duration: 12000,
      });
    }
  };
  const run = async () => {
    setBusy(true);
    try {
      await startKitSetup(siteId, ended, "visibility");
    } catch (error) {
      setBusy(false);
      notify({ tone: "danger", title: /* i18n: Toast title when turning on the AI-readable version of the site couldn't start; the body is the server's reason. */ intl.formatMessage({ id: "v3orjuy0", defaultMessage: "Couldn’t turn it on" }), body: errorShape(error).message });
    }
  };
  return (
    <p className="kit-quiet">
      <span>
        {/* i18n: Forms: a quiet line under the list of forms, offering to publish copies of the site's pages for AI assistants (such as ChatGPT); a “Turn it on” button follows. */ intl.formatMessage({
          id: "ps9zc22h",
          defaultMessage: "Also publish a version AI assistants can read: a plain copy of each page and a contents file for them.",
        })}
      </span>
      {/* Turning it on writes the site's code (build mode). */}
      {mayBuild ? (
        <Button
          size="sm"
          variant="quiet"
          busy={busy}
          // i18n: Forms: the “Turn it on” button for the AI-readable version while it works.
          busyLabel={intl.formatMessage({ id: "bc89dyc8", defaultMessage: "Turning it on…" })}
          onClick={() => void run()}
        >
          {/* i18n: Forms: button that turns on the AI-readable version of the site, as changes waiting in Proof. Short. */ intl.formatMessage({ id: "muu6mkle", defaultMessage: "Turn it on" })}
        </Button>
      ) : (
        <span className="g-hint">{intl.formatMessage(AI_READABLE_BY_OTHERS)}</span>
      )}
    </p>
  );
}
