/**
 * What a publish result means, in the words voice.md gives each outcome.
 * Every claim comes from the result: "live" only when it was sent, "review"
 * only when a request exists.
 */
import type { PublishConfig, PublishMode, PublishResult } from "@galley/core/types";
import { currentIntl } from "@/lib/intl";

export type PublishOutcomeKind =
  | "published"
  | "saved-local"
  | "not-sent"
  | "review"
  | "review-not-sent"
  | "nothing"
  | "failed"
  /**
   * Paused before anything was committed: the repository has newer versions. "Get the latest", then publish again —
   * or, when they change a file that is changed here too, discard that change first (Proof shows it).
   */
  | "behind"
  /** "Send now" outcomes: versions published here reached the host, there was nothing waiting, or they still didn't go. */
  | "sent"
  | "nothing-to-send"
  | "send-failed";

export interface PublishOutcome {
  kind: PublishOutcomeKind;
  tone: "success" | "warning" | "danger" | "neutral";
  /** No full stop (a toast or dialog title). */
  title: string;
  /** Sentences, with full stops. */
  body: string;
  /** Technical detail for the disclosure. */
  detail?: string;
  /** A link to the review request. */
  reviewUrl?: string;
  /** Whether trying the same publish again can help (the changes are still waiting). */
  canRetry: boolean;
  /** Whether "Try sending again" can help: versions are saved here but haven't reached the host. */
  canSend?: boolean;
  /** Whether "Get the latest" is the way on: the repository has newer versions, nothing was published here, and nothing here is in their way. */
  canGetLatest?: boolean;
  /** Whether Proof is the way on: a change here has to be discarded before the newer versions can come in, and Proof shows it. */
  canReview?: boolean;
}

// i18n-server-text: the server's English refusals when nothing differs from what is published, matched to say so in this editor's words.
const NOTHING = /nothing to publish|none of those files|match the last published/i;

/**
 * Whether publishing only records a version here: nothing is pushed to a
 * code host or sent for review, and no deploy host is set up (`online`).
 */
export function savesHereOnly(config: PublishConfig | undefined, online: boolean): boolean {
  return !online && config?.mode !== "pull-request" && !(config?.push && config.remote);
}

/**
 * `message`: the note the version was published with ("" when there was none). `hosted`: a hosted install
 * records versions in this editor, on its server — not on "this computer". `online`: the site is online
 * through a deploy host, so a version saved here goes live from here, and "they stay here" isn't said.
 */
export function publishOutcome(
  result: PublishResult,
  { message, mode, hosted = false, online = false }: { message: string; mode: PublishMode; hosted?: boolean; online?: boolean },
): PublishOutcome {
  const intl = currentIntl();
  const count = result.files.length;
  if (!result.ok) {
    // i18n-server-text: tests the server's English error with NOTHING.
    if (NOTHING.test(result.error ?? "")) {
      return {
        kind: "nothing",
        tone: "neutral",
        // i18n: Heading in the Publish dialog when nothing differs from what is published. No full stop: the dialog adds one.
        title: intl.formatMessage({ id: "l9li1xet", defaultMessage: "Nothing to publish" }),
        // i18n: Under “Nothing to publish.” in the Publish dialog.
        body: intl.formatMessage({ id: "ftfnl8zw", defaultMessage: "Everything here already matches the live site." }),
        canRetry: false,
      };
    }
    if (result.behind) {
      // The heading says what happened to the publish; the engine's words say why, and the way on.
      const inTheWay = (result.inTheWay?.length ?? 0) > 0;
      const body =
        result.error ??
        /* i18n: In the Publish dialog under “Publishing is paused.”, when the site's repository has versions this copy doesn't have yet. */ intl.formatMessage({
          id: "fsone2vf",
          defaultMessage: "The repository has newer versions than this copy, so nothing was published and nothing was overwritten. Your edits are safe. Get the latest versions, then publish again.",
        });

      // A change here that the newer versions change too: getting the latest would be refused, so Proof is offered instead.
      return {
        kind: "behind",
        tone: "warning",
        // i18n: Heading in the Publish dialog when the site's repository has newer versions, so nothing was published. No full stop: the dialog adds one.
        title: intl.formatMessage({ id: "phrgx0g5", defaultMessage: "Publishing is paused" }),
        body,
        detail: result.detail,
        canRetry: false,
        ...(inTheWay ? { canReview: true } : { canGetLatest: true }),
      };
    }
    return {
      kind: "failed",
      tone: "danger",
      // i18n: Heading in the Publish dialog when publishing failed. No full stop: the dialog adds one.
      title: intl.formatMessage({ id: "y6jqivrd", defaultMessage: "Couldn’t publish" }),
      body:
        result.error === undefined
          ? /* i18n: In the Publish dialog under “Couldn’t publish.”, when there is no reason to give. */ intl.formatMessage({ id: "n1adiloe", defaultMessage: "The publish didn’t finish. Your changes are safe here." })
          : /* i18n: In the Publish dialog under “Couldn’t publish.”. {reason} is why, in the server's own words (one or more sentences). */ intl.formatMessage({ id: "gseppilu", defaultMessage: "{reason} Your changes are safe here." }, { reason: result.error }),
      detail: result.detail,
      canRetry: true,
    };
  }
  if (result.pullRequestUrl || (mode === "pull-request" && result.pushed)) {
    return {
      kind: "review",
      tone: "success",
      // i18n: Heading in the Publish dialog after Send for review sent the changes to a developer. No full stop: the dialog adds one.
      title: intl.formatMessage({ id: "vmtlfgfr", defaultMessage: "Sent for review" }),
      body: message
        ? /* i18n: In the Publish dialog under “Sent for review.”. {note} is the note the person wrote for Version history. */ intl.formatMessage({ id: "ky134gxg", defaultMessage: "A developer can approve “{note}” before it goes live." }, { note: message })
        : /* i18n: In the Publish dialog under “Sent for review.”, when the person wrote no note. */ intl.formatMessage({ id: "es5vit97", defaultMessage: "A developer can approve “these changes” before it goes live." }),
      ...(result.pullRequestUrl ? { reviewUrl: result.pullRequestUrl } : {}),
      canRetry: false,
    };
  }
  if (result.pushError) {
    // Review mode keeps the changes waiting here when sending fails; a direct publish has already made the version.
    const review = mode === "pull-request";
    return {
      kind: review ? "review-not-sent" : "not-sent",
      tone: "warning",
      title: review
        ? /* i18n: Heading in the Publish dialog when Send for review couldn't reach the code host. No full stop: the dialog adds one. */ intl.formatMessage({ id: "zkaymq4m", defaultMessage: "Couldn’t send for review" })
        : /* i18n: Heading in the Publish dialog when a version was published here but didn't reach the site's host. No full stop: the dialog adds one. */ intl.formatMessage({ id: "f3gdwaty", defaultMessage: "Saved, not live yet" }),
      body: review
        ? /* i18n: In the Publish dialog under “Couldn’t send for review.”. {reason} is why, in the server's own words. */ intl.formatMessage({ id: "hcgv9cw0", defaultMessage: "{reason} Your changes are still here, waiting." }, { reason: result.pushError })
        : intl.formatMessage(
            /* i18n: In the Publish dialog under “Saved, not live yet.”. {count} is how many changes were published; {reason} is why
               they didn't reach the host, in the server's own words. */
            {
              id: "f4pbxb93",
              defaultMessage:
                "{count, plural, one {Your # change is recorded here as a new version but didn’t reach the site’s host.} other {Your # changes are recorded here as a new version but didn’t reach the site’s host.}} {reason}",
            },
            { count, reason: result.pushError },
          ),
      detail: result.detail,
      canRetry: review,
      canSend: !review,
    };
  }
  if (result.pushed) {
    return {
      kind: "published",
      tone: "success",
      // i18n: Toast or dialog heading after a publish went live. No full stop.
      title: intl.formatMessage({ id: "b3v22e0x", defaultMessage: "Published" }),
      body: intl.formatMessage(
        // i18n: Under “Published” after a publish went live. {count} is how many changes were published.
        { id: "wiqq1xjb", defaultMessage: "{count, plural, one {# change is live.} other {# changes are live.}} The site usually updates within a minute." },
        { count },
      ),
      canRetry: false,
    };
  }
  if (online) {
    return {
      kind: "saved-local",
      tone: "success",
      // i18n: Toast or dialog heading after a publish on a site that is online through a deploy host (it goes live from here). No full stop.
      title: intl.formatMessage({ id: "de9cz62r", defaultMessage: "Published" }),
      body: intl.formatMessage(
        // i18n: Under “Published” on a site that is online through a deploy host; a note on putting it live follows. {count} is how many changes were published.
        { id: "xscprlms", defaultMessage: "{count, plural, one {# change is saved as a new version.} other {# changes are saved as a new version.}}" },
        { count },
      ),
      canRetry: false,
    };
  }
  return {
    kind: "saved-local",
    tone: "success",
    title: intl.formatMessage(
      /* i18n: Toast or dialog heading after a publish on a site with no host: the version is kept where Galley runs. {place} is
         hosted when this editor runs on a server, other on a person's own computer. No full stop. */
      { id: "ltn9zwwy", defaultMessage: "Published {place, select, hosted {in this editor} other {on this computer}}" },
      { place: hosted ? "hosted" : "other" },
    ),
    body: intl.formatMessage(
      // i18n: Under “Published on this computer” (or “in this editor”) on a site with no host. {count} is how many changes were published.
      {
        id: "fabw8vqx",
        defaultMessage:
          "{count, plural, one {# change is saved as a new version. This site isn’t set up to send versions to a host, so they stay here.} other {# changes are saved as a new version. This site isn’t set up to send versions to a host, so they stay here.}}",
      },
      { count },
    ),
    canRetry: false,
  };
}

/**
 * What "Send now" (POST …/send) achieved, in the same plain words. `waiting`
 * is how many versions were known to be waiting before sending, when known.
 */
export function sendOutcome(result: PublishResult, { waiting = 0 }: { waiting?: number } = {}): PublishOutcome {
  const intl = currentIntl();
  if (result.ok && result.pushed) {
    if (waiting === 0 && result.files.length === 0) {
      return {
        kind: "nothing-to-send",
        tone: "neutral",
        // i18n: Toast or dialog heading after Send now, when every published version had already reached the site's host. No full stop.
        title: intl.formatMessage({ id: "db1c7r2j", defaultMessage: "Nothing to send" }),
        // i18n: Under “Nothing to send” after Send now.
        body: intl.formatMessage({ id: "z89f4wda", defaultMessage: "Everything published here has already reached the site’s host." }),
        canRetry: false,
      };
    }
    return {
      kind: "sent",
      tone: "success",
      // i18n: Toast or dialog heading after Send now got published versions to the site's host. No full stop.
      title: intl.formatMessage({ id: "t1eq2w9v", defaultMessage: "Sent" }),
      body:
        waiting > 0
          ? intl.formatMessage(
              // i18n: Under “Sent” after Send now. {count} is how many versions were waiting to be sent.
              { id: "i1peif8j", defaultMessage: "{count, plural, one {# version published here has reached the site’s host.} other {# versions published here have reached the site’s host.}} The site usually updates within a minute." },
              { count: waiting },
            )
          : /* i18n: Under “Sent” after Send now, when how many versions were waiting isn't known. */ intl.formatMessage({ id: "phx2jpgn", defaultMessage: "The versions published here have reached the site’s host. The site usually updates within a minute." }),
      canRetry: false,
    };
  }
  const reason = result.pushError ?? result.error;
  if (result.pushError || (result.ok && !result.pushed)) {
    return {
      kind: "send-failed",
      tone: "warning",
      // i18n: Toast or dialog heading when Send now didn't get the published versions to the site's host. No full stop.
      title: intl.formatMessage({ id: "tm1muc3j", defaultMessage: "Couldn’t send" }),
      body: reason
        ? /* i18n: Under “Couldn’t send” after Send now. {reason} is why, in the server's own words. */ intl.formatMessage({ id: "f9i74by5", defaultMessage: "{reason} The versions stay saved here, ready to send." }, { reason })
        : /* i18n: Under “Couldn’t send” after Send now, when there is no reason to give. */ intl.formatMessage({ id: "zq2owi1q", defaultMessage: "The versions stay saved here, ready to send." }),
      detail: result.detail,
      canRetry: false,
      canSend: true,
    };
  }
  return {
    kind: "send-failed",
    tone: "danger",
    // i18n: Toast or dialog heading when Send now failed. No full stop.
    title: intl.formatMessage({ id: "ih94v68m", defaultMessage: "Couldn’t send" }),
    body:
      reason === undefined
        ? /* i18n: Under “Couldn’t send” when Send now failed and there is no reason to give. */ intl.formatMessage({ id: "yql62q5p", defaultMessage: "Sending didn’t finish. The versions stay saved here." })
        : /* i18n: Under “Couldn’t send” when Send now failed. {reason} is why, in the server's own words. */ intl.formatMessage({ id: "ponhqtmy", defaultMessage: "{reason} The versions stay saved here." }, { reason }),
    detail: result.detail,
    canRetry: false,
    canSend: false,
  };
}
