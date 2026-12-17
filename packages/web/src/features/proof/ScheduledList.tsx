import { useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { ScheduledReleaseResponse } from "@galley/core/schedules/types";
import { api, errorShape } from "@/lib/api";
import { fileName } from "@/lib/format";
import { invalidate } from "@/lib/query";
import { useMay } from "@/lib/may";
import { useChanges } from "@/lib/stores/changes";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Badge, Button, Dialog, Field, Input } from "@/ui";
import {
  activeSchedules,
  combineLocalDateTime,
  formatScheduledTime,
  invalidateSchedules,
  localTimeZone,
  toLocalDateTimeInputs,
  useSchedules,
} from "./useSchedules";

function ScheduleRow({
  siteId,
  item,
  changed,
  mayPublish,
  onReschedule,
}: {
  siteId: string;
  item: ScheduledReleaseResponse;
  /** Its paths whose working file is no longer the one it will put live. */
  changed: ReadonlySet<string>;
  mayPublish: boolean;
  onReschedule: (item: ScheduledReleaseResponse) => void;
}) {
  const intl = useIntl();
  // i18n: Beside a scheduled release, and beside one of its files: the file was edited after the release was scheduled. The release still goes live as it was; the edit waits in Proof. Short.
  const changedLabel = intl.formatMessage({ id: "iokoc9lj", defaultMessage: "Changed since it was scheduled" });
  const [expanded, setExpanded] = useState(false);
  const [busyAction, setBusyAction] = useState<"run" | "cancel" | null>(null);
  const tz = item.timezone || localTimeZone();
  // A post's release, with the new posts that go live with it: named by their titles, not its note.
  const posts = item.entry ? [item.entry, ...(item.together ?? [])] : [];

  const runNow = async () => {
    setBusyAction("run");
    try {
      const done = await api("POST /api/sites/:siteId/schedules/:scheduleId/run", {
        params: { siteId, scheduleId: item.id },
      });
      invalidateSchedules(siteId);
      invalidate(["site", siteId, "history"]);
      invalidate(keys.git(siteId));
      void useChanges.getState().refresh();
      void useSite.getState().refresh();
      if (done.state === "failed" && done.failedStep === "deploy") {
        notify({
          tone: "danger",
          // i18n: Toast title on Proof when Try again on a scheduled release deployed it again and the deploy failed. Its changes are live already. Short.
          title: intl.formatMessage({ id: "buewa1ys", defaultMessage: "Couldn’t deploy" }),
          body: done.error ?? "",
        });
      } else if (done.state === "failed") {
        notify({
          tone: "danger",
          // i18n: Toast title on Proof when Publish now on a scheduled release failed.
          title: intl.formatMessage({ id: "yvyv08oh", defaultMessage: "Couldn’t publish scheduled release" }),
          body: done.error ?? /* i18n: Toast body under “Couldn’t publish scheduled release”, when there is no reason to give. */ intl.formatMessage({ id: "r6z7kify", defaultMessage: "The publish didn’t finish." }),
        });
      } else {
        notify({
          tone: "success",
          // i18n: Toast title after Publish now on a scheduled release went live.
          title: intl.formatMessage({ id: "c4usgr6k", defaultMessage: "Published" }),
          // i18n: Toast body after Publish now on a scheduled release. {note} is the release's note, as written.
          body: intl.formatMessage({ id: "kpkym468", defaultMessage: "“{note}” is live now." }, { note: done.message }),
        });
      }
    } catch (error) {
      const shape = errorShape(error);
      notify({ tone: "danger", title: /* i18n: Toast title on Proof when Publish now on a scheduled release failed. */ intl.formatMessage({ id: "p60gmwx8", defaultMessage: "Couldn’t publish scheduled release" }), body: shape.message, detail: shape.detail });
    } finally {
      setBusyAction(null);
    }
  };

  const cancel = async () => {
    setBusyAction("cancel");
    try {
      await api("POST /api/sites/:siteId/schedules/:scheduleId/cancel", {
        params: { siteId, scheduleId: item.id },
        body: {},
      });
      invalidateSchedules(siteId);
      void useChanges.getState().refresh();
      notify({
        tone: "success",
        // i18n: Toast title after a scheduled release was unscheduled: it won't go live.
        title: intl.formatMessage({ id: "dxah1lys", defaultMessage: "Unscheduled" }),
        body:
          posts.length > 0
            ? /* i18n: Toast body under “Unscheduled”, for the release of a page or post (with the new posts it links to, when there are some). {titles} names them, such as “Notes from Mill Lane” and “Ana Ruiz”; {count} is how many. Each is published from its own page. */ intl.formatMessage(
                { id: "4lbub9l0", defaultMessage: "{count, plural, =1 {{titles} won’t go live. It waits to be published from its own page.} other {{titles} won’t go live. They wait to be published from their own pages.}}" },
                { titles: intl.formatList(posts.map((post) => `“${post.title}”`), { type: "conjunction" }), count: posts.length },
              )
            : item.state === "failed"
              ? /* i18n: Toast body under “Unscheduled”, for a release that had failed. {note} is the release's note, as written. Its changes are still in Proof, the screen of changes waiting to be published, except in files edited or discarded since. */ intl.formatMessage({ id: "w39zitba", defaultMessage: "“{note}” won’t go live. Its changes wait in Proof, except in files changed since." }, { note: item.message })
              : /* i18n: Toast body under “Unscheduled”. {note} is the release's note, as written. Unscheduling a release that is waiting changes no file. Proof is the screen of changes waiting to be published. */ intl.formatMessage({ id: "pp7m8186", defaultMessage: "“{note}” won’t go live at its time. Its files stay in Proof as they are now." }, { note: item.message }),
      });
    } catch (error) {
      const shape = errorShape(error);
      notify({ tone: "danger", title: /* i18n: Toast title when unscheduling a scheduled release failed. */ intl.formatMessage({ id: "eglblss3", defaultMessage: "Couldn’t unschedule" }), body: shape.message, detail: shape.detail });
    } finally {
      setBusyAction(null);
    }
  };

  // Published already, only its deploy failed: there is nothing left to reschedule or unschedule.
  const deployFailed = item.state === "failed" && item.failedStep === "deploy";
  const badgeTone = item.state === "failed" ? "danger" : item.state === "publishing" ? "warning" : "accent";
  const badgeLabel = deployFailed
    ? /* i18n: Chip on a scheduled release whose changes were published (they are in Version history) but the live site wasn't updated with them. Short. */ intl.formatMessage({ id: "agbo6uuf", defaultMessage: "Not live yet" })
    : item.state === "failed"
      ? /* i18n: Chip on a scheduled release whose publish failed. Short. */ intl.formatMessage({ id: "lfnlfqa8", defaultMessage: "Failed" })
      : item.state === "publishing"
        ? /* i18n: Chip on a scheduled release while it publishes. Short. */ intl.formatMessage({ id: "k89ustbm", defaultMessage: "Publishing…" })
        : /* i18n: Chip on a scheduled release waiting for its time. Short. */ intl.formatMessage({ id: "p0jqnxhd", defaultMessage: "Scheduled" });

  return (
    <li className="scheduled-item">
      <div className="scheduled-item__main">
        <div className="scheduled-item__head">
          <strong className="scheduled-item__title">
            {posts.length > 0
              ? intl.formatList(
                  posts.map((post) => (
                    <Link key={post.path} className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(post.path)}`}>
                      {post.title}
                    </Link>
                  )),
                  { type: "conjunction" },
                )
              : item.message}
          </strong>
          <Badge tone={badgeTone} mark={null}>
            {badgeLabel}
          </Badge>
        </div>
        {posts.length > 0 ? <p className="scheduled-item__note">{item.message}</p> : null}
        <p className="scheduled-item__meta">
          <time dateTime={item.scheduledAt}>{formatScheduledTime(item.scheduledAt, tz)}</time>
          <span className="g-faint"> ({tz})</span>
          <span aria-hidden="true"> · </span>
          <span>{item.author.name}</span>
          <span aria-hidden="true"> · </span>
          <button type="button" className="app-link-button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
            {/* i18n: Button on a scheduled release that shows or hides its files: how many it holds. */ intl.formatMessage({ id: "dyhdohoi", defaultMessage: "{count, plural, one {# file} other {# files}}" }, { count: item.files.length })}
          </button>
        </p>
        {changed.size > 0 ? <p className="scheduled-item__changed">{changedLabel}</p> : null}
        {item.error || deployFailed ? (
          <div className="scheduled-item__error" role="alert">
            {deployFailed ? (
              <p>
                {/* i18n: Above the reason on a scheduled release whose changes were published but the live site wasn't updated with them. Version history is the list of published versions. */ intl.formatMessage({ id: "qu4nwfgo", defaultMessage: "These changes are published in Version history, but the live site wasn’t updated." })}
              </p>
            ) : null}
            {item.error ? <p>{item.error}</p> : null}
          </div>
        ) : null}
        {expanded ? (
          <ul className="scheduled-item__files">
            {item.files.map((file) => (
              <li key={file.path} className="g-mono">
                <span>{fileName(file.path)}</span>{" "}
                <span className="g-faint">{file.path}</span>{" "}
                <span className="scheduled-item__file-status">
                  {intl.formatMessage(
                    // i18n: After a file's path in a scheduled release's list: whether the release adds, edits or deletes it. In parentheses.
                    { id: "a9a7ec33", defaultMessage: "{status, select, added {(added)} modified {(modified)} other {(deleted)}}" },
                    { status: file.status },
                  )}
                </span>
                {changed.has(file.path) ? (
                  <>
                    {" "}
                    <span className="scheduled-item__changed">{changedLabel}</span>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {mayPublish && item.state !== "publishing" ? (
        <div className="scheduled-item__actions">
          <Button
            size="sm"
            variant="secondary"
            busy={busyAction === "run"}
            // i18n: The Publish now button on a scheduled release while it publishes. Short.
            busyLabel={intl.formatMessage({ id: "f05euvdn", defaultMessage: "Publishing…" })}
            disabled={busyAction !== null}
            onClick={() => void runNow()}
          >
            {item.state === "failed"
              ? /* i18n: Button on a scheduled release that failed: runs it again (only the deploy, when its changes were published and only the deploy failed). Short. */ intl.formatMessage({ id: "bqamvqrg", defaultMessage: "Try again" })
              : /* i18n: Button on a scheduled release that publishes it now instead of at its time. Short. */ intl.formatMessage({ id: "jpel37sd", defaultMessage: "Publish now" })}
          </Button>
          {deployFailed ? null : (
            <>
              <Button size="sm" variant="secondary" disabled={busyAction !== null} onClick={() => onReschedule(item)}>
                {/* i18n: Button on a scheduled release that opens a dialog to choose a new time. Short. */ intl.formatMessage({ id: "wji68q1t", defaultMessage: "Reschedule" })}
              </Button>
              <Button
                size="sm"
                variant="quiet"
                busy={busyAction === "cancel"}
                // i18n: The Unschedule button on a scheduled release while it is unscheduled. Short.
                busyLabel={intl.formatMessage({ id: "bpwdpbpl", defaultMessage: "Unscheduling…" })}
                disabled={busyAction !== null}
                onClick={() => void cancel()}
              >
                {/* i18n: Button on a scheduled release: it won't go live at its time, and its files are left as they are, waiting in Proof. Short. */ intl.formatMessage({ id: "nvw7a9t6", defaultMessage: "Unschedule" })}
              </Button>
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}

export function ScheduledList({ siteId, compact = false }: { siteId: string; compact?: boolean }) {
  const intl = useIntl();
  const schedules = useSchedules(siteId);
  const mayPublish = useMay()("POST /api/sites/:siteId/schedules");
  const upcoming = activeSchedules(schedules.data?.items);
  const held = useChanges((state) => state.changes?.held);
  const [editing, setEditing] = useState<ScheduledReleaseResponse | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [saving, setSaving] = useState(false);

  if (upcoming.length === 0) return null;

  const openReschedule = (item: ScheduledReleaseResponse) => {
    const parts = toLocalDateTimeInputs(item.scheduledAt);
    setDate(parts.date);
    setTime(parts.time);
    setEditing(item);
  };

  const nextIso = combineLocalDateTime(date, time);
  const isFuture = nextIso !== null && Date.parse(nextIso) > Date.now() + 30_000;
  const tz = localTimeZone();

  const saveReschedule = async () => {
    if (!editing || !nextIso || !isFuture) return;
    setSaving(true);
    try {
      const updated = await api("PATCH /api/sites/:siteId/schedules/:scheduleId", {
        params: { siteId, scheduleId: editing.id },
        body: { scheduledAt: nextIso, timezone: tz },
      });
      invalidateSchedules(siteId);
      setEditing(null);
      notify({
        tone: "success",
        // i18n: Toast title after a scheduled release got a new time.
        title: intl.formatMessage({ id: "v5sfczb8", defaultMessage: "Rescheduled" }),
        body: intl.formatMessage(
          /* i18n: Toast body under “Rescheduled”. {note} is the release's note, as written; {time} is its new day and time in the
             viewer's own format, for example “Tue, Dec 2, 9:00 AM”. */
          { id: "h2nd6y4b", defaultMessage: "“{note}” will go live {time}." },
          { note: updated.message, time: formatScheduledTime(updated.scheduledAt, tz) },
        ),
      });
    } catch (error) {
      const shape = errorShape(error);
      notify({ tone: "danger", title: /* i18n: Toast title when giving a scheduled release a new time failed. */ intl.formatMessage({ id: "aeh6967f", defaultMessage: "Couldn’t reschedule" }), body: shape.message, detail: shape.detail });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={compact ? "scheduled-panel scheduled-panel--compact" : "scheduled-panel"} aria-labelledby="scheduled-panel-title">
      <div className="scheduled-panel__head">
        <div>
          <p className="g-eyebrow">{/* i18n: Small label over the list of scheduled releases on Proof. Short. */ intl.formatMessage({ id: "bl3n0081", defaultMessage: "Scheduled" })}</p>
          <h2 id="scheduled-panel-title" className="scheduled-panel__title">
            {/* i18n: Heading of the list of scheduled releases on Proof: how many there are. */ intl.formatMessage({ id: "uxwy600s", defaultMessage: "{count, plural, one {# scheduled release} other {# scheduled releases}}" }, { count: upcoming.length })}
          </h2>
        </div>
        <p className="scheduled-panel__hint">
          {/* i18n: Beside the heading of the scheduled releases on Proof. Each release goes live with its files as they were when it was scheduled; edits made since wait in Proof. */ intl.formatMessage({ id: "jhpm03lq", defaultMessage: "Each goes live as it was when you scheduled it. Later edits wait for the next publish." })}
        </p>
      </div>
      <ul className="scheduled-panel__list">
        {upcoming.map((item) => (
          <ScheduleRow
            key={item.id}
            siteId={siteId}
            item={item}
            changed={new Set((held ?? []).filter((file) => file.releaseId === item.id && file.changed).map((file) => file.path))}
            mayPublish={mayPublish}
            onReschedule={openReschedule}
          />
        ))}
      </ul>
      <Dialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        // i18n: Title of the dialog that gives a scheduled release a new time.
        title={intl.formatMessage({ id: "actd922x", defaultMessage: "Reschedule release" })}
        size="sm"
        dismissible={!saving}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={saving}>
              {/* i18n: Cancel button of the Reschedule release dialog. Short. */ intl.formatMessage({ id: "m3igveof", defaultMessage: "Cancel" })}
            </Button>
            <Button
              variant="primary"
              busy={saving}
              // i18n: The Save new time button while it saves. Short.
              busyLabel={intl.formatMessage({ id: "hi0zf5kl", defaultMessage: "Saving…" })}
              disabled={!isFuture}
              onClick={() => void saveReschedule()}
            >
              {/* i18n: Confirm button of the Reschedule release dialog. Short. */ intl.formatMessage({ id: "l39jcwjt", defaultMessage: "Save new time" })}
            </Button>
          </>
        }
      >
        <div className="publish-schedule">
          <div className="publish-schedule__grid">
            <Field label={/* i18n: Label of the date field in the Reschedule release dialog. Short. */ intl.formatMessage({ id: "yr6825x3", defaultMessage: "Publish date" })}>
              <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            </Field>
            <Field label={/* i18n: Label of the time field in the Reschedule release dialog. Short. */ intl.formatMessage({ id: "sdnb9l2n", defaultMessage: "Publish time" })}>
              <Input type="time" value={time} onChange={(event) => setTime(event.target.value)} />
            </Field>
          </div>
          <p className={isFuture ? "publish-schedule__summary" : "publish-schedule__summary publish-schedule__summary--error"}>
            {nextIso && isFuture
              ? intl.formatMessage(
                  /* i18n: Under the date and time fields of the Reschedule release dialog. {time} is the chosen day and time in the viewer's
                     own format, for example “Tue, Dec 2, 9:00 AM”; {timeZone} is the time zone's name, for example “Europe/London”. */
                  { id: "psat4kjt", defaultMessage: "Goes live {time} · {timeZone}" },
                  { time: formatScheduledTime(nextIso, tz), timeZone: tz },
                )
              : /* i18n: Under the date and time fields of the Reschedule release dialog, when the chosen time has passed. */ intl.formatMessage({ id: "q614ixy6", defaultMessage: "Choose a date and time in the future." })}
          </p>
        </div>
      </Dialog>
    </section>
  );
}
