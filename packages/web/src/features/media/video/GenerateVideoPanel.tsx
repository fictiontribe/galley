import { useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";
import type { Job, MediaItem, VideoAspect } from "@galley/core/types";
import { api, errorShape, isApiFailure, rawFileUrl } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { useQuery } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { keys } from "@/lib/sync";
import { Button, ErrorState, Field, IconButton, ProofMark, SegmentedControl, Select, Skeleton, Textarea, Toggle, buttonClass } from "@/ui";
import { MediaGrid } from "../MediaGrid";
import { CANDIDATE_HOURS, choices, costLine, defaultDuration, modelFacts, modelOptionLabel } from "./cost";
import { useVideoJobs } from "./jobs";
import { preferredProvider, useVideoPrefs } from "./prefs";
import { BrandDirectionNote } from "@/features/brand/BrandDirectionNote";
import { useImageryDirection } from "@/features/brand/useBrand";
import "./video.css";
import { SettingsLink } from "@/features/accounts/SettingsLink";

const ASPECTS: readonly VideoAspect[] = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
/** What the engine accepts as a first frame (ai/videos/service.ts). */
const FRAME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export interface GenerateVideoPanelProps {
  siteId: string;
  /** Close without starting. */
  onCancel?: () => void;
  /** The job started: the dialog can close; the video is followed on the Media screen. */
  onStarted: (job: Job) => void;
}

/** Picks a picture from the site's media for the video to start from. */
function FirstFrame({ siteId, value, onChange }: { siteId: string; value: MediaItem | null; onChange: (item: MediaItem | null) => void }) {
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  const media = useQuery(keys.media(siteId), () => api("GET /api/sites/:siteId/media", { params: { siteId } }));
  const pictures = (media.data?.items ?? []).filter((item) => FRAME_TYPES.has(item.type));
  return (
    <Field
      // i18n: Label of the video generator's choice of a first frame. Short.
      label={intl.formatMessage({ id: "mo1u340f", defaultMessage: "Start from a picture" })}
      group
      // i18n: Under “Start from a picture” in the video generator. PNG, JPEG and WebP are file formats.
      hint={intl.formatMessage({ id: "mba9njwk", defaultMessage: "Optional. The video begins on this picture — PNG, JPEG or WebP from media." })}
    >
      <div className="vid-frame">
        {value ? (
          <span className="vid-frame__chosen">
            <img src={rawFileUrl(siteId, value.path)} alt="" />
            <span className="vid-frame__name">{value.name}</span>
            <IconButton icon="close" label={/* i18n: Tooltip of the × beside the chosen first frame in the video generator. {name} is the picture's file name. */ intl.formatMessage({ id: "rmnmnidn", defaultMessage: "Don’t start from {name}" }, { name: value.name })} onClick={() => onChange(null)} />
          </span>
        ) : null}
        <Button size="sm" variant="secondary" icon="image" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open
            ? /* i18n: Button in the video generator that hides the grid of pictures to start from. */ intl.formatMessage({ id: "sh94jwix", defaultMessage: "Close the pictures" })
            : value
              ? /* i18n: Button in the video generator that shows the pictures to start from, when one is chosen. */ intl.formatMessage({ id: "a611boza", defaultMessage: "Choose another…" })
              : /* i18n: Button in the video generator that shows the pictures to start from. */ intl.formatMessage({ id: "gylargp8", defaultMessage: "Choose a picture…" })}
        </Button>
      </div>
      {open ? (
        media.loading ? (
          <Skeleton height={120} />
        ) : pictures.length === 0 ? (
          <p className="g-hint">{/* i18n: In the video generator when media has no picture that can start a video. PNG, JPEG and WebP are file formats. */ intl.formatMessage({ id: "a38ju6yk", defaultMessage: "There are no PNG, JPEG or WebP pictures in media yet. Upload one first." })}</p>
        ) : (
          <div className="vid-frame__grid">
            <MediaGrid
              siteId={siteId}
              items={pictures}
              selected={value?.path ?? null}
              // i18n: Screen reader name of the grid of pictures a video can start from.
              label={intl.formatMessage({ id: "oo9fp39m", defaultMessage: "Pictures to start from" })}
              onSelect={(item) => onChange(item)}
              onActivate={(item) => {
                onChange(item);
                setOpen(false);
              }}
            />
          </div>
        )
      ) : null}
    </Field>
  );
}

/** Describe a video → choose what the model offers → see the cost → start. The video is made in the background. */
export function GenerateVideoPanel({ siteId, onStarted, onCancel }: GenerateVideoPanelProps) {
  const intl = useIntl();
  const providers = useQuery(keys.videoProviders(), () => api("GET /api/videos/providers"));
  const prefs = useVideoPrefs();
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const { managed, creditMillicents, disabled: aiDisabled, manageUrl } = useManagedAi();
  const list = useMemo(() => providers.data?.providers ?? [], [providers.data]);
  // The site's imagery direction rides along with the request, as it does for images.
  const brandDirection = useImageryDirection(siteId);

  const [prompt, setPrompt] = useState("");
  const [providerId, setProviderId] = useState("");
  const [modelId, setModelId] = useState("");
  const [duration, setDuration] = useState<string>("");
  const [resolution, setResolution] = useState("");
  const [aspect, setAspect] = useState<VideoAspect | "">("");
  const [audio, setAudio] = useState(true);
  const [frame, setFrame] = useState<MediaItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Start from the service and model chosen in Settings, else the first set up.
  useEffect(() => {
    if (providerId || list.length === 0 || !prefs.ready) return;
    const provider = preferredProvider(list, prefs.provider);
    if (!provider) return;
    setProviderId(provider.id);
    setModelId(prefs.provider === provider.id && prefs.model && provider.models.some((model) => model.id === prefs.model) ? prefs.model : provider.defaultModel);
  }, [list, providerId, prefs.provider, prefs.model, prefs.ready]);

  const provider = list.find((item) => item.id === providerId);
  const model = provider?.models.find((item) => item.id === modelId) ?? provider?.models.find((item) => item.id === provider.defaultModel) ?? provider?.models[0];
  const durations = choices(model?.durations);
  const resolutions = choices(model?.resolutions);
  const aspects = choices(model?.aspects).filter((value): value is VideoAspect => (ASPECTS as readonly string[]).includes(value));

  // A new model resets the options to what it offers.
  useEffect(() => {
    setDuration(defaultDuration(model)?.toString() ?? "");
    setResolution(model?.resolutions?.[0] ?? "");
    setAspect((model?.aspects?.find((value) => (ASPECTS as readonly string[]).includes(value)) as VideoAspect | undefined) ?? "");
    setAudio(Boolean(model?.audio));
    if (!model?.supportsFirstFrame) setFrame(null);
  }, [model]);

  if (providers.loading) {
    return (
      <div className="vid-generate" aria-busy="true">
        <Skeleton height={76} />
        <Skeleton width={260} height={28} />
      </div>
    );
  }
  if (providers.status === "error" && !providers.data) {
    const missing = isApiFailure(providers.error) && providers.error.status === 404;
    return missing ? (
      <p className="g-margin-note">
        <ProofMark kind="stet" />
        <span>{/* i18n: In the video generator when the server is an older version without videos. */ intl.formatMessage({ id: "ws16oanz", defaultMessage: "This server doesn’t make videos. A newer version of the app does, with a video plugin turned on." })}</span>
      </p>
    ) : (
      <ErrorState compact title={/* i18n: Error in the video generator when its list of video services can't be loaded. */ intl.formatMessage({ id: "yrfklzbf", defaultMessage: "Couldn’t load the video services" })} error={providers.error} onRetry={() => void providers.refetch()} />
    );
  }
  if (list.length === 0) {
    return (
      <div className="vid-generate">
        <div className="vid-setup">
          {managed ? (
            <>
              <p className="vid-setup__title">
                {aiDisabled
                  ? /* i18n: Heading in the video generator on a Galley Cloud site whose AI a workspace manager switched off. */ intl.formatMessage({ id: "s91e3xrj", defaultMessage: "AI is switched off for this site." })
                  : /* i18n: Heading in the video generator on a Galley Cloud site with no video plugin on. */ intl.formatMessage({ id: "b47jyo2t", defaultMessage: "Video generation isn’t available right now." })}
              </p>
              <p className="vid-setup__body">
                {aiDisabled
                  ? /* i18n: Under “AI is switched off for this site.” in the video generator. Galley Cloud is a product name; a workspace manager is a Cloud role. */ intl.formatMessage({ id: "gmdqsl5t", defaultMessage: "A workspace manager can turn AI on in Galley Cloud." })
                  : /* i18n: Under “Video generation isn’t available right now.” in the video generator. */ intl.formatMessage({ id: "fxozbwce", defaultMessage: "Video generation uses your Galley AI credits when a video plugin is enabled." })}
              </p>
              {manageUrl ? (
                <a className={buttonClass("primary", "sm")} href={manageUrl} target="_blank" rel="noopener noreferrer">
                  {/* i18n: Button that opens the Galley Cloud dashboard in a new tab. Galley Cloud is a product name. */ intl.formatMessage({ id: "w5f9mj8s", defaultMessage: "Open Galley Cloud" })}
                </a>
              ) : null}
            </>
          ) : (
            <>
              <p className="vid-setup__title">{/* i18n: Heading in the video generator when no video plugin is turned on. */ intl.formatMessage({ id: "hksuoeb8", defaultMessage: "No video service is set up yet." })}</p>
              <p className="vid-setup__body">
                {/* i18n: Under “No video service is set up yet.” OpenRouter is a product name; Plugins is the Plugins screen. */ intl.formatMessage({ id: "hlxozkdv", defaultMessage: "Videos are made by a plugin. OpenRouter comes with the app: turn it on in Plugins and add its API key, then come back here." })}
              </p>
              <SettingsLink route="POST /api/plugins/enabled" className={buttonClass("primary", "sm")} to="/plugins">
                {/* i18n: Button in the video generator that opens the Plugins screen. */ intl.formatMessage({ id: "oph28df7", defaultMessage: "Open plugins" })}
              </SettingsLink>
            </>
          )}
        </div>
      </div>
    );
  }

  const seconds = duration ? Number(duration) : undefined;
  const ready = Boolean(provider?.configured && !aiDisabled && model && prompt.trim().length >= 3);

  const start = async () => {
    if (!provider || !model) return;
    setBusy(true);
    setError(null);
    try {
      const job = await api("POST /api/sites/:siteId/videos/generate", {
        params: { siteId },
        body: {
          prompt: prompt.trim(),
          provider: provider.id,
          model: model.id,
          ...(seconds ? { durationSeconds: seconds } : {}),
          ...(resolution && resolutions.length ? { resolution } : {}),
          ...(aspect && aspects.length ? { aspect } : {}),
          ...(model.audio ? { audio } : {}),
          ...(frame && model.supportsFirstFrame ? { firstFramePath: frame.path } : {}),
          ...(brandDirection ? { brandDirection } : {}),
        },
      });
      useVideoJobs.getState().track({ jobId: job.id, siteId, prompt: prompt.trim(), startedAt: job.startedAt });
      onStarted(job);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const unconfigured = isApiFailure(error) && error.shape.code === "unconfigured";
  return (
    <div className="vid-generate">
      {managed && aiDisabled ? (
        <div className="vid-setup" role="status">
          <p className="vid-setup__title">{/* i18n: Heading in the video generator on a Galley Cloud site whose AI a workspace manager switched off. */ intl.formatMessage({ id: "eo3kmdqi", defaultMessage: "AI is switched off for this site." })}</p>
          <p className="vid-setup__body">{/* i18n: Under “AI is switched off for this site.” in the video generator. Galley Cloud is a product name; a workspace manager is a Cloud role. */ intl.formatMessage({ id: "r7dxlm45", defaultMessage: "A workspace manager can turn it on in Galley Cloud." })}</p>
          {manageUrl ? (
            <a className={buttonClass("primary", "sm")} href={manageUrl} target="_blank" rel="noopener noreferrer">
              {/* i18n: Button that opens the Galley Cloud dashboard in a new tab. Galley Cloud is a product name. */ intl.formatMessage({ id: "ua305uqn", defaultMessage: "Open Galley Cloud" })}
            </a>
          ) : null}
        </div>
      ) : provider && !provider.configured ? (
        <div className="vid-setup" role="status">
          {managed ? (
            <>
              <p className="vid-setup__title">{/* i18n: Heading in the video generator on a Galley Cloud site whose chosen video service isn't available. */ intl.formatMessage({ id: "ewchj7vj", defaultMessage: "Video generation isn’t currently available for this site." })}</p>
              <p className="vid-setup__body">{/* i18n: Under “Video generation isn’t currently available for this site.” Galley Cloud is a product name. */ intl.formatMessage({ id: "da7tut9n", defaultMessage: "Check this site’s AI settings in Galley Cloud." })}</p>
              {manageUrl ? (
                <a className={buttonClass("primary", "sm")} href={manageUrl} target="_blank" rel="noopener noreferrer">
                  {/* i18n: Button that opens the Galley Cloud dashboard in a new tab. Galley Cloud is a product name. */ intl.formatMessage({ id: "pjp19xoo", defaultMessage: "Open Galley Cloud" })}
                </a>
              ) : null}
            </>
          ) : (
            <>
              <p className="vid-setup__title">{/* i18n: Heading in the video generator when the chosen video service has no key yet. {provider} is its name, such as OpenRouter. */ intl.formatMessage({ id: "pt11vc39", defaultMessage: "{provider} needs its API key before it can make videos." }, { provider: provider.label })}</p>
              <p className="vid-setup__body">
                {intl.formatMessage(
                  /* i18n: Under “{provider} needs its API key before it can make videos.” {place} is hosted when this editor runs
                     on a server, other on a person's own computer. The Plugins screen is where plugins are turned on and set up. */
                  { id: "e0a2t651", defaultMessage: "Add the key on the Plugins screen. It’s kept on this {place, select, hosted {server} other {computer}} with the app’s other keys, and never shown again." },
                  { place: hosted ? "hosted" : "other" },
                )}
              </p>
              <SettingsLink route="PUT /api/plugins/settings" className={buttonClass("primary", "sm")} to="/plugins">
                {/* i18n: Button in the video generator that opens the Plugins screen, where the service's key goes. */ intl.formatMessage({ id: "wc4pt9nh", defaultMessage: "Add the key" })}
              </SettingsLink>
            </>
          )}
        </div>
      ) : null}
      <Field
        // i18n: Label of the video generator's description box.
        label={intl.formatMessage({ id: "w4pjhvre", defaultMessage: "Describe the video" })}
        // i18n: Under “Describe the video” in the video generator.
        hint={intl.formatMessage({ id: "fwncsbrx", defaultMessage: "What happens, where, and how the camera moves. A sentence or two is plenty." })}
      >
        <Textarea
          value={prompt}
          rows={3}
          maxRows={8}
          // i18n: Placeholder of the video generator's description box: an example description of a short film.
          placeholder={intl.formatMessage({ id: "mimlrf7s", defaultMessage: "Slow push-in on a loaf being sliced on a floured board, morning light from the left…" })}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </Field>
      <BrandDirectionNote direction={brandDirection} />
      <div className="app-form-row">
        {list.length > 1 ? (
          <Field label={/* i18n: Label of the video generator's menu of video services. Short. */ intl.formatMessage({ id: "xvshsk4m", defaultMessage: "Service" })}>
            <Select
              value={providerId}
              onChange={(next) => {
                setProviderId(next);
                setModelId(list.find((item) => item.id === next)?.defaultModel ?? "");
              }}
              options={list.map((item) => ({
                value: item.id,
                label: item.configured
                  ? item.label
                  : managed
                    ? /* i18n: Option of the video generator's service menu on Galley Cloud, for a service that isn't available. {provider} is its name. */ intl.formatMessage({ id: "m5g25svs", defaultMessage: "{provider} — unavailable" }, { provider: item.label })
                    : /* i18n: Option of the video generator's service menu, for a service whose key isn't added yet. {provider} is its name. */ intl.formatMessage({ id: "o5j7s99i", defaultMessage: "{provider} — needs its key" }, { provider: item.label }),
              }))}
            />
          </Field>
        ) : null}
        {provider ? (
          <Field label={/* i18n: Label of the video generator's menu of models of the chosen service. Short. */ intl.formatMessage({ id: "lgv729z9", defaultMessage: "Model" })} hint={model ? modelFacts(model) : undefined}>
            <Select
              value={model?.id ?? ""}
              onChange={setModelId}
              options={provider.models.map((item) => ({ value: item.id, label: modelOptionLabel(item, managed ? creditMillicents : undefined) }))}
            />
          </Field>
        ) : null}
      </div>
      {durations.length > 0 || resolutions.length > 0 || aspects.length > 0 ? (
        <div className="vid-generate__row">
          {durations.length > 0 ? (
            <Field label={/* i18n: Label of the video generator's choice of length. Short. */ intl.formatMessage({ id: "kq4athfd", defaultMessage: "Length" })} group>
              <SegmentedControl
                // i18n: Screen reader name of the video generator's choice of length.
                label={intl.formatMessage({ id: "eofwtmwa", defaultMessage: "Length in seconds" })}
                options={durations.map((value) => ({
                  value: String(value),
                  // i18n: Option of the video generator's Length choice: a number of seconds, abbreviated. Short.
                  label: intl.formatMessage({ id: "mxz99k7l", defaultMessage: "{seconds} s" }, { seconds: String(value) }),
                  // i18n: Tooltip of an option of the video generator's Length choice: a number of seconds (English has always said “seconds” here, even for one).
                  title: intl.formatMessage({ id: "ebyj1ech", defaultMessage: "{seconds, plural, one {# seconds} other {# seconds}}" }, { seconds: value }),
                }))}
                value={duration}
                onChange={setDuration}
              />
            </Field>
          ) : null}
          {resolutions.length > 1 ? (
            <Field label={/* i18n: Label of the video generator's choice of resolution (720p, 1080p…). Short. */ intl.formatMessage({ id: "vd26ogyk", defaultMessage: "Resolution" })} group>
              <SegmentedControl label={/* i18n: Screen reader name of the video generator's choice of resolution. */ intl.formatMessage({ id: "ed4s5783", defaultMessage: "Resolution" })} options={resolutions.map((value) => ({ value, label: value }))} value={resolution} onChange={setResolution} />
            </Field>
          ) : null}
          {aspects.length > 1 ? (
            <Field label={/* i18n: Label of the video generator's choice of aspect ratio (16:9, 1:1…). Short. */ intl.formatMessage({ id: "sgwndpwr", defaultMessage: "Shape" })} group>
              <SegmentedControl label={/* i18n: Screen reader name of the video generator's choice of aspect ratio. */ intl.formatMessage({ id: "wr57yewq", defaultMessage: "Shape" })} options={aspects.map((value) => ({ value, label: value }))} value={aspect} onChange={(value) => setAspect(value as VideoAspect)} />
            </Field>
          ) : null}
        </div>
      ) : null}
      {model?.audio ? <Toggle
          checked={audio}
          onChange={setAudio}
          // i18n: Switch in the video generator: make the video with sound. Short.
          label={intl.formatMessage({ id: "tcndbwgq", defaultMessage: "With sound" })}
          // i18n: Under the With sound switch in the video generator.
          description={intl.formatMessage({ id: "tqotbt2x", defaultMessage: "The model adds sound to match the picture." })}
        /> : null}
      {model?.supportsFirstFrame ? <FirstFrame siteId={siteId} value={frame} onChange={setFrame} /> : null}

      <div className="vid-cost" aria-live="polite">
        <ProofMark kind="reg" />
        <span>
          {costLine(
            model,
            seconds,
            provider?.label ?? /* i18n: Stands for the video service's name in the cost line while none is chosen yet (“the service doesn’t publish a price for this model…”). */ intl.formatMessage({ id: "a48r3b4h", defaultMessage: "the service" }),
            managed ? creditMillicents : undefined,
          )}
        </span>
      </div>
      <p className="g-hint vid-generate__limits">
        {intl.formatMessage(
          // i18n: Under the cost line in the video generator. MP4 is a file format; {hours} is how many hours the server keeps a made video.
          { id: "u1q09a5j", defaultMessage: "It takes a few minutes, and you can leave this screen while it’s made. Media keeps MP4 videos up to 25 MB; a finished video waits {hours, plural, one {# hour} other {# hours}} for you to save it." },
          { hours: CANDIDATE_HOURS },
        )}
      </p>

      {error ? (
        <ErrorState
          compact
          title={
            unconfigured
              ? /* i18n: Error title in the video generator when the video service isn't set up (no key, or a wrong one). */ intl.formatMessage({ id: "mmiwtu1u", defaultMessage: "The video service needs attention" })
              : /* i18n: Error title in the video generator when the video couldn't be started. */ intl.formatMessage({ id: "uj4mfn9e", defaultMessage: "Couldn’t start the video" })
          }
          message={
            managed
              ? /* i18n: Error in the video generator on Galley Cloud. {reason} is why, a sentence of its own in the server's words. */ intl.formatMessage({ id: "w6jle69s", defaultMessage: "{reason} No credits were used." }, { reason: errorShape(error).message })
              : /* i18n: Error in the video generator. {reason} is why, a sentence of its own in the server's words. */ intl.formatMessage({ id: "ypmnr1yn", defaultMessage: "{reason} Nothing was charged." }, { reason: errorShape(error).message })
          }
          detail={errorShape(error).detail}
          actions={
            unconfigured ? (
              managed ? (
                manageUrl ? (
                  <a className={buttonClass("secondary", "sm")} href={manageUrl} target="_blank" rel="noopener noreferrer">
                    {/* i18n: Button that opens the Galley Cloud dashboard in a new tab. Galley Cloud is a product name. */ intl.formatMessage({ id: "elgo4m18", defaultMessage: "Open Galley Cloud" })}
                  </a>
                ) : undefined
              ) : (
                <SettingsLink route="POST /api/plugins/enabled" className={buttonClass("secondary", "sm")} to="/plugins">
                  {/* i18n: Button under a video generator error that opens the Plugins screen. */ intl.formatMessage({ id: "v0esuwgf", defaultMessage: "Open plugins" })}
                </SettingsLink>
              )
            ) : undefined
          }
        />
      ) : null}

      <div className="vid-generate__go">
        {onCancel ? (
          <Button variant="quiet" onClick={onCancel}>
            {/* i18n: Button that closes the video generator without starting. Short. */ intl.formatMessage({ id: "dd95ga8o", defaultMessage: "Not now" })}
          </Button>
        ) : null}
        <Button
          variant="primary"
          busy={busy}
          // i18n: The Make the video button while the request is sent. Short.
          busyLabel={intl.formatMessage({ id: "dtdre98c", defaultMessage: "Starting" })}
          disabled={!ready}
          onClick={() => void start()}
        >
          {/* i18n: Button that starts making the video. */ intl.formatMessage({ id: "gmm3n2kq", defaultMessage: "Make the video" })}
        </Button>
      </div>
    </div>
  );
}
