import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { ImageAspect, ImageCandidate, MediaItem } from "@galley/core/types";
import { api, candidateUrl, errorShape, isApiFailure } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { invalidate, useQuery } from "@/lib/query";
import { keys } from "@/lib/sync";
import { Button, ErrorState, Field, Input, ProofMark, SegmentedControl, Select, Skeleton, Textarea, buttonClass, cx } from "@/ui";
import { fileNameFromPrompt } from "@/features/media/fileName";
import { imageModelFacts, modelOptionLabel } from "./video/cost";
import { BrandDirectionNote } from "@/features/brand/BrandDirectionNote";
import { useImageryDirection } from "@/features/brand/useBrand";
import { SettingsLink } from "@/features/accounts/SettingsLink";
import { useMay } from "@/lib/may";

/** The built-in generator: labelled placeholder artwork, no key needed. */
const PLACEHOLDER = "mock";
const ASPECTS: ImageAspect[] = ["16:9", "3:2", "4:3", "1:1", "3:4", "2:3", "9:16"];
const COUNTS = ["1", "2", "3", "4"] as const;

export interface GeneratePanelProps {
  siteId: string;
  /** A saved image, ready to use. */
  onSaved: (item: MediaItem) => void;
  /** Start from this description (e.g. the field's label). */
  initialPrompt?: string;
}

function discard(candidates: readonly ImageCandidate[], keep?: string): void {
  for (const candidate of candidates) {
    if (candidate.id !== keep) void api("DELETE /api/images/candidates/:candidateId", { params: { candidateId: candidate.id } }).catch(() => undefined);
  }
}

/** Describe an image → a few candidates → pick one, name it, save it into media. The rest are thrown away. */
export function GeneratePanel({ siteId, onSaved, initialPrompt = "" }: GeneratePanelProps) {
  const intl = useIntl();
  const providers = useQuery(["images", "providers"], () => api("GET /api/images/providers"));
  const settings = useQuery(keys.settings(), () => api("GET /api/settings"));
  const mayChooseService = useMay()("PATCH /api/settings");
  const { managed, creditMillicents, disabled: aiDisabled, manageUrl } = useManagedAi();
  const configured = useMemo(
    () => (providers.data?.providers ?? []).filter((provider) => provider.configured && !(aiDisabled && provider.id !== PLACEHOLDER)),
    [providers.data, aiDisabled],
  );
  // The site's imagery direction rides along with every request, as it does when the assistant makes an image.
  const brandDirection = useImageryDirection(siteId);

  const [prompt, setPrompt] = useState(initialPrompt);
  const [style, setStyle] = useState("");
  const [aspect, setAspect] = useState<ImageAspect>("16:9");
  const [howMany, setHowMany] = useState<(typeof COUNTS)[number]>("2");
  const [providerId, setProviderId] = useState("");
  const [modelId, setModelId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [candidates, setCandidates] = useState<ImageCandidate[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  // Default to what Settings says is used: the chosen service, or (none chosen) the built-in placeholders.
  useEffect(() => {
    if (providerId || configured.length === 0 || !settings.data) return;
    const preferred = configured.find((provider) => provider.id === settings.data?.images.provider) ?? configured.find((provider) => provider.id === PLACEHOLDER) ?? configured[0];
    if (preferred) {
      setProviderId(preferred.id);
      setModelId(settings.data?.images.provider === preferred.id && settings.data.images.model ? settings.data.images.model : preferred.defaultModel);
    }
  }, [configured, settings.data, providerId]);

  // Leaving with unsaved candidates throws them away.
  const unsaved = useRef(candidates);
  unsaved.current = candidates;
  useEffect(() => () => discard(unsaved.current), []);

  const provider = configured.find((item) => item.id === providerId);
  const allProviders = providers.data?.providers ?? [];

  const generate = async () => {
    setBusy(true);
    setError(null);
    discard(candidates);
    setCandidates([]);
    setChosen(null);
    try {
      const result = await api("POST /api/sites/:siteId/images/generate", {
        params: { siteId },
        body: {
          prompt: prompt.trim(),
          aspect,
          count: Number(howMany),
          ...(style.trim() ? { style: style.trim() } : {}),
          ...(providerId ? { provider: providerId } : {}),
          ...(modelId ? { model: modelId } : {}),
          ...(brandDirection ? { brandDirection } : {}),
        },
      });
      setCandidates(result.candidates);
      setChosen(result.candidates[0]?.id ?? null);
      setName(fileNameFromPrompt(prompt));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!chosen) return;
    setSaving(true);
    setError(null);
    try {
      const item = await api("POST /api/sites/:siteId/images/save", { params: { siteId }, body: { candidateId: chosen, ...(name.trim() ? { filename: name.trim() } : {}) } });
      discard(candidates, chosen);
      setCandidates([]);
      setChosen(null);
      invalidate(keys.media(siteId));
      onSaved(item);
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  };

  if (providers.loading || (settings.loading && !settings.data)) {
    return (
      <div className="app-generate" aria-busy="true">
        <Skeleton height={76} />
        <Skeleton width={240} height={28} />
      </div>
    );
  }
  if (providers.status === "error" && !providers.data) return <ErrorState compact title={/* i18n: Error in the image generator when its list of image services can't be loaded. */ intl.formatMessage({ id: "dvlz71p8", defaultMessage: "Couldn’t load the image providers" })} error={providers.error} onRetry={() => void providers.refetch()} />;

  const unconfigured = isApiFailure(error) && error.shape.code === "unconfigured";
  const settingsLink = (chunks: ReactNode[]) => (
    <Link className="g-link" to="/settings#images">
      {chunks}
    </Link>
  );
  return (
    <div className="app-generate">
      {providerId === PLACEHOLDER ? (
        <p className="g-margin-note app-generate__note">
          <ProofMark kind="stet" />
          <span>
            {managed && aiDisabled
              ? intl.formatMessage(
                  /* i18n: Note in the image generator on a Galley Cloud site whose AI a workspace manager switched off. Galley Cloud is a
                     product name; <link> opens its dashboard. A workspace manager is a Cloud role. */
                  { id: "szn562jw", defaultMessage: "AI is switched off for this site, so only placeholders are available. A workspace manager can turn AI on in <link>Galley Cloud</link>." },
                  {
                    link: (chunks: ReactNode[]) =>
                      manageUrl ? (
                        <a className="g-link" href={manageUrl} target="_blank" rel="noopener noreferrer">
                          {chunks}
                        </a>
                      ) : (
                        chunks
                      ),
                  },
                )
              : managed
                ? mayChooseService
                  ? intl.formatMessage(
                      /* i18n: Note in the image generator on a Galley Cloud site while the built-in placeholders are chosen. The image
                         service is chosen in the Provider menu below; <link> opens App settings. */
                      { id: "fqnfb0bh", defaultMessage: "These will be placeholders: simple artwork labelled with your description. Choose an image service below or set a default in <link>Settings</link> to make real images using your Galley AI credits." },
                      { link: settingsLink },
                    )
                  : /* i18n: Note in the image generator on a Galley Cloud site while the built-in placeholders are chosen. The image service is chosen in the Provider menu below. */ intl.formatMessage({
                      id: "mpluocx9",
                      defaultMessage: "These will be placeholders: simple artwork labelled with your description. Choose an image service below to make real images using your Galley AI credits.",
                    })
                : mayChooseService
                  ? intl.formatMessage(
                      // i18n: Note in the image generator while the built-in placeholders are chosen. <link> opens App settings, where an image service is chosen.
                      { id: "sroepck0", defaultMessage: "These will be placeholders: simple artwork labelled with your description. Choosing an image service in <link>Settings</link> makes real images. You can still try everything here." },
                      { link: settingsLink },
                    )
                  : /* i18n: Note in the image generator while the built-in placeholders are chosen, for someone who may not change App settings. An owner is a role; this editor is this Galley app. */ intl.formatMessage({
                      id: "n1fcup19",
                      defaultMessage: "These will be placeholders: simple artwork labelled with your description. An owner of this editor can choose an image service for real images. You can still try everything here.",
                    })}
          </span>
        </p>
      ) : null}
      <Field
        // i18n: Label of the image generator's description box.
        label={intl.formatMessage({ id: "vzds216e", defaultMessage: "Describe the image" })}
        // i18n: Under “Describe the image” in the image generator.
        hint={intl.formatMessage({ id: "ishue89g", defaultMessage: "What’s in it, the mood, the setting. A sentence or two is plenty." })}
      >
        <Textarea
          value={prompt}
          rows={3}
          maxRows={8}
          // i18n: Placeholder of the image generator's description box: an example description of a picture.
          placeholder={intl.formatMessage({ id: "ur9v77wi", defaultMessage: "A sunlit kitchen extension with a long rooflight, timber worktop, plants…" })}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </Field>
      <BrandDirectionNote direction={brandDirection} />
      <div className="app-form-row">
        <Field
          // i18n: Label of the image generator's style box: the look of the picture. Short.
          label={intl.formatMessage({ id: "br8ob9qo", defaultMessage: "Style" })}
          // i18n: Hint beside the Style box in the image generator: it may be left empty. Short.
          hint={intl.formatMessage({ id: "cmo3zcdf", defaultMessage: "Optional" })}
        >
          <Input
            value={style}
            // i18n: Placeholder of the image generator's Style box: an example style.
            placeholder={intl.formatMessage({ id: "jicedii0", defaultMessage: "Flat editorial illustration" })}
            onChange={(event) => setStyle(event.target.value)}
          />
        </Field>
        <Field label={/* i18n: Label of the image generator's menu of image services. Short. */ intl.formatMessage({ id: "otess9rs", defaultMessage: "Provider" })}>
          <Select
            value={providerId}
            onChange={(next) => {
              setProviderId(next);
              setModelId(allProviders.find((item) => item.id === next)?.defaultModel ?? "");
            }}
            options={allProviders.map((item) => {
              const available = item.configured && !(aiDisabled && item.id !== PLACEHOLDER);
              const label =
                item.id === PLACEHOLDER
                  ? /* i18n: Option of the image generator's Provider menu: Galley's own labelled placeholder artwork. */ intl.formatMessage({ id: "kd17vm1d", defaultMessage: "Built-in placeholders" })
                  : available
                    ? item.label
                    : managed
                      ? aiDisabled
                        ? /* i18n: Option of the image generator's Provider menu, greyed out on a Galley Cloud site whose AI is switched off. {provider} is the service's name. */ intl.formatMessage({ id: "yfevrncu", defaultMessage: "{provider} — switched off" }, { provider: item.label })
                        : /* i18n: Option of the image generator's Provider menu, greyed out on a Galley Cloud site. {provider} is the service's name. */ intl.formatMessage({ id: "d4r5egj2", defaultMessage: "{provider} — unavailable" }, { provider: item.label })
                      : /* i18n: Option of the image generator's Provider menu, greyed out until its key is added in App settings. {provider} is the service's name. */ intl.formatMessage({ id: "aghthgjc", defaultMessage: "{provider} — connect in Settings" }, { provider: item.label });
              return { value: item.id, label, disabled: !available };
            })}
          />
        </Field>
        {provider && provider.models.length > 1 ? (
          <Field label={/* i18n: Label of the image generator's menu of models of the chosen service. Short. */ intl.formatMessage({ id: "g95bpvdb", defaultMessage: "Model" })} hint={imageModelFacts(provider, provider.models.find((model) => model.id === modelId)) || undefined}>
            <Select value={modelId} onChange={setModelId} options={provider.models.map((model) => ({ value: model.id, label: modelOptionLabel(model, managed ? creditMillicents : undefined) }))} />
          </Field>
        ) : null}
      </div>
      <div className="app-generate__row">
        <Field label={/* i18n: Label of the image generator's choice of aspect ratio (16:9, 1:1…). Short. */ intl.formatMessage({ id: "b329n8qu", defaultMessage: "Shape" })} group>
          <SegmentedControl label={/* i18n: Screen reader name of the image generator's choice of aspect ratio. */ intl.formatMessage({ id: "jzf3dbwy", defaultMessage: "Shape" })} options={ASPECTS.map((value) => ({ value, label: value }))} value={aspect} onChange={setAspect} />
        </Field>
        <Field label={/* i18n: Label of the image generator's choice of how many images to make (1 to 4). Short. */ intl.formatMessage({ id: "kcq59upq", defaultMessage: "How many" })} group>
          <SegmentedControl label={/* i18n: Screen reader name of the image generator's choice of how many images to make. */ intl.formatMessage({ id: "s5h8qcf0", defaultMessage: "How many" })} options={COUNTS.map((value) => ({ value, label: value }))} value={howMany} onChange={setHowMany} />
        </Field>
        <Button
          variant={candidates.length ? "secondary" : "primary"}
          icon="refresh"
          busy={busy}
          // i18n: The image generator's Make images button while the images are made. Short.
          busyLabel={intl.formatMessage({ id: "geb0pjwh", defaultMessage: "Making images" })}
          disabled={prompt.trim().length < 3 || !providerId}
          onClick={() => void generate()}
          className="app-generate__go"
        >
          {candidates.length
            ? /* i18n: Button of the image generator once there are images to choose from: makes another set. Short. */ intl.formatMessage({ id: "qpm4jtk9", defaultMessage: "Make new ones" })
            : /* i18n: Button of the image generator that makes images from the description. Short. */ intl.formatMessage({ id: "v7wafpf5", defaultMessage: "Make images" })}
        </Button>
      </div>

      {error ? (
        <ErrorState
          compact
          title={
            unconfigured
              ? /* i18n: Error title in the image generator when the image service isn't set up (no key, or a wrong one). */ intl.formatMessage({ id: "bggrfqvc", defaultMessage: "The image provider needs attention" })
              : /* i18n: Error title in the image generator when making images failed. */ intl.formatMessage({ id: "ucf6grbp", defaultMessage: "Couldn’t make that image" })
          }
          // i18n: Error in the image generator. {reason} is why, a sentence of its own in the server's words.
          message={intl.formatMessage({ id: "no2uf11m", defaultMessage: "{reason} Nothing was added to media." }, { reason: errorShape(error).message })}
          detail={errorShape(error).detail}
          actions={
            unconfigured ? (
              managed ? (
                manageUrl ? (
                  <a className={buttonClass("secondary", "sm")} href={manageUrl} target="_blank" rel="noopener noreferrer">
                    {/* i18n: Button under an image generator error that opens the Galley Cloud dashboard in a new tab. Galley Cloud is a product name. */ intl.formatMessage({ id: "zjtl6i6b", defaultMessage: "Open Galley Cloud" })}
                  </a>
                ) : undefined
              ) : (
                <SettingsLink route="PATCH /api/settings" className={buttonClass("secondary", "sm")} to="/settings#images">
                  {/* i18n: Button under an image generator error that opens App settings, where the image service's key goes. */ intl.formatMessage({ id: "lz715tgo", defaultMessage: "Open settings" })}
                </SettingsLink>
              )
            ) : undefined
          }
        />
      ) : null}

      {busy ? (
        <div className="app-candidates" aria-busy="true">
          {Array.from({ length: Number(howMany) }, (_, index) => (
            <Skeleton key={index} className="app-candidate__skeleton" />
          ))}
        </div>
      ) : null}

      {candidates.length > 0 && !busy ? (
        <>
          <div className="app-candidates" role="radiogroup" aria-label={/* i18n: Screen reader name of the images the generator made, one to be chosen. */ intl.formatMessage({ id: "e0apxck0", defaultMessage: "Choose one" })}>
            {candidates.map((candidate, index) => (
              <button
                key={candidate.id}
                type="button"
                role="radio"
                aria-checked={chosen === candidate.id}
                aria-label={
                  candidate.width
                    ? /* i18n: Screen reader name of one image the generator made. {number} is its place in the row; {width} and {height} are its size in pixels. */ intl.formatMessage({ id: "edixgx6g", defaultMessage: "Image {number}, {width} × {height}" }, { number: String(index + 1), width: String(candidate.width), height: String(candidate.height) })
                    : /* i18n: Screen reader name of one image the generator made. {number} is its place in the row. */ intl.formatMessage({ id: "i70girng", defaultMessage: "Image {number}" }, { number: String(index + 1) })
                }
                className={cx("app-candidate", chosen === candidate.id && "app-candidate--chosen")}
                onClick={() => setChosen(candidate.id)}
              >
                <img src={candidateUrl(candidate.id)} alt="" />
              </button>
            ))}
          </div>
          <div className="app-generate__save">
            <Field
              // i18n: Label of the file name box for the chosen generated image. Short.
              label={intl.formatMessage({ id: "f6jsgnaf", defaultMessage: "Name it" })}
              // i18n: Under “Name it” for a generated image.
              hint={intl.formatMessage({ id: "ecv9g8v8", defaultMessage: "Lowercase words with hyphens; the file type is added for you." })}
            >
              <Input value={name} mono onChange={(event) => setName(event.target.value)} /* i18n-ignore: a sample file name */ placeholder="kitchen-extension" />
            </Field>
            <Button
              variant="quiet"
              onClick={() => {
                discard(candidates);
                setCandidates([]);
                setChosen(null);
              }}
            >
              {/* i18n: Button that throws away every image the generator made. Short. */ intl.formatMessage({ id: "bxilvplu", defaultMessage: "Discard all" })}
            </Button>
            <Button
              variant="primary"
              busy={saving}
              // i18n: The Save to media button while it saves. Short.
              busyLabel={intl.formatMessage({ id: "hltdhkau", defaultMessage: "Saving" })}
              disabled={!chosen}
              onClick={() => void save()}
            >
              {/* i18n: Button that saves the chosen generated image into media. */ intl.formatMessage({ id: "yj1pnlp2", defaultMessage: "Save to media" })}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
