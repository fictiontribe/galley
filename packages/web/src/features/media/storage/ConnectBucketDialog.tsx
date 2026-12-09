/**
 * "Keep media in a bucket" — choose Cloudflare R2 or Amazon S3, do the
 * numbered steps on the provider's side (their own button names, the
 * policies filled in with this bucket's name), paste the values, and Galley
 * checks for real before anything is saved: it stores a tiny test picture,
 * reads it back, lists, loads it from the public address and removes it.
 * A failed step says what to change and puts the cursor in that field.
 *
 * Connected, the same dialog shows where files go, checks again, changes the
 * settings, or stops using the bucket (the files stay; pages keep working).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import type { MediaCheckResult, MediaStoreField, MediaStoreFieldId, MediaStoreInfo, MediaStorageStatus } from "@galley/core/media-storage/contract";
import { keyPolicy, publicPolicy } from "@galley/core/media-storage/info";
import { PRODUCT } from "@galley/core/brand";
import type { MediaImagesConfig, MediaStorageConfig } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { invalidate } from "@/lib/query";
import { keys } from "@/lib/sync";
import { notify } from "@/lib/stores/toasts";
import { useHostedInstall } from "@/lib/stores/meta";
import { Badge, Button, Checkbox, ConfirmDialog, Dialog, ErrorState, Field, Icon, Input, ProofMark, Skeleton, Spinner, buttonClass, cx } from "@/ui";
import { copyText } from "@/features/deploy/parts";
import "@/features/deploy/deploy.css";
import { useConnectors, useMediaStorage } from "./useMediaStorage";
import { MoveFiles } from "./MoveFiles";

type Values = Record<MediaStoreFieldId, string>;
const EMPTY: Values = { account: "", bucket: "", region: "", endpoint: "", prefix: "", publicUrl: "", accessKeyId: "", secretAccessKey: "", accountHash: "", variant: "", deliveryUrl: "", token: "" };
const IMAGES = "cloudflare-images";

function imagesValuesOf(config: MediaImagesConfig): Values {
  return { ...EMPTY, account: config.account, accountHash: config.accountHash, variant: config.variant ?? "", deliveryUrl: config.deliveryUrl ?? "" };
}

function imagesConfigOf(values: Values): MediaImagesConfig {
  return {
    connector: IMAGES,
    account: values.account.trim(),
    accountHash: values.accountHash.trim(),
    ...(values.variant.trim() ? { variant: values.variant.trim() } : {}),
    ...(values.deliveryUrl.trim() ? { deliveryUrl: values.deliveryUrl.trim() } : {}),
  };
}

function valuesOf(config: MediaStorageConfig | null): Values {
  if (!config) return { ...EMPTY };
  return {
    ...EMPTY,
    account: config.account ?? "",
    bucket: config.bucket,
    region: config.region ?? "",
    endpoint: config.endpoint ?? "",
    prefix: (config.prefix ?? "").replace(/\/$/, ""),
    publicUrl: config.publicUrl,
    accessKeyId: "",
    secretAccessKey: "",
  };
}

function configOf(connector: string, values: Values): MediaStorageConfig {
  const config: MediaStorageConfig = { connector, bucket: values.bucket.trim(), publicUrl: values.publicUrl.trim() };
  if (values.account.trim()) config.account = values.account.trim();
  if (values.region.trim()) config.region = values.region.trim();
  if (values.endpoint.trim()) config.endpoint = values.endpoint.trim();
  if (values.prefix.trim()) config.prefix = values.prefix.trim();
  return config;
}

/** The provider's side: numbered steps, each with its link and, for S3, the policy to paste. */
function ProviderSteps({ info, values }: { info: MediaStoreInfo; values: Values }) {
  const intl = useIntl();
  const target = { bucket: values.bucket.trim() || "YOUR-BUCKET", prefix: values.prefix.trim() };
  return (
    <ol className="media-storage__steps">
      {info.steps.map((step) => {
        const policy = step.copy === "key-policy" ? keyPolicy(target) : step.copy === "public-policy" ? publicPolicy(target) : null;
        return (
          <li key={step.title} className="media-storage__step">
            <h3 className="media-storage__step-title">{step.title}</h3>
            {step.text.map((line) => (
              <p key={line}>{line}</p>
            ))}
            {step.url ? (
              <a className={buttonClass("secondary", "sm")} href={step.url} target="_blank" rel="noopener noreferrer">
                <Icon name="external" />
                {step.linkLabel ?? /* i18n: Button under a step of connecting a bucket, opening the provider's page for that step in a new tab. */ intl.formatMessage({ id: "xv7sfy6j", defaultMessage: "Open the page" })}
              </a>
            ) : null}
            {policy ? (
              <div className="media-storage__copy">
                <pre
                  aria-label={
                    step.copy === "key-policy"
                      ? /* i18n: Screen reader name of the access policy text to paste for the bucket's key (Amazon S3). */ intl.formatMessage({ id: "v72jdxrf", defaultMessage: "The key's policy" })
                      : /* i18n: Screen reader name of the bucket policy text to paste (Amazon S3). */ intl.formatMessage({ id: "xncyr2c7", defaultMessage: "The bucket policy" })
                  }
                >
                  {policy}
                </pre>
                <Button variant="secondary" size="sm" icon="copy" onClick={() => copyText(policy, "Policy")}>
                  {/* i18n: Button that copies the policy text above it. Short. */ intl.formatMessage({ id: "oalsef3x", defaultMessage: "Copy" })}
                </Button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** The check, step by step: done, failed (with what to change), or not tried. */
export function CheckSteps({ result, running }: { result: MediaCheckResult | null; running: boolean }) {
  const intl = useIntl();
  if (running) {
    return (
      <p className="media-storage__checking" role="status">
        <Spinner label={/* i18n: Screen reader label of the spinner while a storage connection is checked. */ intl.formatMessage({ id: "o9q0ymi5", defaultMessage: "Checking" })} />{" "}
        {/* i18n: In the media storage dialog while Galley checks a bucket or Cloudflare Images connection. */ intl.formatMessage({ id: "ikzkwojl", defaultMessage: "Checking for real: storing a tiny test picture, reading it back, loading it from the public address…" })}
      </p>
    );
  }
  if (!result) return null;
  return (
    <div className="media-check" role={result.ok ? "status" : "alert"}>
      <ol className="media-check__steps">
        {result.steps.map((step) => (
          <li key={step.id} className={cx("media-check__step", `media-check__step--${step.state}`)}>
            {step.state === "ok" ? <Icon name="check" /> : step.state === "failed" ? <ProofMark kind="bang" /> : <span className="media-check__dot" aria-hidden="true" />}
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
      {result.ok || result.steps.some((step) => step.state === "failed" && step.field) ? null : <p className="media-check__message">{result.message}</p>}
      {result.detail ? (
        <details className="app-details">
          <summary>{/* i18n: Opens the technical error text under a failed storage check. */ intl.formatMessage({ id: "zeb8lqg5", defaultMessage: "Technical details" })}</summary>
          <pre className="app-error__detail">{result.detail}</pre>
        </details>
      ) : null}
    </div>
  );
}

/** The sentence the server's help for a secret key ends with (core media-storage info.ts, images-info.ts). */
// i18n-server-text: the server's English sentence, matched exactly so this editor can say where the key is kept in its own words.
const KEPT_IN_KEY_STORE = "Kept in this site's key store, never in the site's files, and never shown again.";

function KeyField({ field, value, onChange, error, stored, inputRef }: { field: MediaStoreField; value: string; onChange: (value: string) => void; error?: string; stored: { configured: boolean; hint?: string; source: string | null } | null; inputRef: (node: HTMLInputElement | null) => void }) {
  const intl = useIntl();
  const hosted = useHostedInstall();
  const [replacing, setReplacing] = useState(false);
  if (stored?.configured && !replacing && !error) {
    return (
      <div className="deploy-key__stored" role="status">
        <Icon name="check" />
        <span>
          {stored.source === "env"
            ? /* i18n: In the media storage form for a key set in the environment the app was started with. {label} is the key's name, such as Secret access key; {hint} is its last characters. */ intl.formatMessage(
                { id: "ga2qbmku", defaultMessage: "{label}: from the environment this app was started with, ending in {hint}." },
                { label: field.label, hint: stored.hint ?? "····" },
              )
            : /* i18n: In the media storage form for a key already saved. {label} is the key's name, such as Secret access key; {hint} is its last characters. */ intl.formatMessage(
                { id: "quhqo3r7", defaultMessage: "{label} saved, ending in {hint}." },
                { label: field.label, hint: stored.hint ?? "····" },
              )}
        </span>
        {stored.source === "env" ? null : (
          <button type="button" className="app-link-button" onClick={() => setReplacing(true)}>
            {/* i18n: Link beside a saved key in the media storage form that shows the box to paste another. */ intl.formatMessage({ id: "jvquye84", defaultMessage: "Paste a different one" })}
          </button>
        )}
      </div>
    );
  }
  return (
    <Field
      label={field.label}
      hint={
        field.secret
          ? // i18n-server-text: finds the server's English sentence on where a key is kept (core media-storage info) and says it with this editor's place.
            field.help.replace(
              KEPT_IN_KEY_STORE,
              intl.formatMessage(
                /* i18n: In the media storage form, under a key's box: where the pasted key is kept. {place} is hosted when this editor runs
                   on a server, other on a person's own computer. */
                { id: "cq0wg6e0", defaultMessage: "{place, select, hosted {Kept on the server, in this editor’s own data, never in the site's files, and never shown again.} other {Kept on this computer only, never in the site's files, and never shown again.}}" },
                { place: hosted ? "hosted" : "other" },
              ),
            )
          : field.help
      }
      error={error}
    >
      <Input ref={inputRef} type={field.secret ? "password" : "text"} mono autoComplete="off" spellCheck={false} value={value} placeholder={field.placeholder} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

function Summary({ siteId, status, onEdit, onStop, onChecked }: { siteId: string; status: MediaStorageStatus; onEdit: (connector: string) => void; onStop: (what: "bucket" | "images") => void; onChecked: (result: MediaCheckResult) => void }) {
  const config = status.bucket.config;
  const images = status.images.config;
  const intl = useIntl();
  return (
    <div className="media-storage__summary">
      <p className="deploy-setup__lede">
        {images
          ? intl.formatMessage(
              // i18n: In the media storage dialog when Cloudflare Images (a product name) is connected. {bucket} is yes when a storage bucket is connected too.
              { id: "tqkdpzrv", defaultMessage: "Pictures go to Cloudflare Images; other files go to {bucket, select, yes {the bucket} other {the site’s repository}}." },
              { bucket: config ? "yes" : "other" },
            )
          : config
            ? /* i18n: In the media storage dialog when a storage bucket is connected. */ intl.formatMessage({ id: "jwknml5f", defaultMessage: "New files go to the bucket." })
            : /* i18n: In the media storage dialog when nothing is connected. */ intl.formatMessage({ id: "eibgtrhq", defaultMessage: "New files are kept in the site’s repository." })}
      </p>
      {config ? (
        <section className="media-storage__connection" aria-label={/* i18n: Screen reader name of the bucket's part of the media storage dialog. */ intl.formatMessage({ id: "vjkctr6a", defaultMessage: "The bucket" })}>
          <h3 className="media-storage__step-title">{status.bucket.store?.name ?? config.connector}</h3>
          <dl className="app-media-details__facts">
            <dt>{/* i18n: Label in the media storage dialog: the bucket's name. Short. */ intl.formatMessage({ id: "kqsu1y74", defaultMessage: "Bucket" })}</dt>
            <dd className="g-mono">{config.bucket}</dd>
            {config.prefix ? (
              <>
                <dt>{/* i18n: Label in the media storage dialog: the folder inside the bucket the site's files go in. Short. */ intl.formatMessage({ id: "n20s874a", defaultMessage: "Folder" })}</dt>
                <dd className="g-mono">{config.prefix}</dd>
              </>
            ) : null}
            <dt>{/* i18n: Label in the media storage dialog: the address the bucket's files load from. Short. */ intl.formatMessage({ id: "sm2jidok", defaultMessage: "Public address" })}</dt>
            <dd className="g-mono">{config.publicUrl}</dd>
            <dt>{/* i18n: Label in the media storage dialog: the bucket's access key. Short. */ intl.formatMessage({ id: "fkoj6y5o", defaultMessage: "Key" })}</dt>
            <dd>
              {status.bucket.keys.accessKeyId.configured
                ? /* i18n: Beside Key in the media storage dialog. {hint} is the key's last characters. */ intl.formatMessage({ id: "qp1muykj", defaultMessage: "Saved, ending in {hint}" }, { hint: status.bucket.keys.accessKeyId.hint ?? "····" })
                : /* i18n: Beside Key or Token in the media storage dialog when the saved key is gone. */ intl.formatMessage({ id: "h6t9jvmg", defaultMessage: "Missing — paste it again" })}
            </dd>
          </dl>
          {status.bucket.trialAddress ? (
            <p className="media-storage__note">
              <ProofMark kind="bang" />{" "}
              {/* i18n: In the media storage dialog while the bucket uses its r2.dev address (a Cloudflare trial address; keep r2.dev as it is). */ intl.formatMessage({ id: "tqnvl0wv", defaultMessage: "This is an r2.dev address: rate-limited and meant for trying out. Connect a custom domain to the bucket on Cloudflare before the site goes live, then change the address below." })}
            </p>
          ) : null}
          <div className="app-media-details__actions">
            <CheckAgain siteId={siteId} what="bucket" onChecked={onChecked} />
            <Button size="sm" variant="secondary" onClick={() => onEdit(config.connector)}>
              {/* i18n: Button in the media storage dialog that opens the connection's settings form. */ intl.formatMessage({ id: "yvd5qdv2", defaultMessage: "Change settings" })}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => onStop("bucket")}>
              {/* i18n: Button in the media storage dialog; asks before new files stop going to the bucket. */ intl.formatMessage({ id: "ky6iwo08", defaultMessage: "Stop using the bucket" })}
            </Button>
          </div>
        </section>
      ) : null}
      {images ? (
        <section className="media-storage__connection" /* i18n-ignore: a product name */ aria-label="Cloudflare Images">
          <h3 className="media-storage__step-title">
            {/* i18n-ignore: a product name */}
            Cloudflare Images
          </h3>
          {status.images.needsReconnect ? (
            <p className="media-storage__note">
              <ProofMark kind="bang" />{" "}
              {/* i18n: In the media storage dialog for a Cloudflare Images connection made by an older version of the app. {product} is the app's name, Galley. Change settings and Check and connect are the dialog's buttons. */ intl.formatMessage({ id: "n2v3udsv", defaultMessage: "Connected before {product} marked pictures as this site’s, so only the pictures it already knows are shown. Connect it again (Change settings, then Check and connect) to mark new ones and list them." }, { product: PRODUCT.name })}
            </p>
          ) : null}
          <dl className="app-media-details__facts">
            <dt>{/* i18n: Label in the media storage dialog: the Cloudflare Images account hash. Short. */ intl.formatMessage({ id: "loiikv24", defaultMessage: "Account hash" })}</dt>
            <dd className="g-mono">{images.accountHash}</dd>
            <dt>{/* i18n: Label in the media storage dialog: the Cloudflare Images variant pictures are sent in. Short. */ intl.formatMessage({ id: "u9k3ur6n", defaultMessage: "Variant" })}</dt>
            <dd className="g-mono">{images.variant ?? /* i18n-ignore: the variant's name in Cloudflare Images */ "public"}</dd>
            <dt>{/* i18n: Label in the media storage dialog: the address Cloudflare Images sends pictures from. Short. */ intl.formatMessage({ id: "v1vbe4eu", defaultMessage: "Delivered from" })}</dt>
            <dd className="g-mono">{images.deliveryUrl ?? /* i18n-ignore: an address */ "https://imagedelivery.net"}</dd>
            <dt>{/* i18n: Label in the media storage dialog: the Cloudflare Images API token. Short. */ intl.formatMessage({ id: "lnumqijr", defaultMessage: "Token" })}</dt>
            <dd>
              {status.images.token.use === "deploy"
                ? /* i18n: Beside Token in the media storage dialog when Cloudflare Images uses the key the site is put online with. */ intl.formatMessage({ id: "jpf1th4h", defaultMessage: "The site’s Cloudflare key for putting it online" })
                : status.images.token.configured
                  ? /* i18n: Beside Token in the media storage dialog. {hint} is the token's last characters. */ intl.formatMessage({ id: "ctsuksmz", defaultMessage: "Saved, ending in {hint}" }, { hint: status.images.token.hint ?? "····" })
                  : /* i18n: Beside Key or Token in the media storage dialog when the saved key is gone. */ intl.formatMessage({ id: "d7yxu5m2", defaultMessage: "Missing — paste it again" })}
            </dd>
          </dl>
          <div className="app-media-details__actions">
            <CheckAgain siteId={siteId} what="images" onChecked={onChecked} />
            <Button size="sm" variant="secondary" onClick={() => onEdit("cloudflare-images")}>
              {/* i18n: Button in the media storage dialog that opens the connection's settings form. */ intl.formatMessage({ id: "md48l5vn", defaultMessage: "Change settings" })}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => onStop("images")}>
              {/* i18n: Button in the media storage dialog; asks before new pictures stop going to Cloudflare Images. Images is Cloudflare Images. */ intl.formatMessage({ id: "xbp41alj", defaultMessage: "Stop using Images" })}
            </Button>
          </div>
        </section>
      ) : null}
      <div className="app-media-details__actions">
        {!config ? (
          <Button size="sm" variant="secondary" onClick={() => onEdit("r2")}>
            {/* i18n: Button in the media storage dialog that opens the form to connect a storage bucket. */ intl.formatMessage({ id: "ipxtrnwg", defaultMessage: "Keep files in a bucket…" })}
          </Button>
        ) : null}
        {!images ? (
          <Button size="sm" variant="secondary" onClick={() => onEdit("cloudflare-images")}>
            {/* i18n: Button in the media storage dialog that opens the form to connect Cloudflare Images (a product name). */ intl.formatMessage({ id: "mg3ub8vy", defaultMessage: "Keep pictures in Cloudflare Images…" })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** "Make the bucket for me": with the site's Cloudflare key, an R2 bucket and its r2.dev address; the key for its files is still made by hand. */
function MakeBucket({ siteId, onMade }: { siteId: string; onMade: (config: MediaStorageConfig) => void }) {
  const intl = useIntl();
  const [account, setAccount] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="media-storage__make app-card app-card--pad">
      <h3 className="media-storage__step-title">{/* i18n: Heading of the box in the bucket form where Galley makes a Cloudflare R2 bucket itself. */ intl.formatMessage({ id: "mebsakk8", defaultMessage: "Make the bucket for me" })}</h3>
      <p className="g-hint">
        {/* i18n: Under “Make the bucket for me”. {product} is the app's name, Galley. Account › Workers R2 Storage › Edit is a Cloudflare permission: keep its names as Cloudflare shows them; r2.dev is an address. */ intl.formatMessage({ id: "imx2sems", defaultMessage: "With the site’s Cloudflare key for putting it online, {product} makes the bucket and turns on its r2.dev address for trying out. The key needs Account › Workers R2 Storage › Edit. You still make the key for its files (step 3)." }, { product: PRODUCT.name })}
      </p>
      {made ? (
        <p className="deploy-key__stored" role="status">
          <Icon name="check" /> <span>{made}</span>
        </p>
      ) : (
        <div className="media-storage__make-row">
          <Field
            // i18n: Label of the box for the Cloudflare account a new bucket goes in.
            label={intl.formatMessage({ id: "bk1lhqsr", defaultMessage: "Account for the new bucket" })}
            // i18n: Hint beside “Account for the new bucket”: the Cloudflare account ID goes there. Short.
            hint={intl.formatMessage({ id: "mdgbsuap", defaultMessage: "Its account ID" })}
            error={error ?? undefined}
          >
            <Input mono size="sm" value={account} /* i18n-ignore: a sample account ID */ placeholder="4f0c…" onChange={(event) => setAccount(event.target.value)} />
          </Field>
          <Field label={/* i18n: Label of the box for the name of a new bucket. */ intl.formatMessage({ id: "mfdcxg47", defaultMessage: "Name for the new bucket" })}>
            <Input mono size="sm" value={name} /* i18n-ignore: a sample bucket name */ placeholder="lowfield-media" onChange={(event) => setName(event.target.value)} />
          </Field>
          <Button
            size="sm"
            variant="secondary"
            busy={busy}
            disabled={!account.trim() || !name.trim()}
            onClick={() => {
            setBusy(true);
            setError(null);
            void api("POST /api/sites/:siteId/media/storage/make-bucket", { params: { siteId }, body: { account, name } })
              .then(
                (answer) => {
                  setMade(
                    intl.formatMessage(
                      // i18n: After Galley made a bucket. {bucket} is its name; {url} is its address. Step 3 is the numbered step below.
                      { id: "ac5mnljc", defaultMessage: "Made “{bucket}” at {url}. Its fields below are filled in; make its key (step 3) and paste it." },
                      { bucket: answer.created.bucket, url: answer.created.publicUrl },
                    ),
                  );
                  onMade(answer.config);
                },
                (failure: unknown) => setError(errorShape(failure).message)
              )
              .finally(() => setBusy(false));
            }}
          >
            {/* i18n: Button that makes the new bucket. Short. */ intl.formatMessage({ id: "nondo7x7", defaultMessage: "Make it" })}
          </Button>
        </div>
      )}
    </div>
  );
}

function CheckAgain({ siteId, what, onChecked }: { siteId: string; what: "bucket" | "images"; onChecked: (result: MediaCheckResult) => void }) {
  const intl = useIntl();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      icon="check"
      busy={busy}
      onClick={() => {
        setBusy(true);
        void (what === "images" ? api("POST /api/sites/:siteId/media/images/check", { params: { siteId }, body: {} }) : api("POST /api/sites/:siteId/media/storage/check", { params: { siteId }, body: {} }))
          .then(onChecked, (error: unknown) =>
            notify({ tone: "danger", title: /* i18n: Toast title when Check again couldn't check a storage connection. */ intl.formatMessage({ id: "uyng8hog", defaultMessage: "Couldn’t check it" }), body: errorShape(error).message }),
          )
          .finally(() => setBusy(false));
      }}
    >
      {/* i18n: Button in the media storage dialog that checks the connection again. */ intl.formatMessage({ id: "j39vja7v", defaultMessage: "Check again" })}
    </Button>
  );
}

export function ConnectBucketDialog({ siteId, open, onClose }: { siteId: string; open: boolean; onClose: () => void }) {
  const intl = useIntl();
  const status = useMediaStorage(siteId);
  const connectors = useConnectors();
  const bucketConfig = status.data?.bucket.config ?? null;
  const imagesConfig = status.data?.images.config ?? null;
  const connected = bucketConfig ?? imagesConfig;
  const [editing, setEditing] = useState(false);
  const [useDeployKey, setUseDeployKey] = useState(false);
  const [connector, setConnector] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({ ...EMPTY });
  const [result, setResult] = useState<MediaCheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState<"bucket" | "images" | null>(null);
  const [forgetKeys, setForgetKeys] = useState(false);
  const inputs = useRef(new Map<MediaStoreFieldId, HTMLInputElement>());

  // Opening starts from what is saved.
  useEffect(() => {
    if (!open) return;
    setEditing(false);
    setResult(null);
    setConnector(bucketConfig?.connector ?? (imagesConfig ? IMAGES : null));
    setValues(bucketConfig ? valuesOf(bucketConfig) : imagesConfig ? imagesValuesOf(imagesConfig) : { ...EMPTY });
    setUseDeployKey(status.data?.images.token.use === "deploy");
  }, [open, bucketConfig, imagesConfig]);

  /** Opens the form for one connection, from what is saved for it. */
  const edit = (id: string) => {
    setConnector(id);
    setValues(id === IMAGES ? (imagesConfig ? imagesValuesOf(imagesConfig) : { ...EMPTY }) : bucketConfig && bucketConfig.connector === id ? valuesOf(bucketConfig) : { ...EMPTY });
    setResult(null);
    setEditing(true);
  };

  const info = useMemo(() => connectors.data?.connectors.find((candidate) => candidate.id === connector) ?? null, [connectors.data, connector]);
  const failed = result && !result.ok ? result.steps.find((step) => step.state === "failed") : undefined;
  const showForm = !connected || editing;

  useEffect(() => {
    if (failed?.field) inputs.current.get(failed.field)?.focus();
  }, [failed]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!connector) return;
    setBusy(true);
    setResult(null);
    try {
      const answer =
        connector === IMAGES
          ? await api("PUT /api/sites/:siteId/media/images", {
              params: { siteId },
              body: { config: imagesConfigOf(values), ...(values.token.trim() && !useDeployKey ? { token: values.token } : {}), ...(useDeployKey ? { useDeployKey: true } : {}) },
            })
          : await api("PUT /api/sites/:siteId/media/storage", {
              params: { siteId },
              body: { config: configOf(connector, values), ...(values.accessKeyId.trim() ? { accessKeyId: values.accessKeyId } : {}), ...(values.secretAccessKey.trim() ? { secretAccessKey: values.secretAccessKey } : {}) },
            });
      setResult(answer.check);
      if (answer.status) {
        invalidate(keys.media(siteId));
        setValues((current) => ({ ...current, accessKeyId: "", secretAccessKey: "", token: "" }));
        setEditing(false);
        notify(
          connector === IMAGES
            ? {
                tone: "success",
                // i18n: Toast title after Cloudflare Images (a product name) was connected.
                title: intl.formatMessage({ id: "bq1gj96c", defaultMessage: "Cloudflare Images connected" }),
                // i18n: Toast body under “Cloudflare Images connected”.
                body: intl.formatMessage({ id: "di4cv7hh", defaultMessage: "New pictures go to Cloudflare Images; other files go where they went before. Pictures already in the repository stay where they are." }),
              }
            : {
                tone: "success",
                // i18n: Toast title after a storage bucket was connected.
                title: intl.formatMessage({ id: "qz78mofp", defaultMessage: "Bucket connected" }),
                body: intl.formatMessage(
                  // i18n: Toast body under “Bucket connected”. {named} is yes when {store} holds the bucket's service, such as Cloudflare R2.
                  { id: "udd8p0ze", defaultMessage: "New files go to {named, select, yes {{store}} other {the bucket}}. Files already in the repository stay where they are." },
                  { named: info?.name ? "yes" : "other", store: info?.name ?? "" },
                ),
              },
        );
      }
    } catch (error) {
      notify({ tone: "danger", title: /* i18n: Toast title when saving a storage connection failed. */ intl.formatMessage({ id: "gt8730zi", defaultMessage: "Couldn’t connect the bucket" }), body: errorShape(error).message, detail: errorShape(error).detail });
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (stopping === "images") await api("DELETE /api/sites/:siteId/media/images", { params: { siteId }, query: { forgetKeys } });
    else await api("DELETE /api/sites/:siteId/media/storage", { params: { siteId }, query: { forgetKeys } });
    invalidate(keys.media(siteId));
    const what = stopping;
    setStopping(null);
    notify(
      what === "images"
        ? {
            tone: "neutral",
            // i18n: Toast title after Stop using Images.
            title: intl.formatMessage({ id: "ex3h7k6m", defaultMessage: "New pictures go where other files go again" }),
            // i18n: Toast body after Stop using Images. Cloudflare Images is a product name.
            body: intl.formatMessage({ id: "cyzwkk7h", defaultMessage: "The pictures already in Cloudflare Images stay there, and pages that use them keep working." }),
          }
        : {
            tone: "neutral",
            // i18n: Toast title after Stop using the bucket.
            title: intl.formatMessage({ id: "wgqntnmm", defaultMessage: "New files don’t go to the bucket any more" }),
            // i18n: Toast body after Stop using the bucket.
            body: intl.formatMessage({ id: "r45ly5qi", defaultMessage: "The files already in the bucket stay there, and pages that use them keep working." }),
          },
    );
  };

  const stored = status.data?.bucket.keys ?? null;
  const sameStore = connector === IMAGES ? Boolean(imagesConfig) : Boolean(bucketConfig && bucketConfig.connector === connector);
  const storedFor = (id: MediaStoreFieldId) =>
    !sameStore ? null : id === "token" ? (status.data?.images.token.use === "own" ? status.data.images.token : null) : id === "accessKeyId" || id === "secretAccessKey" ? (stored?.[id] ?? null) : null;

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={
          connected && !editing
            ? /* i18n: Title of the media storage dialog once something is connected. */ intl.formatMessage({ id: "qkq1et5n", defaultMessage: "Where new media goes" })
            : connector === IMAGES
              ? /* i18n: Title of the media storage dialog's form for Cloudflare Images (a product name). */ intl.formatMessage({ id: "htk8r8bx", defaultMessage: "Keep pictures in Cloudflare Images" })
              : /* i18n: Title of the media storage dialog's form for a storage bucket. */ intl.formatMessage({ id: "acbn3hx3", defaultMessage: "Keep media in a bucket" })
        }
        size="lg"
        footer={
          showForm ? (
            <>
              {connected ? (
                <Button variant="quiet" onClick={() => setEditing(false)}>
                  {/* i18n: Button of the media storage form that goes back to the summary without saving. Short. */ intl.formatMessage({ id: "gjiucp2m", defaultMessage: "Back" })}
                </Button>
              ) : null}
              <Button variant="primary" type="submit" form="media-storage-form" disabled={!info} busy={busy}>
                {/* i18n: Button of the media storage form: checks the connection for real, then saves it. */ intl.formatMessage({ id: "v0inxtzw", defaultMessage: "Check and connect" })}
              </Button>
            </>
          ) : (
            <Button variant="primary" onClick={onClose}>
              {/* i18n: Button that closes the media storage dialog. Short. */ intl.formatMessage({ id: "fzov0pnx", defaultMessage: "Done" })}
            </Button>
          )
        }
      >
        {status.status === "error" ? <ErrorState title={/* i18n: Error in the media storage dialog when its settings can't be loaded. */ intl.formatMessage({ id: "f9vmp9il", defaultMessage: "Couldn’t load the storage settings" })} error={status.error} /> : null}
        {!status.data || !connectors.data ? (
          <Skeleton lines={4} />
        ) : !showForm ? (
          <>
            <Summary siteId={siteId} status={status.data} onEdit={edit} onStop={setStopping} onChecked={setResult} />
            <CheckSteps result={result} running={false} />
            <MoveFiles siteId={siteId} bucket={Boolean(bucketConfig)} images={Boolean(imagesConfig)} onStarted={onClose} />
          </>
        ) : (
          <form id="media-storage-form" className="media-storage" onSubmit={(event) => void submit(event)}>
            <p className="deploy-setup__lede">
              {connector === IMAGES
                ? /* i18n: At the top of the form to connect Cloudflare Images (a product name). WebP and AVIF are picture formats. */ intl.formatMessage({ id: "sdd524hm", defaultMessage: "Pictures uploaded from now on go to Cloudflare Images, which sends each visitor a resized WebP or AVIF; PDFs, videos and anything over its limits go to the bucket, or the repository. Pages use each picture’s full address. Pictures already in the repository stay there." })
                : /* i18n: At the top of the form to connect a storage bucket. */ intl.formatMessage({ id: "uf29y1ba", defaultMessage: "Pictures, PDFs and videos uploaded from now on go to the bucket instead of the site’s repository, and pages use their full public address. Files already in the repository stay there." })}
            </p>
            <fieldset className="deploy-choices">
              <legend className="g-sr">{/* i18n: Screen reader name of the choice of storage service (Cloudflare R2, Amazon S3, Cloudflare Images). */ intl.formatMessage({ id: "eg6v4m8l", defaultMessage: "Which kind of bucket" })}</legend>
              {connectors.data.connectors.map((candidate) => (
                <label key={candidate.id} className={cx("deploy-choice", connector === candidate.id && "deploy-choice--on")}>
                  <input type="radio" name="media-connector" value={candidate.id} checked={connector === candidate.id} onChange={() => setConnector(candidate.id)} />
                  <span className="deploy-choice__body">
                    <span className="deploy-choice__title">
                      {candidate.name}
                      {candidate.recommended ? <Badge tone="accent" mark={null}>{/* i18n: Badge on the suggested storage service in the media storage form. Short. */ intl.formatMessage({ id: "po9b3bxh", defaultMessage: "Recommended" })}</Badge> : null}
                    </span>
                    <span className="deploy-choice__text">{candidate.blurb}</span>
                    {candidate.pricingUrl ? (
                      <a className="g-link deploy-choice__link" href={candidate.pricingUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>
                        {candidate.name.endsWith("s")
                          ? /* i18n: Link to a storage service's price list, for a name ending in s (English writes the possessive without a second s). {name} is the service's name. */ intl.formatMessage({ id: "pfss6u6b", defaultMessage: "{name}’ prices" }, { name: candidate.name })
                          : /* i18n: Link to a storage service's price list. {name} is the service's name, such as Cloudflare R2. */ intl.formatMessage({ id: "grzwj6ah", defaultMessage: "{name}’s prices" }, { name: candidate.name })}
                      </a>
                    ) : null}
                  </span>
                </label>
              ))}
            </fieldset>
            {info ? (
              <>
                {info.why ? <p className="media-storage__why">{info.why}</p> : null}
                {connector === "r2" && status.data.cloudflare.keyStored && !(bucketConfig && bucketConfig.connector === "r2") ? (
                  <MakeBucket
                    siteId={siteId}
                    onMade={(config) => {
                      setValues((current) => ({ ...current, account: config.account ?? "", bucket: config.bucket, publicUrl: config.publicUrl }));
                      setResult(null);
                    }}
                  />
                ) : null}
                <ProviderSteps info={info} values={values} />
                <p className="deploy-key__grants">
                  <Icon name="key" />
                  <span>{info.keyGrants}</span>
                </p>
                {connector === IMAGES && status.data.cloudflare.keyStored ? (
                  <Checkbox
                    // i18n: Checkbox in the Cloudflare Images form: use the Cloudflare key the site is put online with instead of a token of its own.
                    label={intl.formatMessage({ id: "t8fa02hi", defaultMessage: "Use the site’s Cloudflare key (the one for putting it online)" })}
                    // i18n: Under the checkbox to use the site's Cloudflare key. Account › Cloudflare Images › Edit is a Cloudflare permission: keep its names as Cloudflare shows them.
                    description={intl.formatMessage({ id: "v9vihewa", defaultMessage: "It needs Account › Cloudflare Images › Edit too; the check says if it hasn’t." })}
                    checked={useDeployKey}
                    onChange={setUseDeployKey}
                  />
                ) : null}
                <div className="media-storage__fields">
                  {info.fields.filter((field) => !(field.id === "token" && useDeployKey && connector === IMAGES)).map((field) =>
                    field.id === "accessKeyId" || field.id === "secretAccessKey" || field.id === "token" ? (
                      <KeyField
                        key={field.id}
                        field={field}
                        value={values[field.id]}
                        onChange={(value) => setValues((current) => ({ ...current, [field.id]: value }))}
                        error={failed?.field === field.id ? failed.message : undefined}
                        stored={storedFor(field.id)}
                        inputRef={(node) => {
                          if (node) inputs.current.set(field.id, node);
                          else inputs.current.delete(field.id);
                        }}
                      />
                    ) : (
                      <Field key={field.id} label={field.required ? field.label : /* i18n: Label of an optional field in the media storage form. {label} is the field's name, such as Folder. */ intl.formatMessage({ id: "pqcrqhnc", defaultMessage: "{label} (optional)" }, { label: field.label })} hint={field.id === "publicUrl" ? `${field.help} ${info.publicNote}` : field.help} error={failed?.field === field.id ? failed.message : undefined}>
                        <Input
                          ref={(node: HTMLInputElement | null) => {
                            if (node) inputs.current.set(field.id, node);
                            else inputs.current.delete(field.id);
                          }}
                          mono
                          spellCheck={false}
                          autoComplete="off"
                          value={values[field.id]}
                          placeholder={field.placeholder}
                          onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))}
                        />
                      </Field>
                    )
                  )}
                </div>
                <CheckSteps result={result} running={busy} />
              </>
            ) : null}
          </form>
        )}
      </Dialog>
      <ConfirmDialog
        open={stopping !== null}
        onClose={() => setStopping(null)}
        title={
          stopping === "images"
            ? /* i18n: Title of the dialog after Stop using Images. Cloudflare Images is a product name. */ intl.formatMessage({ id: "gj6zwkyj", defaultMessage: "Stop putting new pictures in Cloudflare Images?" })
            : /* i18n: Title of the dialog after Stop using the bucket. */ intl.formatMessage({ id: "pla6dmds", defaultMessage: "Stop putting new files in the bucket?" })
        }
        body={
          <>
            <p>
              {stopping === "images"
                ? /* i18n: In the dialog after Stop using Images. Cloudflare Images is a product name. */ intl.formatMessage({ id: "sb3toer1", defaultMessage: "New pictures go where other files go. Everything already in Cloudflare Images stays there, and pages that use it keep working." })
                : /* i18n: In the dialog after Stop using the bucket. Cloudflare Images is a product name. */ intl.formatMessage({ id: "oax9mji1", defaultMessage: "New files go elsewhere (Cloudflare Images for pictures, if it is connected; else the repository). Everything already in the bucket stays there, and pages that use it keep working." })}
            </p>
            <Checkbox
              label={
                stopping === "images"
                  ? /* i18n: Checkbox in the dialog after Stop using Images: also forget the saved Cloudflare Images token. */ intl.formatMessage({ id: "cds33lic", defaultMessage: "Also remove the Images token from this app" })
                  : /* i18n: Checkbox in the dialog after Stop using the bucket: also forget the bucket's saved key. */ intl.formatMessage({ id: "g2egg2bj", defaultMessage: "Also remove the bucket’s key from this app" })
              }
              checked={forgetKeys}
              onChange={setForgetKeys}
            />
          </>
        }
        confirmLabel={
          stopping === "images"
            ? /* i18n: Confirm button of the dialog after Stop using Images. Images is Cloudflare Images. */ intl.formatMessage({ id: "wl2wemft", defaultMessage: "Stop using Images" })
            : /* i18n: Confirm button of the dialog after Stop using the bucket. */ intl.formatMessage({ id: "v5qa9ehj", defaultMessage: "Stop using the bucket" })
        }
        // i18n: The confirm button while storage is being disconnected. Short.
        busyLabel={intl.formatMessage({ id: "yr1sunxk", defaultMessage: "Stopping" })}
        // i18n: Cancel button of the dialog that stops using a bucket or Cloudflare Images. Short.
        cancelLabel={intl.formatMessage({ id: "lnxvfkwe", defaultMessage: "Keep using it" })}
        // i18n: Error title in the dialog when storage couldn't be disconnected.
        errorTitle={intl.formatMessage({ id: "cpj9mszt", defaultMessage: "Couldn’t change where files go" })}
        onConfirm={stop}
      />
    </>
  );
}
