import { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate } from "react-router-dom";
import type { FileChange, GitStatus, PublishCheck, PublishConfig, PublishMode } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { spaceAfter } from "@/lib/format";
import { currentIntl } from "@/lib/intl";
import { invalidate } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { useHostedInstall } from "@/lib/stores/meta";
import { useSite } from "@/lib/stores/site";
import { notify, useToasts } from "@/lib/stores/toasts";
import { Button, Checkbox, Dialog, Field, Input, ProofMark, buttonClass } from "@/ui";
import { useChangeName } from "./useNames";
import { publishOutcome, type PublishOutcome } from "./publishOutcome";
import { sendNow } from "./sendNow";
import { usePublishCheck } from "./publishCheck";
import { CHANGE_IT_IN, authorLine } from "./authorLine";
import { PublishNoticeAdditions } from "@/additions/places";
import { PublishDeployNote } from "@/features/deploy/Online";
import { useDeployStatus } from "@/features/deploy/useDeploy";
import { useMay, useShows } from "@/lib/may";
import { combineLocalDateTime, defaultScheduleInputs, formatScheduledTime, invalidateSchedules, localTimeZone } from "./useSchedules";
import { UndoPublishDialog, type UndoableVersion } from "./UndoPublishDialog";
import "./proof.css";

export interface PublishDialogProps {
  siteId: string;
  open: boolean;
  onClose: () => void;
}

const NO_FILES: FileChange[] = [];

/** What pressing the button will do, in plain terms. */
function modeSentence(config: PublishConfig | undefined, hosted: boolean): { mode: PublishMode; text: string } {
  const intl = currentIntl();
  if (config?.mode === "pull-request") {
    return {
      mode: "pull-request",
      // i18n: In the Publish dialog, what the button does on a site set to Send for review.
      text: intl.formatMessage({ id: "tfkqiwbn", defaultMessage: "Sends the changes for review. A developer approves them before they go live." }),
    };
  }
  if (config && config.push && config.remote) {
    return {
      mode: "commit",
      // i18n: In the Publish dialog, what the button does on a site that publishes directly.
      text: intl.formatMessage({ id: "stnxejpq", defaultMessage: "Publishes straight away: the changes go live on the site. You can undo it from Version history." }),
    };
  }
  return {
    mode: "commit",
    text: intl.formatMessage(
      /* i18n: In the Publish dialog, what the button does on a site with no host. {place} is hosted when this editor runs on a
         server, other on a person's own computer. */
      { id: "j47spdx0", defaultMessage: "Saves the changes as a new version {place, select, hosted {in this editor} other {on this computer}}. This site isn’t set up to send versions to a host." },
      { place: hosted ? "hosted" : "other" },
    ),
  };
}

function Outcome({ outcome }: { outcome: PublishOutcome }) {
  const intl = useIntl();
  const mark = outcome.tone === "danger" || outcome.tone === "warning" ? "bang" : outcome.kind === "nothing" ? "stet" : "reg";
  return (
    <div className="publish-done" role="status">
      <ProofMark kind={mark} className={`publish-done__mark publish-done__mark--${outcome.tone}`} />
      <h3 className="publish-done__title">
        {/* i18n: Heading of the Publish dialog once it is done: {title} is how it went (“Published”, “Couldn’t send”), then a full stop. */ intl.formatMessage({ id: "xqxknb4k", defaultMessage: "{title}." }, { title: outcome.title })}
      </h3>
      <p className="publish-done__body">{outcome.body}</p>
      {outcome.detail ? (
        <details className="app-details">
          <summary>{/* i18n: Disclosure in the Publish dialog that shows the technical reason a publish or send failed. */ intl.formatMessage({ id: "r1v46ye2", defaultMessage: "Technical details" })}</summary>
          <pre className="app-error__detail">{outcome.detail}</pre>
        </details>
      ) : null}
    </div>
  );
}

/** Who the version will be recorded as, which setting chose that, and where to change it. */
function AuthorSmallPrint({ siteId, author, onNavigate }: { siteId: string; author: NonNullable<GitStatus["author"]>; onNavigate: () => void }) {
  const intl = useIntl();
  const hosted = useHostedInstall();
  const line = authorLine(author, siteId, hosted);
  const link = line.change ? (
    <Link className="g-link" to={line.change.to} onClick={onNavigate}>
      {line.change.label}
    </Link>
  ) : null;
  return (
    <p className="g-hint publish-author">
      {line.text}
      {spaceAfter(line.text)}
      {link ? intl.formatMessage(line.note ?? CHANGE_IT_IN, { link }) : null}
    </p>
  );
}

/** What the plugins' publish checks say about what is ticked, each under the plugin's name. */
function PluginWarnings({ check }: { check: PublishCheck }) {
  const intl = useIntl();
  return (
    <section className={check.refusal ? "publish-warnings publish-warnings--stop" : "publish-warnings"} aria-labelledby="publish-warnings-title">
      <ProofMark kind="bang" className="publish-warnings__mark" />
      <div className="publish-warnings__body">
        <h3 id="publish-warnings-title" className="publish-warnings__title">
          {check.refusal
            ? /* i18n: Heading of the plugin warnings in the Publish dialog when a plugin's check would refuse the publish. {plugin} is the plugin's name. */ intl.formatMessage({ id: "b5d844ps", defaultMessage: "{plugin} will stop this publish" }, { plugin: check.refusal.plugin })
            : /* i18n: Heading of the plugin warnings in the Publish dialog when none stops the publish. */ intl.formatMessage({ id: "i1alg95s", defaultMessage: "You can still publish" })}
        </h3>
        <ul className="publish-warnings__list">
          {check.refusal ? <li>{check.refusal.message}</li> : null}
          {check.warnings.map((warning, index) => (
            <li key={`${warning.plugin}:${index}`}>
              <strong>{warning.plugin}</strong> — {warning.message}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** "Publish 3 changes?" — choose what goes, say it in one line, then publish (or send for review). */
export function PublishDialog({ siteId, open, onClose }: PublishDialogProps) {
  const intl = useIntl();
  const showsHistory = useShows()("history");
  const navigate = useNavigate();
  const files = useChanges((s) => s.changes?.files) ?? NO_FILES;
  const config = useSite((s) => s.detail?.model.publish);
  const author = useSite((s) => s.detail?.git.author);
  const hosted = useHostedInstall();
  const { mode, text: modeText } = modeSentence(config, hosted);
  const nameOf = useChangeName();
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<PublishOutcome | null>(null);
  const [timing, setTiming] = useState<"now" | "later">("now");
  const [scheduleDate, setScheduleDate] = useState(() => defaultScheduleInputs().date);
  const [scheduleTime, setScheduleTime] = useState(() => defaultScheduleInputs().time);
  const [deployScheduled, setDeployScheduled] = useState(true);
  const may = useMay();
  const maySchedule = may("POST /api/sites/:siteId/schedules");
  /** The version the toast's Undo asks about, with the site it was published on. */
  const [undoing, setUndoing] = useState<{ siteId: string; version: UndoableVersion } | null>(null);
  const toastId = useRef<number | null>(null);
  const touched = useRef(false);
  const deployConfig = useDeployStatus(siteId).data?.config;
  const online = Boolean(deployConfig);
  // Published here, live only when someone puts it live: the result stays open with its Put live (PublishDeployNote).
  const putLiveLater = Boolean(deployConfig && !deployConfig.autoDeploy);
  const messageInput = useRef<HTMLInputElement>(null);
  const tz = localTimeZone();
  const scheduledIso = combineLocalDateTime(scheduleDate, scheduleTime);
  const scheduleValid = scheduledIso !== null && Date.parse(scheduledIso) > Date.now() + 30_000;

  const chosen = files.filter((file) => !left.has(file.path));
  const chosenKey = chosen.map((file) => file.path).join("\n");
  const all = chosen.length === files.length;
  // Asked only while the dialog is open: what the plugins' checks say about exactly what is ticked.
  const check = usePublishCheck(siteId, open && !outcome ? files : NO_FILES, all ? undefined : chosen.map((file) => file.path));

  // The success toast's Undo belongs to the site it was published on: it goes when another site opens (or none).
  useEffect(
    () => () => {
      if (toastId.current !== null) useToasts.getState().dismiss(toastId.current);
      toastId.current = null;
      setUndoing(null);
    },
    [siteId],
  );

  // Fresh each time it opens.
  useEffect(() => {
    if (!open) return;
    const defaults = defaultScheduleInputs();
    setLeft(new Set());
    setOutcome(null);
    setMessage("");
    setTiming("now");
    setScheduleDate(defaults.date);
    setScheduleTime(defaults.time);
    setDeployScheduled(true);
    touched.current = false;
  }, [open]);

  // A suggested message for what's ticked, until the person writes their own.
  useEffect(() => {
    if (!open || outcome || chosen.length === 0 || touched.current) return;
    const controller = new AbortController();
    setSuggesting(true);
    const timer = setTimeout(() => {
      api("POST /api/sites/:siteId/publish/message", { params: { siteId }, body: all ? {} : { paths: chosen.map((file) => file.path) }, signal: controller.signal })
        .then(({ message: suggested }) => {
          if (!touched.current) setMessage(suggested.split("\n")[0] ?? "");
        })
        .catch(() => undefined)
        .finally(() => setSuggesting(false));
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, siteId, chosenKey, outcome]);

  const publish = async () => {
    setBusy(true);
    const text = message.trim();
    try {
      if (timing === "later") {
        if (!scheduledIso || !scheduleValid) return;
        const created = await api("POST /api/sites/:siteId/schedules", {
          params: { siteId },
          body: {
            ...(text ? { message: text } : {}),
            ...(all ? {} : { paths: chosen.map((file) => file.path) }),
            scheduledAt: scheduledIso,
            timezone: tz,
            deployAfterPublish: online ? deployScheduled : false,
            holdOutOfWorkingTree: true,
          },
        });
        invalidateSchedules(siteId);
        void useChanges.getState().refresh();
        setOutcome({
          kind: "published",
          tone: "success",
          // i18n: Heading in the Publish dialog after scheduling a release. No full stop: the dialog adds one.
          title: intl.formatMessage({ id: "xduwocxv", defaultMessage: "Scheduled" }),
          body: intl.formatMessage(
            /* i18n: In the Publish dialog under “Scheduled.”. {count} is how many changes the release holds; {time} is the day and time it
               publishes, in the viewer's own format (for example “Tue, Dec 2, 9:00 AM”); {timeZone} is the time zone's name (for example
               “Europe/London”). */
            {
              id: "ahmpnc6t",
              defaultMessage:
                "{count, plural, one {# change will go live {time} ({timeZone}). You can reschedule, publish early, or put them back in Proof any time.} other {# changes will go live {time} ({timeZone}). You can reschedule, publish early, or put them back in Proof any time.}}",
            },
            { count: created.files.length, time: formatScheduledTime(created.scheduledAt, tz), timeZone: tz },
          ),
          canRetry: false,
          canReview: true,
        });
        return;
      }
      const result = await api("POST /api/sites/:siteId/publish", {
        params: { siteId },
        body: { ...(text ? { message: text } : {}), ...(all ? {} : { paths: chosen.map((file) => file.path) }) },
      });
      const done = publishOutcome(result, { message: text, mode, hosted, online });
      invalidate(["site", siteId, "history"]);
      invalidate(["site", siteId, "git"]);
      // Both answers are in before the dialog goes, so the screen behind it is already current when focus lands.
      await Promise.allSettled([useChanges.getState().refresh(), useSite.getState().refresh()]);
      if ((done.kind === "published" || done.kind === "saved-local") && result.commit && !putLiveLater) {
        // voice.md: a publish happens at once and offers Undo in a toast; focus goes to it.
        const version = { commit: result.commit, message: text, date: new Date().toISOString() };
        const undo = may("POST /api/sites/:siteId/revert")
          ? {
              // i18n: Button in the toast after publishing: asks to undo that publish. Short.
              label: intl.formatMessage({ id: "eqyodmvx", defaultMessage: "Undo" }),
              onClick: () => setUndoing({ siteId, version }),
            }
          : undefined;
        const history = showsHistory
          ? {
              // i18n: Button in the toast after publishing: opens Version history, the list of published versions. Screen name. Short.
              label: intl.formatMessage({ id: "htleel7y", defaultMessage: "Version history" }),
              onClick: () => navigate(`/sites/${siteId}/history`),
            }
          : undefined;
        onClose();
        toastId.current = notify({ tone: "success", title: done.title, body: done.body, action: undo ?? history, ...(undo && history ? { also: history } : {}), focus: true });
        return;
      }
      setOutcome(done);
    } catch (error) {
      const shape = errorShape(error);
      setOutcome({
        kind: "failed",
        tone: "danger",
        title:
          timing === "later"
            ? /* i18n: Heading in the Publish dialog when scheduling a release failed. No full stop: the dialog adds one. */ intl.formatMessage({ id: "kzuqqekf", defaultMessage: "Couldn’t schedule" })
            : /* i18n: Heading in the Publish dialog when publishing failed. No full stop: the dialog adds one. */ intl.formatMessage({ id: "xo5rg4e2", defaultMessage: "Couldn’t publish" }),
        // i18n: In the Publish dialog under “Couldn’t publish.” or “Couldn’t schedule.”. {reason} is why, in the server's own words.
        body: intl.formatMessage({ id: "imy77zhz", defaultMessage: "{reason} Your changes are safe here." }, { reason: shape.message }),
        detail: shape.detail,
        canRetry: true,
      });
    } finally {
      setBusy(false);
    }
  };

  // A new outcome replaces the form: move focus to its main button so keyboard users aren't left on the page behind.
  const doneButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (outcome) requestAnimationFrame(() => doneButton.current?.focus());
  }, [outcome]);

  // The code host has newer versions: bring them in (nothing here is overwritten), then the person publishes again.
  const [gettingLatest, setGettingLatest] = useState(false);
  const getLatest = async () => {
    setGettingLatest(true);
    try {
      await api("POST /api/sites/:siteId/pull", { params: { siteId } });
      invalidate(["site", siteId, "git"]);
      invalidate(["site", siteId, "history"]);
      void useSite.getState().refresh();
      void useChanges.getState().refresh();
      notify({
        tone: "success",
        // i18n: Toast title after Get the latest brought in newer published versions.
        title: intl.formatMessage({ id: "kt7j6hag", defaultMessage: "Up to date" }),
        // i18n: Toast body under “Up to date”. This copy is the site's files where Galley runs.
        body: intl.formatMessage({ id: "hrr5rmd2", defaultMessage: "This copy now has the newest published versions. Your edits are still here." }),
      });
      setOutcome(null);
    } catch (error) {
      const shape = errorShape(error);
      // Refused for what is here (a change that came into the way since): nothing was touched, and Proof shows that change.
      const inTheWay = shape.code === "conflict";

      setOutcome({
        kind: "failed",
        tone: "danger",
        // i18n: Heading in the Publish dialog when Get the latest failed. No full stop: the dialog adds one.
        title: intl.formatMessage({ id: "cu1zjrby", defaultMessage: "Couldn’t get the latest versions" }),
        body: inTheWay
          ? /* i18n: Under “Couldn’t get the latest versions.” when a change here is in the way. {reason} is why, in the server's own words. */ intl.formatMessage({ id: "z1ts6qwc", defaultMessage: "{reason} Nothing here was changed." }, { reason: shape.message })
          : /* i18n: Under “Couldn’t get the latest versions.”. {reason} is why, in the server's own words. */ intl.formatMessage({ id: "zphc4971", defaultMessage: "{reason} Your edits are safe." }, { reason: shape.message }),
        detail: shape.detail,
        canRetry: false,
        ...(inTheWay ? { canReview: true } : {}),
      });
    } finally {
      setGettingLatest(false);
    }
  };

  const sendAgain = async () => {
    setSending(true);
    try {
      setOutcome(await sendNow(siteId));
    } finally {
      setSending(false);
    }
  };

  const isScheduling = timing === "later";
  const canPublish = chosen.length > 0 && (!isScheduling || scheduleValid);
  const only = files.length === 1 ? files[0] : undefined;
  const verb = isScheduling
    ? /* i18n: Main button of the Publish dialog once Schedule… is chosen. {count} is how many changes are ticked. Short. */ intl.formatMessage({ id: "bxs1bzz7", defaultMessage: "{count, plural, one {Schedule # change} other {Schedule # changes}}" }, { count: chosen.length })
    : mode === "pull-request"
      ? /* i18n: Main button of the Publish dialog on a site set to send changes to a developer for review. Short. */ intl.formatMessage({ id: "u8vx41wy", defaultMessage: "Send for review" })
      : /* i18n: Main button of the Publish dialog. {count} is how many changes are ticked. Short. */ intl.formatMessage({ id: "r24x99h7", defaultMessage: "{count, plural, one {Publish # change} other {Publish # changes}}" }, { count: chosen.length });
  const title = outcome
    ? outcome.title
    : isScheduling
      ? /* i18n: Title of the Publish dialog once Schedule… is chosen. {count} is how many changes are ticked. */ intl.formatMessage({ id: "weqbes0g", defaultMessage: "{count, plural, one {Schedule # change?} other {Schedule # changes?}}" }, { count: chosen.length })
      : mode === "pull-request"
        ? /* i18n: Title of the Publish dialog on a site set to Send for review. {count} is how many changes are ticked. */ intl.formatMessage({ id: "kzcn8udi", defaultMessage: "{count, plural, one {Send # change for review?} other {Send # changes for review?}}" }, { count: chosen.length })
        : /* i18n: Title of the Publish dialog. {count} is how many changes are ticked. */ intl.formatMessage({ id: "vcyvjy1e", defaultMessage: "{count, plural, one {Publish # change?} other {Publish # changes?}}" }, { count: chosen.length });

  let footer;
  if (!outcome) {
    footer = (
      <>
        {maySchedule && files.length > 0 ? (
          <Button variant="quiet" className="publish-later" onClick={() => setTiming(isScheduling ? "now" : "later")} disabled={busy}>
            {isScheduling
              ? /* i18n: Button in the Publish dialog that leaves scheduling and goes back to publishing now. Short. */ intl.formatMessage({ id: "liuijr34", defaultMessage: "Back" })
              : /* i18n: Button in the Publish dialog that shows the date and time fields to publish later. Short. */ intl.formatMessage({ id: "wxocbdmt", defaultMessage: "Schedule…" })}
          </Button>
        ) : null}
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          {/* i18n: Button in the Publish dialog that closes it without publishing. Short. */ intl.formatMessage({ id: "y2ik4nnv", defaultMessage: "Not yet" })}
        </Button>
        <Button
          variant="primary"
          busy={busy}
          busyLabel={
            isScheduling
              ? /* i18n: The Publish dialog's main button while it schedules. Short. */ intl.formatMessage({ id: "s6rngeno", defaultMessage: "Scheduling…" })
              : mode === "pull-request"
                ? /* i18n: The Publish dialog's main button while it sends the changes for review. Short. */ intl.formatMessage({ id: "w8c55fkz", defaultMessage: "Sending…" })
                : /* i18n: The Publish dialog's main button while it publishes. Short. */ intl.formatMessage({ id: "irtkybqo", defaultMessage: "Publishing…" })
          }
          disabled={!canPublish}
          onClick={() => void publish()}
        >
          {verb}
        </Button>
      </>
    );
  } else {
    const showHistory = outcome.kind === "published" || outcome.kind === "saved-local" || outcome.kind === "not-sent" || outcome.kind === "sent" || outcome.kind === "send-failed";
    footer = (
      <>
        {outcome.canSend ? (
          <Button
            variant="secondary"
            busy={sending}
            // i18n: The Try sending again button in the Publish dialog while it sends. Short.
            busyLabel={intl.formatMessage({ id: "enqn3e92", defaultMessage: "Sending…" })}
            onClick={() => void sendAgain()}
          >
            {/* i18n: Button in the Publish dialog that sends again the versions that didn't reach the site's host. Short. */ intl.formatMessage({ id: "gnbfrogs", defaultMessage: "Try sending again" })}
          </Button>
        ) : null}
        {outcome.canRetry ? (
          <Button variant="secondary" onClick={() => setOutcome(null)}>
            {/* i18n: Button in the Publish dialog after a failure: back to the form to try again. Short. */ intl.formatMessage({ id: "d277klxm", defaultMessage: "Try again" })}
          </Button>
        ) : null}
        {outcome.canGetLatest ? (
          <Button
            variant="primary"
            icon="download"
            busy={gettingLatest}
            // i18n: The Get the latest button while it brings in the newer versions. Short.
            busyLabel={intl.formatMessage({ id: "a4s6mjd3", defaultMessage: "Getting the latest…" })}
            onClick={() => void getLatest()}
          >
            {/* i18n: Button in the Publish dialog that brings in the newer published versions from the site's repository. Short. */ intl.formatMessage({ id: "vwxen609", defaultMessage: "Get the latest" })}
          </Button>
        ) : null}
        {outcome.canReview ? (
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              navigate(`/sites/${siteId}/proof`);
            }}
          >
            {/* i18n: Button in the Publish dialog that goes to Proof to see the change in the way. Short. */ intl.formatMessage({ id: "zm0drp6h", defaultMessage: "Review in Proof" })}
          </Button>
        ) : null}
        {outcome.reviewUrl ? (
          <a className={buttonClass("secondary", "md")} href={outcome.reviewUrl} target="_blank" rel="noopener noreferrer">
            {/* i18n: Link button in the Publish dialog that opens the review request (on the code host) in a new tab. Short. */ intl.formatMessage({ id: "qs6tyz9g", defaultMessage: "View request" })}
          </a>
        ) : null}
        {showHistory && showsHistory ? (
          <Button
            variant="secondary"
            onClick={() => {
              onClose();
              navigate(`/sites/${siteId}/history`);
            }}
          >
            {/* i18n: Button in the Publish dialog that goes to Version history, the list of published versions. Short. */ intl.formatMessage({ id: "j3gien2j", defaultMessage: "See version history" })}
          </Button>
        ) : null}
        <Button ref={doneButton} variant={outcome.canGetLatest || outcome.canReview ? "secondary" : "primary"} onClick={onClose} data-autofocus disabled={sending || gettingLatest}>
          {outcome.canGetLatest || outcome.canReview
            ? /* i18n: Button that closes the Publish dialog without taking the way on it offers. Short. */ intl.formatMessage({ id: "ixcgb1c5", defaultMessage: "Not now" })
            : /* i18n: Button that closes the Publish dialog once it is done. Short. */ intl.formatMessage({ id: "q9eso48t", defaultMessage: "Done" })}
        </Button>
      </>
    );
  }

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={title}
        description={
          only && !outcome
            ? intl.formatMessage(
                /* i18n: Under the Publish dialog's title when one change waits. {name} is the page or file's name; {summary} is what
                   changed, in the server's words, starting lower case (“changed the eyebrow.”). */
                { id: "avka468v", defaultMessage: "{name}: {summary}" },
                // i18n-server-text: lower-cases the first letter of the server's English change summary to fit it after "{name}:".
                { name: nameOf(only), summary: `${only.summary.charAt(0).toLowerCase()}${only.summary.slice(1)}` },
              )
            : undefined
        }
        size="md"
        dismissible={!busy && !sending}
        footer={footer}
        hideTitle={Boolean(outcome)}
        initialFocus={outcome ? undefined : messageInput}
      >
        {outcome ? (
          <>
            <Outcome outcome={outcome} />
            {outcome.kind === "not-sent" || outcome.kind === "published" || outcome.kind === "saved-local" ? <PublishDeployNote siteId={siteId} /> : null}
          </>
        ) : files.length === 0 ? (
          <p className="g-dialog__body">
            {/* i18n: The Publish dialog's body when no change waits. */ intl.formatMessage({ id: "hggz6n0d", defaultMessage: "Nothing is waiting. Everything here already matches the live site." })}
          </p>
        ) : (
          <div className="publish-body">
            {isScheduling ? (
              <div className="publish-schedule">
                <div className="publish-schedule__grid">
                  <Field label={/* i18n: Label of the date field when scheduling a release in the Publish dialog. Short. */ intl.formatMessage({ id: "jywtqdt2", defaultMessage: "Publish date" })}>
                    <Input type="date" autoFocus value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} />
                  </Field>
                  <Field label={/* i18n: Label of the time field when scheduling a release in the Publish dialog. Short. */ intl.formatMessage({ id: "gcbv35rf", defaultMessage: "Publish time" })}>
                    <Input type="time" value={scheduleTime} onChange={(event) => setScheduleTime(event.target.value)} />
                  </Field>
                </div>
                <p className={scheduleValid ? "publish-schedule__summary" : "publish-schedule__summary publish-schedule__summary--error"}>
                  {scheduledIso && scheduleValid
                    ? intl.formatMessage(
                        /* i18n: Under the date and time fields when scheduling in the Publish dialog. {time} is the chosen day and time in the
                           viewer's own format, for example “Tue, Dec 2, 9:00 AM”; {timeZone} is the time zone's name, for example “Europe/London”. */
                        { id: "syh3gac1", defaultMessage: "Goes live {time} · {timeZone}" },
                        { time: formatScheduledTime(scheduledIso, tz), timeZone: tz },
                      )
                    : /* i18n: Under the date and time fields when scheduling in the Publish dialog, when the chosen time has passed. */ intl.formatMessage({ id: "sk023402", defaultMessage: "Choose a date and time in the future." })}
                </p>
                <p className="publish-schedule__note">
                  {/* i18n: In the Publish dialog when scheduling. The draft is the changes not yet published. */ intl.formatMessage({
                    id: "x08ww1d4",
                    defaultMessage: "Scheduled changes are held safely outside your draft so you can keep editing and publishing other pages right away.",
                  })}
                </p>
                {online ? (
                  <Checkbox
                    checked={deployScheduled}
                    onChange={setDeployScheduled}
                    // i18n: Checkbox when scheduling in the Publish dialog, on a site with a host: also put the release live.
                    label={intl.formatMessage({ id: "pj7arf8j", defaultMessage: "Deploy automatically after publishing" })}
                    // i18n: Under “Deploy automatically after publishing”.
                    description={intl.formatMessage({ id: "xhrln2xs", defaultMessage: "Starts a production deploy as soon as this release publishes." })}
                  />
                ) : null}
              </div>
            ) : (
              <p className="publish-mode">
                <ProofMark kind={mode === "pull-request" ? "send" : "reg"} />
                <span>{modeText}</span>
              </p>
            )}
            <Field label={/* i18n: Label of the Publish dialog's field for a short note on what changed, kept with the version in Version history. */ intl.formatMessage({ id: "yy2y51xj", defaultMessage: "Note for version history" })}>
              {/* Always the same input, so focus stays put while a suggestion is on its way. */}
              <Input
                ref={messageInput}
                value={message}
                maxLength={120}
                placeholder={
                  suggesting && !message
                    ? /* i18n: Placeholder of the Publish dialog's note field while the assistant suggests one. */ intl.formatMessage({ id: "eze2sf7r", defaultMessage: "Suggesting a note…" })
                    : /* i18n: Placeholder of the Publish dialog's note field. */ intl.formatMessage({ id: "axcccjw9", defaultMessage: "What changed, in a few words" })
                }
                aria-busy={suggesting && !message ? true : undefined}
                onChange={(event) => {
                  touched.current = true;
                  setMessage(event.target.value.replace(/[\r\n]+/g, " "));
                }}
                onKeyDown={(event) => {
                  // Enter that ends an IME composition is the IME's (Safari reports it as keyCode 229, not isComposing).
                  if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
                  event.preventDefault();
                  if (canPublish && !busy) void publish();
                }}
              />
            </Field>
            <PublishNoticeAdditions siteId={siteId} paths={chosen.map((file) => file.path)} />
            {check.refusal || check.warnings.length > 0 ? <PluginWarnings check={check} /> : null}
            {only ? null : (
              <fieldset className="app-fieldset">
                <legend className="g-label">
                  {intl.formatMessage(
                    // i18n: Heading over the Publish dialog's list of changes to tick. {chosen} is how many are ticked, {total} how many there are.
                    { id: "ahj91e62", defaultMessage: "What goes · {chosen} of {total}" },
                    { chosen: chosen.length, total: files.length },
                  )}
                </legend>
                <ul className="publish-list">
                  {files.map((file) => (
                    <li key={file.path}>
                      <Checkbox
                        checked={!left.has(file.path)}
                        onChange={(checked) =>
                          setLeft((current) => {
                            const next = new Set(current);
                            if (checked) next.delete(file.path);
                            else next.add(file.path);
                            return next;
                          })
                        }
                        label={nameOf(file)}
                        description={file.summary}
                      />
                      <span className="publish-list__meta">
                        {file.status === "added"
                          ? /* i18n: Beside a change in the Publish dialog's list: the page or file is new. Short. */ intl.formatMessage({ id: "kg9czt4n", defaultMessage: "New" })
                          : file.status === "deleted"
                            ? /* i18n: Beside a change in the Publish dialog's list: the page or file was deleted. Short. */ intl.formatMessage({ id: "iwjy7zb1", defaultMessage: "Deleted" })
                            : /* i18n: Beside a change in the Publish dialog's list: the page or file was edited. Short. */ intl.formatMessage({ id: "sbqg8d5l", defaultMessage: "Edited" })}
                      </span>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
            {author ? <AuthorSmallPrint siteId={siteId} author={author} onNavigate={onClose} /> : null}
          </div>
        )}
      </Dialog>
      <UndoPublishDialog siteId={undoing?.siteId ?? siteId} version={undoing?.version ?? null} onClose={() => setUndoing(null)} />
    </>
  );
}
