/** What Version history says about this copy and the repository (pure, so each state can be checked on its own). */
import type { GitStatus } from "@galley/core/types";
import { relativeTime, saidAsDate } from "@/lib/format";
import { currentIntl, message } from "@/lib/intl";

/**
 * How long a successful look still counts when a newer one failed. Older
 * than this, the line says when it last knew instead of "in step": it never
 * says all is well on the strength of an old look.
 */
export const FRESH_MS = 10 * 60_000;

/** "review": a change here is in the newer versions' way, so the way on is Proof (which shows it), not a "Get latest" that would be refused. */
export type SyncAction = "get-latest" | "review" | "send" | "retry" | null;

export interface SyncLine {
  text: string;
  tone: "success" | "warning" | "neutral";
  action: SyncAction;
  /** Still finding out: nothing to act on yet. */
  checking?: boolean;
}

export interface SyncLineOptions {
  /** A look is on its way and no answer has come back since the screen opened. */
  checking: boolean;
  /** The look itself couldn't be asked for (the app's server didn't answer): its plain message. */
  lookFailed?: string | null;
  mayGetLatest: boolean;
  maySend: boolean;
  /** A hosted editor (versions are kept in this editor): a look that fails is worth a warning. On a person's own computer (versions are kept there) it fails quietly. */
  hosted: boolean;
  now?: number;
}

const withStop = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/* i18n: Two whole sentences of the Version history status line, one after the other: {first} and then
   {next}. Join them the way your language puts one sentence after another (Japanese and Chinese: with no
   space). */
const NEXT_SENTENCE = message({ id: "sctqzpc9", defaultMessage: "{first} {next}" });

/** Whole sentences, each its own message (or the server's own words), said one after another as the language joins them. */
function sentences(...parts: (string | null)[]): string {
  const [head = "", ...rest] = parts.filter((part): part is string => Boolean(part));
  return rest.reduce((first, next) => currentIntl().formatMessage(NEXT_SENTENCE, { first, next }), head);
}

export function syncLine(status: GitStatus | null, options: SyncLineOptions): SyncLine {
  const intl = currentIntl();
  const now = options.now ?? Date.now();

  if (status && !status.hasRemote) {
    return {
      text: options.hosted
        ? /* i18n: Version history status line on a hosted editor when the site has no repository to send versions to. */ intl.formatMessage({ id: "ld1xxk8n", defaultMessage: "Versions are kept in this editor only — they aren’t backed up or shared anywhere." })
        : /* i18n: Version history status line on a person's own computer when the site has no repository to send versions to. */ intl.formatMessage({ id: "mfbanz80", defaultMessage: "Versions are kept on this computer only — they aren’t backed up or shared anywhere." }),
      tone: "neutral",
      action: null,
    };
  }
  if (options.checking) {
    return {
      // i18n: Version history status line while the app looks at the site's repository (on its code host) for newer versions.
      text: intl.formatMessage({ id: "vc61qjxg", defaultMessage: "Checking the repository…" }),
      tone: "neutral",
      action: null,
      checking: true,
    };
  }
  const problem = options.lookFailed ?? status?.checkProblem ?? null;
  const knownAt = status?.checkedAt ? Date.parse(status.checkedAt) : NaN;
  const known = Number.isFinite(knownAt);
  const fresh = known && now - knownAt <= FRESH_MS;
  const asDate = known && saidAsDate(knownAt, now);
  const when = known ? relativeTime(knownAt, now) : "";

  if (!status || (problem && !fresh)) {
    const last = !known
      ? null
      : asDate
        ? intl.formatMessage(
            // i18n: Version history status line, after “Couldn’t check the repository.” and the reason. {date} is a date and time, such as “12 Mar, 14:05”.
            { id: "gk8y66t8", defaultMessage: "It was last checked {date}." },
            { date: when },
          )
        : intl.formatMessage(
            // i18n: Version history status line, after “Couldn’t check the repository.” and the reason. {when} is a time just past, such as “2 min ago” or “yesterday”.
            { id: "m51rkdv8", defaultMessage: "It was last checked {when}." },
            { when },
          );

    return {
      text: sentences(
        // i18n: Version history status line when the app couldn't look at the site's repository for newer versions. The reason, from the server, may follow.
        intl.formatMessage({ id: "c38q5lni", defaultMessage: "Couldn’t check the repository." }),
        problem ? withStop(problem) : null,
        last,
      ),
      tone: options.hosted ? "warning" : "neutral",
      action: "retry",
    };
  }
  if (status.inTheWay?.kind === "separate-ways") return { text: status.inTheWay.message, tone: "warning", action: null };
  if (status.behind > 0) {
    const count = status.behind;
    const waiting = !known
      ? intl.formatMessage(
          // i18n: Version history status line: versions published elsewhere (in the site's repository) that this copy hasn't brought in yet.
          { id: "v89floug", defaultMessage: "{count, plural, one {# newer version is waiting in the repository.} other {# newer versions are waiting in the repository.}}" },
          { count },
        )
      : asDate
        ? intl.formatMessage(
            /* i18n: Version history status line: versions published elsewhere (in the site's repository) that this copy
               hasn't brought in yet. {date} is when the app last looked, a date and time such as “12 Mar, 14:05”. */
            { id: "ib9bobk7", defaultMessage: "{count, plural, one {# newer version is waiting in the repository (checked {date}).} other {# newer versions are waiting in the repository (checked {date}).}}" },
            { count, date: when },
          )
        : intl.formatMessage(
            /* i18n: Version history status line: versions published elsewhere (in the site's repository) that this copy
               hasn't brought in yet. {when} is when the app last looked, a time just past such as “2 min ago” or “yesterday”. */
            { id: "uqi6ew75", defaultMessage: "{count, plural, one {# newer version is waiting in the repository (checked {when}).} other {# newer versions are waiting in the repository (checked {when}).}}" },
            { count, when },
          );
    const what = status.inTheWay
      ? status.inTheWay.message
      : options.mayGetLatest
        ? null
        : /* i18n: Version history status line, after “# newer versions are waiting in the repository.”, for someone whose role can't bring them in. Editor and owner are roles. */ intl.formatMessage({ id: "ebqxji8u", defaultMessage: "An editor or owner can bring them in." });

    return { text: sentences(waiting, what), tone: "warning", action: status.inTheWay ? "review" : options.mayGetLatest ? "get-latest" : null };
  }
  if (status.ahead > 0) {
    return {
      text: intl.formatMessage(
        // i18n: Version history status line: versions published in this copy that haven't reached the site's repository (on its code host) yet.
        { id: "ov67t7y7", defaultMessage: "{count, plural, one {# version published here hasn’t been sent to the repository yet.} other {# versions published here haven’t been sent to the repository yet.}}" },
        { count: status.ahead },
      ),
      tone: "warning",
      action: options.maySend ? "send" : null,
    };
  }
  return {
    text: !known
      ? /* i18n: Version history status line: this copy matches the site's repository. */ intl.formatMessage({ id: "oec77jvk", defaultMessage: "In step with the repository. Everything published is here." })
      : asDate
        ? intl.formatMessage(
            // i18n: Version history status line: this copy matches the site's repository. {date} is when the app last looked, a date and time such as “12 Mar, 14:05”.
            { id: "mhum1mbq", defaultMessage: "In step with the repository, checked {date}. Everything published is here." },
            { date: when },
          )
        : intl.formatMessage(
            // i18n: Version history status line: this copy matches the site's repository. {when} is when the app last looked, a time just past such as “2 min ago” or “yesterday”.
            { id: "u7s7026t", defaultMessage: "In step with the repository, checked {when}. Everything published is here." },
            { when },
          ),
    tone: "success",
    action: null,
  };
}
