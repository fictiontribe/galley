import { useState } from "react";
import { useIntl } from "react-intl";
import type { MediaItem, VideoCandidate } from "@galley/core/types";
import { api, errorShape, isApiFailure } from "@/lib/api";
import { usdToCredits, useManagedAi } from "@/lib/credits";
import { bytes, money, numberText } from "@/lib/format";
import { invalidate } from "@/lib/query";
import { useJob, useShowingJob } from "@/lib/stores/jobs";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Button, Field, IconButton, Input, ProofMark, Spinner } from "@/ui";
import { NAME_LENGTH, fileNameFromPrompt } from "@/features/media/fileName";
import { CANDIDATE_HOURS, VIDEO_SIZE_LIMIT } from "./cost";
import { discardVideo, useVideoJob, useVideoJobs, videoCandidateUrl, type TrackedVideo } from "./jobs";
import "./video.css";

/** One made video: play it, name it, save it into media — or throw it away. */
function Candidate({ siteId, candidate, onSaved, onGone }: { siteId: string; candidate: VideoCandidate; onSaved: (item: MediaItem) => void; onGone: () => void }) {
  const intl = useIntl();
  const { managed, creditMillicents } = useManagedAi();
  const [name, setName] = useState(() => fileNameFromPrompt(candidate.prompt, NAME_LENGTH, "video"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playable, setPlayable] = useState(true);
  const tooBig = candidate.size > VIDEO_SIZE_LIMIT;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const item = await api("POST /api/sites/:siteId/videos/save", { params: { siteId }, body: { candidateId: candidate.id, ...(name.trim() ? { filename: name.trim() } : {}) } });
      invalidate(keys.media(siteId));
      onSaved(item);
    } catch (caught) {
      setError(errorShape(caught).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="vid-candidate">
      <div className="vid-candidate__player">
        {playable ? (
          // A made video has no captions to offer: it's the person's own clip, previewed before saving.
          <video src={videoCandidateUrl(candidate.id)} controls preload="metadata" playsInline onError={() => setPlayable(false)} aria-label={/* i18n: Screen reader name of the preview of a made video, at the top of Media. {prompt} is the description it was made from. */ intl.formatMessage({ id: "cscaplfz", defaultMessage: "The video made from “{prompt}”" }, { prompt: candidate.prompt })} />
        ) : (
          <p className="vid-candidate__unplayable">{/* i18n: In place of a made video's preview when the browser can't play it. */ intl.formatMessage({ id: "efpj1tqu", defaultMessage: "This preview can’t be played in the browser. Save it to see it in media, or discard it." })}</p>
        )}
      </div>
      <div className="vid-candidate__side">
        <p className="vid-candidate__facts">
          <span>{bytes(candidate.size)}</span>
          {candidate.cost !== undefined ? (
            <span>
              {managed
                ? /* i18n: Beside a made video's size: what it used of the Galley AI credits. {amount} is a number. Short. */ intl.formatMessage({ id: "osfbirgf", defaultMessage: "Credits {amount}" }, { amount: numberText(usdToCredits(candidate.cost, creditMillicents)) })
                : /* i18n: Beside a made video's size: what the service charged. {amount} is a price, such as “$0.40”. Short. */ intl.formatMessage({ id: "xt95iw0c", defaultMessage: "Cost {amount}" }, { amount: money(candidate.cost) })}
            </span>
          ) : null}
        </p>
        {tooBig ? (
          <p className="g-margin-note vid-candidate__warn">
            <ProofMark kind="bang" />
            <span>{/* i18n: Beside a made video over the media library's 25 MB limit. */ intl.formatMessage({ id: "mxsgbf9o", defaultMessage: "It’s larger than 25 MB, the most media keeps, so it can’t be saved. Make a shorter or lower-resolution one." })}</span>
          </p>
        ) : (
          <Field
            // i18n: Label of the file name box for a made video. Short.
            label={intl.formatMessage({ id: "bnjezvgx", defaultMessage: "Name it" })}
            // i18n: Under “Name it” for a made video. .mp4 is the file type: keep it as it is.
            hint={intl.formatMessage({ id: "n2z7ibdd", defaultMessage: "Lowercase words with hyphens; .mp4 is added for you." })}
            error={error ?? undefined}
          >
            <Input value={name} mono onChange={(event) => setName(event.target.value)} /* i18n-ignore: a sample file name */ placeholder="loaf-being-sliced" />
          </Field>
        )}
        <div className="vid-candidate__actions">
          <Button
            variant="quiet"
            onClick={() => {
              void discardVideo(candidate.id);
              onGone();
            }}
          >
            {/* i18n: Button that throws a made video away. Short. */ intl.formatMessage({ id: "qv8zt7bs", defaultMessage: "Discard" })}
          </Button>
          <Button
            variant="secondary"
            busy={saving}
            // i18n: The Save to media button while it saves. Short.
            busyLabel={intl.formatMessage({ id: "yngsx9t8", defaultMessage: "Saving" })}
            disabled={tooBig}
            onClick={() => void save()}
          >
            {/* i18n: Button that saves a made video into media. */ intl.formatMessage({ id: "gx7dwj7q", defaultMessage: "Save to media" })}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** One video being made, or made: progress while it runs, the result when it's done. */
function VideoJobRow({ video, onSaved }: { video: TrackedVideo; onSaved: (item: MediaItem) => void }) {
  const intl = useIntl();
  const { managed } = useManagedAi();
  const status = useVideoJob(video.jobId);
  const live = useJob(video.jobId);
  const forget = useVideoJobs((s) => s.forget);
  const [gone, setGone] = useState<string[]>([]);
  // Shown here, so the activity tray leaves it out while this screen is open.
  useShowingJob(video.jobId);
  const job = live ?? status.data?.job ?? null;
  const candidates = (status.data?.candidates ?? []).filter((candidate) => !gone.includes(candidate.id));

  if (status.status === "error" && !status.data) {
    const unknown = isApiFailure(status.error) && status.error.status === 404;
    return (
      <li className="vid-job vid-job--error">
        <div className="vid-job__head">
          <ProofMark kind="bang" />
          <span className="vid-job__prompt">“{video.prompt}”</span>
          <IconButton icon="close" label={/* i18n: Tooltip of the × that removes a video from the list at the top of Media. Short. */ intl.formatMessage({ id: "ux55m35q", defaultMessage: "Dismiss" })} onClick={() => forget(video.jobId)} />
        </div>
        <p className="vid-job__detail">
          {unknown
            ? managed
              ? /* i18n: At the top of Media, for a video the server no longer knows, on Galley Cloud. */ intl.formatMessage({ id: "b3wuagbf", defaultMessage: "This video isn’t known any more — the app was restarted or it expired. No further credits will be used for it." })
              : /* i18n: At the top of Media, for a video the server no longer knows. */ intl.formatMessage({ id: "u8ylhi6u", defaultMessage: "This video isn’t known any more — the app was restarted or it expired. Nothing more will be charged for it." })
            : errorShape(status.error).message}
        </p>
      </li>
    );
  }
  if (!job) {
    return (
      <li className="vid-job">
        <div className="vid-job__head">
          <Spinner label={/* i18n: Screen reader label of the spinner while a video's state is read, at the top of Media. */ intl.formatMessage({ id: "bji2alrb", defaultMessage: "Reading" })} />
          <span className="vid-job__prompt">“{video.prompt}”</span>
        </div>
      </li>
    );
  }

  const percent = job.progress !== undefined ? Math.round(job.progress * 100) : null;
  const done = job.state === "done";
  const left = done && status.data && !status.fetching && candidates.length === 0;

  return (
    <li className={`vid-job vid-job--${job.state}`}>
      <div className="vid-job__head">
        {job.state === "running" ? <Spinner label={/* i18n: Screen reader label of the spinner while a video is made, at the top of Media. */ intl.formatMessage({ id: "ldzhy6sn", defaultMessage: "Making the video" })} /> : <ProofMark kind={done ? "reg" : "bang"} />}
        <span className="vid-job__prompt">“{video.prompt}”</span>
        {job.state !== "running" ? <IconButton icon="close" label={done && candidates.length ? /* i18n: Tooltip of the × beside a made video not saved yet: throws it away and removes it from the list. */ intl.formatMessage({ id: "h0vejawb", defaultMessage: "Discard and dismiss" }) : /* i18n: Tooltip of the × that removes a video from the list at the top of Media. Short. */ intl.formatMessage({ id: "fmis60mi", defaultMessage: "Dismiss" })} onClick={() => {
          for (const candidate of candidates) void discardVideo(candidate.id);
          forget(video.jobId);
        }} /> : null}
      </div>
      <p className="vid-job__detail" role="status">
        {job.detail ??
          (job.state === "running"
            ? /* i18n: Under a video being made, at the top of Media, before the service says more. */ intl.formatMessage({ id: "n6cqlpx4", defaultMessage: "Working…" })
            : done
              ? /* i18n: Under a made video, at the top of Media. */ intl.formatMessage({ id: "h9aidl4w", defaultMessage: "The video is ready." })
              : /* i18n: Under a video that stopped before it was made, at the top of Media. */ intl.formatMessage({ id: "w2440d9w", defaultMessage: "Stopped." }))}
        {job.state === "error" ? ` ${/* i18n: Added after why making a video failed, at the top of Media. */ intl.formatMessage({ id: "timibbou", defaultMessage: "Nothing was added to media." })}` : ""}
      </p>
      {job.state === "running" ? (
        <div className="app-progress" role="progressbar" aria-label={/* i18n: Screen reader name of the progress bar of a video being made. {prompt} is the description it is made from. */ intl.formatMessage({ id: "tvw40qkb", defaultMessage: "Making “{prompt}”" }, { prompt: video.prompt })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
          <span className={percent === null ? "app-progress__bar app-progress__bar--indeterminate" : "app-progress__bar"} style={percent === null ? undefined : { inlineSize: `${percent}%` }} />
        </div>
      ) : null}
      {done && candidates.length > 0 ? (
        <>
          {candidates.map((candidate) => (
            <Candidate
              key={candidate.id}
              siteId={video.siteId}
              candidate={candidate}
              onGone={() => {
                const rest = candidates.filter((other) => other.id !== candidate.id);
                setGone((ids) => [...ids, candidate.id]);
                if (rest.length === 0) forget(video.jobId);
              }}
              onSaved={(item) => {
                const rest = candidates.filter((other) => other.id !== candidate.id);
                setGone((ids) => [...ids, candidate.id]);
                if (rest.length === 0) forget(video.jobId);
                onSaved(item);
              }}
            />
          ))}
          <p className="g-hint">
            {/* i18n: Under a made video, at the top of Media. {hours} is how many hours the server keeps it. */ intl.formatMessage({ id: "kyjhl7m1", defaultMessage: "Kept for {hours, plural, one {# hour} other {# hours}} from when it was made, unless you save it." }, { hours: CANDIDATE_HOURS })}
          </p>
        </>
      ) : null}
      {left ? <p className="g-hint">{/* i18n: At the top of Media, once every video a request made was saved or thrown away. */ intl.formatMessage({ id: "jn1wjcia", defaultMessage: "Nothing left to save from this one." })}</p> : null}
    </li>
  );
}

/** The site's videos being made and waiting to be saved, at the top of Media. Nothing when there are none. */
export function VideoJobs({ siteId, onSaved }: { siteId: string; onSaved: (item: MediaItem) => void }) {
  const intl = useIntl();
  const tracked = useVideoJobs((s) => s.tracked).filter((video) => video.siteId === siteId);
  if (tracked.length === 0) return null;
  return (
    <section className="vid-jobs" aria-label={/* i18n: Screen reader name of the videos being made or waiting to be saved, at the top of Media. */ intl.formatMessage({ id: "ruo6j8dq", defaultMessage: "Videos" })}>
      <h2 className="g-eyebrow vid-jobs__title">
        {/* i18n: Small heading over the videos being made or waiting to be saved, at the top of Media. {count} is how many. Short. */ intl.formatMessage({ id: "x9ix0uqn", defaultMessage: "{count, plural, =1 {Video} other {Videos}}" }, { count: tracked.length })}
      </h2>
      <ul className="vid-jobs__list">
        {tracked.map((video) => (
          <VideoJobRow key={video.jobId} video={video} onSaved={onSaved} />
        ))}
      </ul>
    </section>
  );
}
