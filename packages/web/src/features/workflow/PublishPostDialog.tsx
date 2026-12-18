import { useEffect, useMemo, useState } from "react";
import { useIntl, type IntlShape } from "react-intl";
import { Link } from "react-router-dom";
import type { RouteResponse } from "@galley/core/api";
import type { HeldChange } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { useChanges } from "@/lib/stores/changes";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { Button, Dialog, Field, Input, Select } from "@/ui";
import { invalidateSchedules, localTimeZone } from "@/features/proof/useSchedules";
import { dayInZone, daysFrom, nextQuarterHour, offsetLabel, QUARTER_HOURS, timeZones, zonedToIso } from "./zoned";
import "./workflow.css";

export type PublishPostMode = "now" | "schedule";

export interface PublishPostDialogProps {
  siteId: string;
  /** The post's file. */
  path: string;
  /** Its address on the site, when it has one. */
  url?: string | null;
  mode: PublishPostMode;
  open: boolean;
  onClose: () => void;
}

const IMAGE = /\.(avif|gif|jpe?g|png|svg|webp)$/i;
/** How many days ahead the day select offers. */
const DAYS_AHEAD = 120;
/** The server refuses a time less than a minute ahead. */
const LEAD_MS = 60_000;

/** "lowfield.studio/blog/roof/": the post's live address without its scheme, when the site's address is known. */
function addressOf(production: string | undefined, url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^https?:\/\//.test(url)) return url.replace(/^https?:\/\//, "");
  if (!production) return null;
  return `${production.replace(/^https?:\/\//, "").replace(/\/$/, "")}${url.startsWith("/") ? url : `/${url}`}`;
}

/** "Fri 18 Dec, 09:00", in the zone it is scheduled in. */
export function whenText(intl: IntlShape, iso: string, timeZone: string): string {
  return intl.formatDate(iso, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
}

/** What reading the post's version says goes with it: the posts it links to that aren't live, or the one that can't go. */
type Group = Pick<RouteResponse<"GET /api/sites/:siteId/entries/version">, "together" | "blocked" | "refused">;

/**
 * What the post's Publish or Schedule… puts live, in one sentence each: where
 * it goes live, that it goes with the new media its text uses and nothing
 * else, and how many other items stay as they are. With the posts it links to
 * that aren't live, it counts every post and file that goes.
 */
export function scopeLines(intl: IntlShape, media: readonly string[], posts: number, others: number, lead: string): string[] {
  const kind = media.every((path) => IMAGE.test(path)) ? "images" : "files";
  const lines = [
    lead,
    posts > 1
      ? intl.formatMessage(
          // i18n: In the dialog that publishes or schedules a post with the posts it links to that aren't live yet: what goes. {posts} is how many posts, 2 or more; {count} how many new images (or files, when {kind} is files) they use.
          {
            id: "j7yc0ymk",
            defaultMessage:
              "{count, plural, =0 {Publishes the {posts} posts, nothing else.} =1 {Publishes the {posts} posts and the 1 {kind, select, images {image} other {file}} they use, nothing else.} other {Publishes the {posts} posts and the # {kind, select, images {images} other {files}} they use, nothing else.}}",
          },
          { count: media.length, posts, kind },
        )
      : intl.formatMessage(
          // i18n: In the dialog that publishes or schedules one post: what goes with it. {count} is how many new images (or files, when {kind} is files) its text uses.
          {
            id: "yp45b2um",
            defaultMessage:
              "{count, plural, =0 {Publishes it, nothing else.} =1 {Publishes it and the 1 {kind, select, images {image} other {file}} it uses, nothing else.} other {Publishes it and the # {kind, select, images {images} other {files}} it uses, nothing else.}}",
          },
          { count: media.length, kind },
        ),
  ];

  if (others > 0) {
    lines.push(
      intl.formatMessage(
        // i18n: In the dialog that publishes or schedules one post: other posts and files with unpublished work don't go with it. {count} is how many.
        { id: "w7gluwft", defaultMessage: "{count, plural, =1 {1 other item with unpublished work stays as it is.} other {# other items with unpublished work stay as they are.}}" },
        { count: others },
      ),
    );
  }
  return lines;
}

/** The post's own Publish and Schedule…: it goes live on its own, with the new media it uses and nothing else that waits. */
export function PublishPostDialog({ siteId, path, url, mode, open, onClose }: PublishPostDialogProps) {
  const intl = useIntl();
  const pending = useChanges((s) => s.pending);
  const production = useSite((s) => s.detail?.model.urls.production);
  const post = pending?.posts.find((item) => item.entry === path) ?? null;
  const held: HeldChange | null = post?.file.kind === "held" ? post.file.held : null;
  // The other posts its release puts live with it.
  const heldWith = held ? (pending?.posts ?? []).filter((item) => item.entry !== path && item.file.kind === "held" && item.file.held.releaseId === held.releaseId) : [];
  // Publishing a deletion takes the post off the site.
  const deleting = post?.file.kind === "waiting" && post.file.change.status === "deleted";
  const [group, setGroup] = useState<Group | null>(null);
  const together = group?.together ?? [];
  const going = new Set([path, ...together.map((item) => item.entry)]);
  const others = pending ? pending.posts.filter((item) => !going.has(item.entry)).length + pending.site.files.length : 0;
  const renamed = post?.file.kind === "waiting" && post.file.change.status === "added" ? (pending?.posts.find((item) => item.entry !== path && item.file.kind === "waiting" && item.file.change.status === "deleted" && item.file.change.collection === (post.file.kind === "waiting" ? post.file.change.collection : undefined)) ?? null) : null;

  const [version, setVersion] = useState<string | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const browserZone = localTimeZone();
  const [zone, setZone] = useState(held?.timezone ?? browserZone);
  const first = nextQuarterHour(new Date(), zone);
  const [day, setDay] = useState(first.day);
  const [time, setTime] = useState(first.time);
  const zones = useMemo(() => timeZones(browserZone), [browserZone]);
  /** A new zone keeps the day while it can still be picked there, else the nearest that can, at a time still to come. */
  const changeZone = (next: string) => {
    const now = new Date();
    const kept = dayInZone(now, next, day, DAYS_AHEAD);
    const at = zonedToIso(kept, time, next);

    setZone(next);
    setDay(kept);
    if (at === null || Date.parse(at) < now.getTime() + LEAD_MS) {
      const soonest = nextQuarterHour(now, next);

      if (soonest.day === kept) setTime(soonest.time);
    }
  };

  // What the person reads is what goes: its version, and a note for version history.
  useEffect(() => {
    if (!open || held) return;
    const controller = new AbortController();

    setVersion(null);
    setGroup(null);
    setProblem(null);
    api("GET /api/sites/:siteId/entries/version", { params: { siteId }, query: { entry: path }, signal: controller.signal }).then(
      (read) => {
        setVersion(read.version);
        setFiles(read.files);
        setGroup({ together: read.together, ...(read.blocked ? { blocked: read.blocked } : {}), ...(read.refused ? { refused: read.refused } : {}) });
        return api("POST /api/sites/:siteId/publish/message", { params: { siteId }, body: { paths: [...read.files, ...read.together.flatMap((item) => item.files)] }, signal: controller.signal }).then(
          (suggested) => setMessage((current) => current || suggested.message),
          () => undefined,
        );
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setProblem(errorShape(error).message);
      },
    );
    return () => controller.abort();
  }, [open, siteId, path, held]);

  const days = daysFrom(new Date(), zone, DAYS_AHEAD);
  const now = Date.now();
  const at = zonedToIso(day, time, zone);
  const past = at === null || Date.parse(at) < now + LEAD_MS;
  const timeOptions = QUARTER_HOURS.map((value) => {
    const iso = zonedToIso(day, value, zone);

    return { value, label: value, disabled: iso === null || Date.parse(iso) < now + LEAD_MS };
  });
  const dayOptions = days.map((value) => ({ value, label: intl.formatDate(`${value}T12:00:00.000Z`, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) }));
  const when = at ? whenText(intl, at, zone) : "";
  const zoneLine = at ? `${zone}, ${offsetLabel(new Date(at), zone)}` : zone;
  const address = addressOf(production, url);

  const lead = deleting
    ? mode === "now"
      ? intl.formatMessage(
          // i18n: First line of the dialog that publishes a post's deletion now. {address} is where it is live, such as lowfield.studio/blog/roof/; none when that isn't known.
          { id: "qhl00ga6", defaultMessage: "{known, select, yes {Comes off the site now: {address}.} other {Comes off the site now.}}" },
          { known: address ? "yes" : "no", address: address ?? "" },
        )
      : intl.formatMessage(
          // i18n: First line of the dialog that schedules a post's deletion. {when} is a day and time such as Fri 18 Dec, 09:00; {zone} the time zone and its offset, such as Europe/Berlin, UTC+1.
          { id: "v4t54gtj", defaultMessage: "Comes off the site {when} ({zone})." },
          { when, zone: zoneLine },
        )
    : mode === "now"
      ? address
        ? intl.formatMessage(
            // i18n: First line of the dialog that publishes one post now. {address} is where it goes live, such as lowfield.studio/blog/roof/.
            { id: "gol8vcgp", defaultMessage: "Goes live now at {address}." },
            { address },
          )
        : intl.formatMessage(
            // i18n: First line of the dialog that publishes one post now, when its address isn't known.
            { id: "ak7pgppd", defaultMessage: "Goes live now." },
          )
      : intl.formatMessage(
          // i18n: First line of the dialog that schedules one post. {when} is a day and time such as Fri 18 Dec, 09:00; {zone} the time zone and its offset, such as Europe/Berlin, UTC+1.
          { id: "8x79jtj1", defaultMessage: "Goes live {when} ({zone})." },
          { when, zone: zoneLine },
        );

  const close = () => {
    if (!busy) onClose();
  };

  const done = async (title: string) => {
    notify({ tone: "success", title });
    invalidateSchedules(siteId);
    await useChanges.getState().refresh();
    onClose();
  };

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (held) {
        if (mode === "now") {
          await api("POST /api/sites/:siteId/schedules/:scheduleId/run", { params: { siteId, scheduleId: held.releaseId } });
          await done(
            intl.formatMessage(
              // i18n: Toast after a scheduled post was published now instead of at its time.
              { id: "43zem7jf", defaultMessage: "Published now" },
            ),
          );
        } else if (at && !past) {
          await api("PATCH /api/sites/:siteId/schedules/:scheduleId", { params: { siteId, scheduleId: held.releaseId }, body: { scheduledAt: at, timezone: zone } });
          await done(
            intl.formatMessage(
              // i18n: Toast after a scheduled post was moved to another time. {when} is the new day and time.
              { id: "o01zwdw9", defaultMessage: "Moved to {when}" },
              { when },
            ),
          );
        }
        return;
      }
      if (!version) return;
      const note = message.trim();
      // The posts it links to that aren't live go with it, each as it was read.
      const withIt = together.length > 0 ? { together: together.map((item) => ({ entry: item.entry, expect: item.version })) } : {};

      if (mode === "now") {
        const result = await api("POST /api/sites/:siteId/entries/publish", { params: { siteId }, body: { entry: path, expect: version, ...withIt, ...(note ? { message: note } : {}) } });

        if (!result.ok) {
          setProblem(result.sentence);
          return;
        }
        await done(
          intl.formatMessage(
            // i18n: Toast after one post was published from its own page.
            { id: "4vphio41", defaultMessage: "Published" },
          ),
        );
      } else if (at && !past) {
        await api("POST /api/sites/:siteId/entries/schedule", { params: { siteId }, body: { entry: path, expect: version, ...withIt, scheduledAt: at, timezone: zone, ...(note ? { message: note } : {}) } });
        await done(
          intl.formatMessage(
            // i18n: Toast after one post was scheduled. {when} is its day and time, such as Fri 18 Dec, 09:00.
            { id: "0g1me0ss", defaultMessage: "Scheduled for {when}" },
            { when },
          ),
        );
      }
    } catch (error) {
      setProblem(errorShape(error).message);
    } finally {
      setBusy(false);
    }
  };

  const title = held
    ? mode === "now"
      ? /* i18n: Title of the dialog that publishes a scheduled post now, before its time. */ intl.formatMessage({ id: "4hvpaldn", defaultMessage: "Publish it now?" })
      : /* i18n: Title of the dialog that moves a scheduled post to another time. */ intl.formatMessage({ id: "z2glyv0x", defaultMessage: "Reschedule this post" })
    : mode === "now"
      ? /* i18n: Title of the dialog that publishes one post now. */ intl.formatMessage({ id: "h08gogr5", defaultMessage: "Publish this post?" })
      : /* i18n: Title of the dialog that schedules one post. */ intl.formatMessage({ id: "e1zi9ud5", defaultMessage: "Schedule this post" });

  const confirm = held
    ? mode === "now"
      ? /* i18n: Button that publishes a scheduled post now. */ intl.formatMessage({ id: "a0faigbi", defaultMessage: "Publish now" })
      : /* i18n: Button that moves a scheduled post. {when} is the new day and time, such as Wed 23 Dec, 09:00. */ intl.formatMessage({ id: "te2azfri", defaultMessage: "Move to {when}" }, { when })
    : together.length > 0
      ? mode === "now"
        ? /* i18n: Button that publishes a post with the posts it links to that aren't live yet. {count} is how many posts, 2 or more. */ intl.formatMessage({ id: "3478br9z", defaultMessage: "{count, plural, =2 {Publish both} other {Publish all #}}" }, { count: together.length + 1 })
        : /* i18n: Button that schedules a post with the posts it links to that aren't live yet, for the same time. {count} is how many posts, 2 or more; {when} the day and time, such as Fri 18 Dec, 09:00. */ intl.formatMessage({ id: "tqqmu2ho", defaultMessage: "{count, plural, =2 {Schedule both for {when}} other {Schedule all # for {when}}}" }, { count: together.length + 1, when })
      : mode === "now"
        ? /* i18n: Button that publishes one post now. */ intl.formatMessage({ id: "4mioz1l1", defaultMessage: "Publish" })
        : /* i18n: Button that schedules one post. {when} is its day and time, such as Fri 18 Dec, 09:00. */ intl.formatMessage({ id: "sihb59uz", defaultMessage: "Schedule for {when}" }, { when });

  const scheduling = mode === "schedule";
  const ready = held ? !scheduling || !past : version !== null && !group?.blocked && !group?.refused && (!scheduling || !past);
  // What its Publish would be refused for, said before it is pressed.
  const shownProblem = problem ?? group?.refused ?? null;
  // Before the version is read, what Proof lists; after, what the version holds, with the posts that go with it.
  const media = version ? [...new Set([...files.slice(1), ...together.flatMap((item) => item.files.slice(1))])] : (post?.uses.map((file) => file.path) ?? []);
  const titles = intl.formatList(
    together.map((item) => `“${item.title}”`),
    { type: "conjunction" },
  );

  return (
    <Dialog
      open={open}
      onClose={close}
      dismissible={!busy}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            {/* i18n: Button that closes the dialog without publishing or scheduling. */ intl.formatMessage({ id: "vlngpkk8", defaultMessage: "Cancel" })}
          </Button>
          <Button variant="primary" onClick={() => void submit()} disabled={!ready || busy}>
            {confirm}
          </Button>
        </>
      }
    >
      <div className="publish-post">
        {held ? (
          <p className="publish-post__now">
            {heldWith.length > 0
              ? intl.formatMessage(
                  // i18n: In the dialog for a scheduled post that goes live with other posts in the same release: when they go live now. {when} is a day and time, such as Fri 18 Dec, 09:00; {titles} the other posts' titles in quotes, such as “Ana Ruiz” and “Lena Park”.
                  { id: "quzcgr9p", defaultMessage: "Now: {when}, with {titles}." },
                  { when: whenText(intl, held.scheduledAt, held.timezone ?? browserZone), titles: intl.formatList(heldWith.map((item) => `“${item.title}”`), { type: "conjunction" }) },
                )
              : intl.formatMessage(
                  // i18n: In the dialog for a scheduled post: when it goes live now. {when} is a day and time, such as Fri 18 Dec, 09:00.
                  { id: "yh4ikxka", defaultMessage: "Now: {when}." },
                  { when: whenText(intl, held.scheduledAt, held.timezone ?? browserZone) },
                )}
          </p>
        ) : post ? (
          <div className="publish-post__scope">
            {scopeLines(intl, media, together.length + 1, others, lead).map((line) => (
              <p key={line}>{line}</p>
            ))}
            {together.length > 0 ? (
              <p>
                {intl.formatMessage(
                  // i18n: In the dialog that publishes or schedules a post that links to posts that aren't live yet, so they go together. {titles} names them, such as “Ana Ruiz” and “Lena Park”; {count} is how many.
                  { id: "ktr6dzey", defaultMessage: "{count, plural, =1 {{titles} isn't live yet. This post links to it, so they go live together.} other {{titles} aren't live yet. This post links to them, so they all go live together.}}" },
                  { titles, count: together.length },
                )}
              </p>
            ) : null}
            {renamed ? (
              <p className="publish-post__warning">
                {intl.formatMessage(
                  // i18n: In the dialog that publishes a new post, when a post of the same collection was deleted and isn't published yet, as a rename leaves it. {title} is that post's title.
                  { id: "qyg435io", defaultMessage: "If this post replaces “{title}”, publish that deletion too. Until then its old address stays live." },
                  { title: renamed.title },
                )}
              </p>
            ) : null}
          </div>
        ) : null}
        {scheduling ? (
          <div className="publish-post__when">
            <Field label={/* i18n: Label of the day select when scheduling a post. */ intl.formatMessage({ id: "kl46cig4", defaultMessage: "Day" })}>
              <Select value={day} onChange={setDay} options={dayOptions} />
            </Field>
            <Field label={/* i18n: Label of the time select when scheduling a post, in steps of 15 minutes. */ intl.formatMessage({ id: "yazxambv", defaultMessage: "Time" })}>
              <Select value={time} onChange={setTime} options={timeOptions} />
            </Field>
            <Field label={/* i18n: Label of the time zone select when scheduling a post. */ intl.formatMessage({ id: "n2wtpeez", defaultMessage: "Time zone" })}>
              <Select value={zone} onChange={changeZone} options={zones.map((value) => ({ value, label: value }))} />
            </Field>
            {past ? (
              <p className="publish-post__warning" role="status">
                {/* i18n: In the dialog that schedules a post, when the chosen time has passed or is less than a minute away. */ intl.formatMessage({ id: "tmohp9uc", defaultMessage: "Pick a time at least a minute from now." })}
              </p>
            ) : null}
          </div>
        ) : null}
        {held ? null : (
          <Field label={/* i18n: Label of the note saved with the published version, shown in Version history. */ intl.formatMessage({ id: "tv8bucsa", defaultMessage: "Note for version history" })}>
            <Input value={message} onChange={(event) => setMessage(event.target.value)} maxLength={200} />
          </Field>
        )}
        {group?.blocked ? (
          <p className="publish-post__problem" role="alert">
            {group.blocked.sentence}{" "}
            <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(group.blocked.entry)}`} onClick={onClose}>
              {intl.formatMessage(
                // i18n: Link in the dialog that publishes a post, to the post it links to that can't go live yet. {title} is that post's title.
                { id: "msrkxd5m", defaultMessage: "Open “{title}”" },
                { title: group.blocked.title },
              )}
            </Link>
          </p>
        ) : null}
        {shownProblem ? (
          <p className="publish-post__problem" role="alert">
            {shownProblem}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

export default PublishPostDialog;
