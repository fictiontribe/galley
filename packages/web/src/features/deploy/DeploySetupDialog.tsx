/**
 * "Put this site online" — the guided setup: choose a host, connect it with
 * an access key (made on the host with the fewest permissions, by numbered
 * steps from its own docs), pick the account, name the project, and go. Then
 * the live progress in plain words, and the address.
 *
 * Mounted once per site frame (by the status bar item); every entry point
 * opens it with `useDeployUi.getState().openSetup()`.
 */
import { useEffect, useReducer, useRef, useState, type FormEvent } from "react";
import { useIntl, type IntlShape } from "react-intl";
import type { DeployProjectCheck, DeployTargetInfo, FileChange } from "@galley/core/types";
import { api, errorShape, isApiFailure } from "@/lib/api";
import { invalidate, setQueryData } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { useJob, useShowingJob } from "@/lib/stores/jobs";
import { useHostedInstall } from "@/lib/stores/meta";
import { useSite } from "@/lib/stores/site";
import { publishOutcome, type PublishOutcome } from "@/features/proof/publishOutcome";
import { keys } from "@/lib/sync";
import { Badge, Button, Dialog, ErrorState, Field, Icon, Input, ProofMark, Skeleton, Toggle, buttonClass, cx } from "@/ui";
import { canContinue, failureFor, initialSetup, onlineSettingsWaiting, setupReducer, targetName, type Failure, type SetupState } from "./logic";
import { AddressBlock, DeployProgress, JobFailure } from "./parts";
import { applyLiveAddress, deployKeys, setAutoDeploy, startDeploy, useDeployStatus, useDeployTargets, useDeployUi } from "./useDeploy";
import "./deploy.css";

const STEP_NUMBER: Partial<Record<SetupState["step"], number>> = { host: 1, key: 2, account: 3, name: 4 };

function StepEyebrow({ step }: { step: SetupState["step"] }) {
  const intl = useIntl();
  const number = STEP_NUMBER[step];
  return number ? (
    <p className="g-eyebrow deploy-setup__eyebrow">
      {/* i18n: Small line above each step of putting a site online. {number} is this step, {total} how many there are. Short. */ intl.formatMessage({ id: "zsyk6bpv", defaultMessage: "Step {number} of {total}" }, { number, total: 4 })}
    </p>
  ) : null;
}

function HostChoice({ targets, value, onChange }: { targets: DeployTargetInfo[]; value: string | null; onChange: (id: string) => void }) {
  const intl = useIntl();
  return (
    <fieldset className="deploy-choices">
      <legend className="g-sr">{/* i18n: Screen reader name of the list of hosts (Cloudflare, Vercel) to put the site on. */ intl.formatMessage({ id: "bt72d4zu", defaultMessage: "Where the site lives" })}</legend>
      {targets.map((target) => (
        <label key={target.id} className={cx("deploy-choice", value === target.id && "deploy-choice--on")}>
          <input type="radio" name="deploy-host" value={target.id} checked={value === target.id} onChange={() => onChange(target.id)} />
          <span className="deploy-choice__body">
            <span className="deploy-choice__title">
              {target.name}
              {target.recommended ? <Badge tone="accent" mark={null}>{/* i18n: Badge beside the host Galley suggests for putting the site online. Short. */ intl.formatMessage({ id: "pbrbpva9", defaultMessage: "Recommended" })}</Badge> : null}
            </span>
            <span className="deploy-choice__text">{target.blurb}</span>
            <a className="g-link deploy-choice__link" href={target.pricingUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>
              {/* i18n: Link to a host's pricing page, under the host's description. {host} is Cloudflare or Vercel. */ intl.formatMessage({ id: "fkkextit", defaultMessage: "{host}’s prices" }, { host: target.name })}
            </a>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function KeyStep({ target, value, onChange, error }: { target: DeployTargetInfo; value: string; onChange: (value: string) => void; error: string | null }) {
  const intl = useIntl();
  const secret = target.secrets[0];
  const hosted = useHostedInstall();
  const [replacing, setReplacing] = useState(false);
  const stored = secret?.configured && !replacing;
  const host = target.name;
  return (
    <div className="deploy-key">
      <p className="deploy-setup__lede">
        {/* i18n: Opening line of the access key step of putting a site online, before the host's numbered steps for making a key. {host} is Cloudflare or Vercel. */ intl.formatMessage({ id: "z8yprm8d", defaultMessage: "{host} needs an access key so this app can upload the site for you. Make one on {host}:" }, { host })}
      </p>
      <ol className="deploy-key__steps">
        {target.keySteps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <a className={buttonClass("secondary", "sm")} href={target.keyUrl} target="_blank" rel="noopener noreferrer">
        <Icon name="external" />
        {/* i18n: Button under the steps for making an access key: opens the host's page for it. {host} is Cloudflare or Vercel. */ intl.formatMessage({ id: "t9i57jq5", defaultMessage: "Open {host}’s page" }, { host })}
      </a>
      {target.keyStepsByHand?.length ? (
        <details className="app-details deploy-key__by-hand">
          <summary>{/* i18n: Expander with the steps for making the host's access key without the pre-filled page. */ intl.formatMessage({ id: "q7mvz48d", defaultMessage: "Do it by hand" })}</summary>
          <ol className="deploy-key__steps">
            {target.keyStepsByHand.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {target.keyUrlByHand ? (
            <a className="g-link" href={target.keyUrlByHand} target="_blank" rel="noopener noreferrer">
              {/* i18n: Link to the host's page of access keys. {host} is Cloudflare; API Tokens is the page's name on Cloudflare, so use the name its dashboard shows in the language. */ intl.formatMessage({ id: "ww640ih7", defaultMessage: "{host}’s API Tokens page" }, { host })}
            </a>
          ) : null}
        </details>
      ) : null}
      <p className="deploy-key__grants">
        <Icon name="key" />
        <span>{target.keyGrants}</span>
      </p>
      {stored ? (
        <div className="deploy-key__stored" role="status">
          <Icon name="check" />
          <span>
            {secret?.source === "env"
              ? /* i18n: In the access key step, when the host's key came from the app's environment at start. {hint} is the key's last four characters. */ intl.formatMessage({ id: "l5du6rbn", defaultMessage: "Using the key this app was started with, ending in {hint}." }, { hint: secret.hint ?? "····" })
              : /* i18n: In the access key step, when a key for the host is already saved. {hint} is the key's last four characters. */ intl.formatMessage({ id: "k9q4yi40", defaultMessage: "A key is saved, ending in {hint}." }, { hint: secret?.hint ?? "····" })}
          </span>
          {secret?.source === "env" ? null : (
            <button type="button" className="app-link-button" onClick={() => setReplacing(true)}>
              {/* i18n: Link-style button beside the saved key: shows the field to paste another one. */ intl.formatMessage({ id: "fw08tppd", defaultMessage: "Use a different key" })}
            </button>
          )}
        </div>
      ) : (
        <Field
          // i18n: Label of the field for the host's access key. Short.
          label={intl.formatMessage({ id: "elvxgzhz", defaultMessage: "Access key" })}
          hint={intl.formatMessage(
            /* i18n: Under the access key field. {place} is hosted when this editor runs on a server (the key is kept
               there), other on a person's own computer. */
            { id: "pqkzimqj", defaultMessage: "Kept {place, select, hosted {on the server, in this editor’s own data} other {on this computer only}}. Afterwards only its last four characters are shown." },
            { place: hosted ? "hosted" : "other" },
          )}
          error={error ?? undefined}
        >
          <Input
            type="password"
            mono
            autoComplete="off"
            spellCheck={false}
            value={value}
            // i18n: Placeholder of the empty access key field. {host} is Cloudflare or Vercel.
            placeholder={intl.formatMessage({ id: "iyhb4lye", defaultMessage: "Paste the {host} key" }, { host })}
            onChange={(event) => onChange(event.target.value)}
            data-autofocus
          />
        </Field>
      )}
    </div>
  );
}

function AccountStep({ target, state, onPick }: { target: DeployTargetInfo; state: SetupState; onPick: (id: string) => void }) {
  const intl = useIntl();
  const noun = target.accountNoun;
  if (!state.accounts) return <Skeleton lines={3} />;
  if (state.accounts.length === 0) {
    return (
      <Field
        // i18n: Label of the field for the id of the host's account. {noun} is team on Vercel, account on Cloudflare. Short.
        label={intl.formatMessage({ id: "rygy5uwr", defaultMessage: "{noun, select, team {Team ID} other {Account ID}}" }, { noun })}
        hint={intl.formatMessage(
          /* i18n: Under the account ID field. {noun} is team on Vercel, account on Cloudflare. {help} is the host's own
             sentence on where to find the ID. */
          { id: "otd0fjqc", defaultMessage: "The key can’t list your {noun, select, team {teams} other {accounts}}, so type the ID. {help}" },
          { noun, help: target.accountHelp },
        )}
      >
        <Input mono value={state.account ?? ""} onChange={(event) => onPick(event.target.value)} data-autofocus />
      </Field>
    );
  }
  return (
    <fieldset className="deploy-choices deploy-choices--list">
      <legend className="deploy-setup__lede">
        {/* i18n: Question above the list of the host's accounts the key can use. {noun} is team on Vercel, account on Cloudflare. */ intl.formatMessage({ id: "oc5i0rwm", defaultMessage: "Which {noun, select, team {team} other {account}} should the site live in?" }, { noun })}
      </legend>
      {state.accounts.map((account) => (
        <label key={account.id} className={cx("deploy-choice deploy-choice--row", state.account === account.id && "deploy-choice--on")}>
          <input type="radio" name="deploy-account" value={account.id} checked={state.account === account.id} onChange={() => onPick(account.id)} />
          <span className="deploy-choice__title">{account.name}</span>
          <span className="deploy-choice__id g-mono">{account.id}</span>
        </label>
      ))}
      {state.accounts.length > 1 && target.narrowKey ? <KeyReachNote target={target} count={state.accounts.length} narrow={target.narrowKey} /> : null}
    </fieldset>
  );
}

/**
 * A key that reaches more than one account works, but covers more than this
 * job needs (the pre-filled page starts with every account): say so once,
 * quietly, and where to limit it — never a stop.
 */
function KeyReachNote({ target, count, narrow }: { target: DeployTargetInfo; count: number; narrow: { text: string; url: string } }) {
  const intl = useIntl();
  return (
    <div className="deploy-key__reach" role="note">
      <ProofMark kind="stet" />
      <span>
        {intl.formatMessage(
          /* i18n: Under the list of the host's accounts, when the access key reaches more than one. {count} is how many;
             {noun} is team on Vercel, account on Cloudflare; {host} is Cloudflare or Vercel. <link> opens the host's
             page where the key is limited. Followed by the host's own steps. */
          {
            id: "j5duo0n0",
            defaultMessage:
              "This key can reach {noun, select, team {{count, plural, one {# team} other {# teams}}} other {{count, plural, one {# account} other {# accounts}}}}. You can limit it to one on {host} — <link>here’s where</link>.",
          },
          {
            count,
            noun: target.accountNoun,
            host: target.name,
            link: (chunks) => (
              <a className="g-link" href={narrow.url} target="_blank" rel="noopener noreferrer">
                {chunks}
              </a>
            ),
          },
        )}{" "}
        <span className="g-hint">{narrow.text}</span>
      </span>
    </div>
  );
}

function checkHint(intl: IntlShape, check: DeployProjectCheck | null, checking: boolean, target: string): { hint?: string; error?: string } {
  if (checking || !check) return { hint: /* i18n: Under the project name field, before the name is checked with the host: the characters a name may have. */ intl.formatMessage({ id: "nwmu0zvl", defaultMessage: "Lowercase letters, digits and dashes." }) };
  if (!check.available) return { error: check.message ?? /* i18n: Under the project name field when the host refused the name without saying why. */ intl.formatMessage({ id: "jnr2dw6j", defaultMessage: "That name can’t be used." }) };
  if (check.existing) return { hint: check.message };
  return {
    hint: check.productionUrl
      ? /* i18n: Under the project name field when the name is free. {address} is the site's address to be (lowfield.pages.dev). */ intl.formatMessage({ id: "qs7x1j58", defaultMessage: "It’s free. The address will be {address}." }, { address: check.productionUrl.replace(/^https:\/\//, "") })
      : /* i18n: Under the project name field when the name is free. {host} is Cloudflare or Vercel. */ intl.formatMessage({ id: "ok5m3y99", defaultMessage: "It’s free. {host} gives the address after the first upload." }, { host: target }),
  };
}

function NameStep({ state, check, checking, target, onChange }: { state: SetupState; check: DeployProjectCheck | null; checking: boolean; target: string; onChange: (value: string) => void }) {
  const intl = useIntl();
  const { hint, error } = checkHint(intl, check, checking, target);
  return (
    <div className="deploy-name">
      <Field
        // i18n: Label of the field naming the site's project on the host. Short.
        label={intl.formatMessage({ id: "v21jz6ds", defaultMessage: "Project name" })}
        hint={hint}
        error={error}
      >
        <Input mono value={state.project} maxLength={54} onChange={(event) => onChange(event.target.value.toLowerCase().replace(/\s+/g, "-"))} data-autofocus aria-busy={checking || undefined} />
      </Field>
      <p className="deploy-setup__note">
        <Icon name="globe" />
        <span>
          {state.intent === "preview"
            ? /* i18n: Note under the project name when making a preview link. */ intl.formatMessage({ id: "d41u2sf3", defaultMessage: "The preview shows the site exactly as it is here, unpublished changes included, at an address of its own." })
            : /* i18n: Note under the project name when putting the site online. Proof is the screen of changes waiting to be published. */ intl.formatMessage({ id: "yeife8j9", defaultMessage: "What’s live is what you’ve published. Changes waiting in Proof stay here until you publish them." })}
        </span>
      </p>
    </div>
  );
}

/** At the end of setting up: the online settings are a change in Proof, with a way to publish just them. */
function SettingsWaiting({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const files = useChanges((s) => s.changes?.files) ?? NO_CHANGES;
  const mode = useSite((s) => s.detail?.model.publish?.mode) === "pull-request" ? "pull-request" : "commit";
  const waiting = onlineSettingsWaiting(files);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<PublishOutcome | null>(null);

  // Settings changed again after publishing (the live address, auto-publish): the offer comes back.
  if (!waiting && outcome && outcome.tone !== "danger") {
    return (
      <p className="deploy-setup__note" role="status">
        {outcome.tone === "success" ? <Icon name="check" /> : <ProofMark kind="bang" />}
        <span>
          {/* i18n: After publishing the online settings at the end of putting a site online: the Publish result's title (“Published”) and the sentence after it. */ intl.formatMessage({ id: "ixzb0mzq", defaultMessage: "{title}. {body}" }, { title: outcome.title, body: outcome.body })}
        </span>
      </p>
    );
  }
  if (!waiting) return null;
  const publish = async () => {
    setBusy(true);
    try {
      const result = await api("POST /api/sites/:siteId/publish", { params: { siteId }, body: { message: waiting.message, paths: [waiting.path] } });
      setOutcome(publishOutcome(result, { message: waiting.message, mode }));
      invalidate(["site", siteId, "history"]);
      invalidate(["site", siteId, "git"]);
      void useChanges.getState().refresh();
    } catch (caught) {
      const shape = errorShape(caught);
      setOutcome({
        kind: "failed",
        tone: "danger",
        // i18n: Title when publishing the online settings at the end of putting a site online failed.
        title: intl.formatMessage({ id: "pfla5m1i", defaultMessage: "Couldn’t publish the settings" }),
        // i18n: Shown when publishing the online settings failed. {reason} is the server's sentence on what went wrong. Proof is the screen of changes waiting to be published.
        body: intl.formatMessage({ id: "ilbvrzje", defaultMessage: "{reason} They are still waiting in Proof." }, { reason: shape.message }),
        canRetry: true,
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="deploy-offer" role="status">
      <div>
        <p className="deploy-offer__title">{waiting.title}</p>
        <p className="deploy-offer__text">{outcome && outcome.tone !== "success" ? outcome.body : waiting.body}</p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        busy={busy}
        // i18n: The Publish the settings button while it publishes. Short.
        busyLabel={intl.formatMessage({ id: "yqjtg6uj", defaultMessage: "Publishing…" })}
        onClick={() => void publish()}
      >
        {waiting.button}
      </Button>
    </div>
  );
}

const NO_CHANGES: FileChange[] = [];

export function DeploySetupDialog({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const { open, intent } = useDeployUi((s) => s.setup);
  const close = useDeployUi((s) => s.closeSetup);
  const status = useDeployStatus(siteId);
  const targets = useDeployTargets();
  const [state, dispatch] = useReducer(setupReducer, undefined, () => initialSetup(null));
  const [keyValue, setKeyValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [check, setCheck] = useState<DeployProjectCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [addressUsed, setAddressUsed] = useState(false);
  const [autoDeploy, setAutoDeployShown] = useState<boolean | null>(null);
  const job = useJob(state.jobId);
  const target = targets.data?.find((candidate) => candidate.id === state.target) ?? null;
  const host = targetName(targets.data, state.target);
  const primary = useRef<HTMLButtonElement>(null);

  useShowingJob(state.jobId, open);

  // Fresh each time it opens, from what the site already has.
  useEffect(() => {
    if (!open) return;
    dispatch({ type: "reset", state: initialSetup(status.data, intent) });
    setError(null);
    setKeyError(null);
    setKeyValue("");
    setCheck(null);
    setAddressUsed(false);
    setAutoDeployShown(null);
    void targets.refetch();
  }, [open]);

  const effectiveIntent = state.intent;

  // The recommended host starts selected; one click less for most people.
  useEffect(() => {
    if (open && state.step === "host" && !state.target && targets.data) {
      const recommended = targets.data.find((candidate) => candidate.recommended) ?? targets.data[0];
      if (recommended) dispatch({ type: "pick-host", target: recommended.id });
    }
  }, [open, state.step, state.target, targets.data]);

  // The job finishing moves the setup on.
  useEffect(() => {
    if (job && state.step === "working" && job.state !== "running") dispatch({ type: "finished", job });
  }, [job?.state, state.step]);

  // The name is checked with the host as it's typed.
  useEffect(() => {
    if (state.step !== "name" || !state.target || !state.account || !state.project) return;
    setChecking(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api("POST /api/sites/:siteId/deploy/check", { params: { siteId }, body: { target: state.target!, account: state.account!, project: state.project }, signal: controller.signal })
        .then((result) => {
          setCheck(result);
          setError(null);
        })
        .catch((caught: unknown) => {
          if (controller.signal.aborted) return;
          setCheck(null);
          setError(failureFor(isApiFailure(caught) ? caught : errorShape(caught), host));
        })
        .finally(() => setChecking(false));
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [state.step, state.target, state.account, state.project]);

  /** With `key`: the host checks it first, and only a key it accepts is saved. */
  const loadAccounts = async (key?: string) => {
    const { accounts } = await api("POST /api/deploy/targets/:targetId/connect", { params: { targetId: state.target! }, body: key ? { key } : {} });
    dispatch({ type: "accounts", accounts });
    dispatch({ type: "key-saved" });
  };

  const fail = (caught: unknown) => {
    const failure = failureFor(isApiFailure(caught) ? caught : errorShape(caught), host);
    if (failure.back && failure.back !== state.step) dispatch({ type: "go", step: failure.back });
    setError(failure);
  };

  const next = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canContinue(state, check) || busy) return;
    setError(null);
    setBusy(true);
    try {
      if (state.step === "host") {
        dispatch({ type: "host", target: state.target!, keyStored: Boolean(target?.secrets[0]?.configured), skipKey: Boolean(target && target.credentials.length === 0) });
      } else if (state.step === "key") {
        if (keyValue.trim()) {
          try {
            await loadAccounts(keyValue.trim());
          } catch (caught) {
            // Shown under the field; a key that was saved before stays in use (the message says so).
            setKeyError(errorShape(caught).message);
            return;
          }
          setKeyValue("");
          setKeyError(null);
          void targets.refetch();
          invalidate(keys.settings());
        } else if (!target?.secrets[0]?.configured) {
          setKeyError(/* i18n: Under the access key field when Connect is pressed with it empty. {host} is Cloudflare or Vercel. */ intl.formatMessage({ id: "jg02hyxk", defaultMessage: "Paste the {host} access key to continue." }, { host }));
          return;
        } else {
          await loadAccounts();
        }
      } else if (state.step === "account") {
        dispatch({ type: "account", account: state.account ?? "" });
      } else if (state.step === "name") {
        setQueryData(deployKeys.status(siteId), await api("PUT /api/sites/:siteId/deploy", { params: { siteId }, body: { target: state.target!, account: state.account!, project: state.project } }));
        const started = await startDeploy(siteId, effectiveIntent);
        dispatch({ type: "started", jobId: started.id });
      }
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  };

  // Going to the account step from elsewhere (a failure, Back) needs the list.
  useEffect(() => {
    if (open && state.step === "account" && !state.accounts && state.target) void loadAccounts().catch(fail);
  }, [open, state.step, state.target]);

  const working = state.step === "working";
  const done = state.step === "done";
  const preview = effectiveIntent === "preview";
  const noun = target?.accountNoun ?? "account";
  // i18n: Title of the setup dialog and its button for going back to the account step after a failure. {noun} is team on Vercel, account on Cloudflare.
  const chooseAccount = intl.formatMessage({ id: "ueaeb1cr", defaultMessage: "Choose the {noun, select, team {team} other {account}}" }, { noun });
  const title = done
    ? preview
      ? /* i18n: Title of the setup dialog once a preview link works. */ intl.formatMessage({ id: "aoh0mvnd", defaultMessage: "The preview is ready" })
      : /* i18n: Title of the setup dialog once the site is online. */ intl.formatMessage({ id: "ak6how7w", defaultMessage: "The site is online" })
    : working
      ? preview
        ? /* i18n: Title of the setup dialog while the preview link is made. */ intl.formatMessage({ id: "a31rrdft", defaultMessage: "Making a preview link…" })
        : /* i18n: Title of the setup dialog while the site is put online. */ intl.formatMessage({ id: "yi40yokx", defaultMessage: "Putting the site online…" })
      : state.step === "failed"
        ? job
          ? preview
            ? /* i18n: Title of the setup dialog after making the preview link failed. */ intl.formatMessage({ id: "oc0f3x3k", defaultMessage: "Couldn’t make the preview link" })
            : /* i18n: Title of the setup dialog after putting the site online failed. */ intl.formatMessage({ id: "ysyj96pp", defaultMessage: "Couldn’t put the site online" })
          : /* i18n: Title of the setup dialog when a step failed before anything was uploaded. */ intl.formatMessage({ id: "oojcbg9u", defaultMessage: "Couldn’t finish" })
        : state.step === "host"
          ? /* i18n: Title of the setup dialog's first step, choosing a host. */ intl.formatMessage({ id: "lzy2eysq", defaultMessage: "Put this site online" })
          : state.step === "key"
            ? /* i18n: Title of the setup dialog's access key step. {host} is Cloudflare or Vercel. */ intl.formatMessage({ id: "upvjxnbu", defaultMessage: "Connect {host}" }, { host })
            : state.step === "account"
              ? chooseAccount
              : /* i18n: Title of the setup dialog's last step, naming the site's project on the host. Short. */ intl.formatMessage({ id: "duxhn5x2", defaultMessage: "Name it" });

  const config = status.data?.config;

  let body;
  if (!targets.data) {
    body =
      targets.status === "error" ? (
        <ErrorState
          compact
          // i18n: Error in the setup dialog when the list of hosts (Cloudflare, Vercel) couldn't be loaded.
          title={intl.formatMessage({ id: "x67g4hbe", defaultMessage: "Couldn’t load the hosts" })}
          error={targets.error}
          onRetry={() => void targets.refetch()}
        />
      ) : (
        <Skeleton lines={4} />
      );
  } else if (state.step === "host") {
    body = (
      <>
        <p className="deploy-setup__lede">{/* i18n: Opening line of the setup dialog's first step, above the two hosts (Cloudflare, Vercel). */ intl.formatMessage({ id: "qgzsavdz", defaultMessage: "Choose where it lives. Both serve it fast, worldwide, and you can move it later." })}</p>
        <HostChoice targets={targets.data} value={state.target} onChange={(id) => dispatch({ type: "pick-host", target: id })} />
      </>
    );
  } else if (state.step === "key" && target) {
    body = <KeyStep target={target} value={keyValue} onChange={setKeyValue} error={keyError} />;
  } else if (state.step === "account" && target) {
    body = <AccountStep target={target} state={state} onPick={(id) => dispatch({ type: "pick-account", account: id })} />;
  } else if (state.step === "name") {
    body = <NameStep state={state} check={check} checking={checking} target={host} onChange={(value) => dispatch({ type: "project", project: value })} />;
  } else if (working) {
    body = <DeployProgress job={job} intent={effectiveIntent} />;
  } else if (done && job?.url) {
    body = (
      <div className="deploy-done">
        <AddressBlock
          url={job.url}
          caption={
            preview
              ? /* i18n: Small heading above the address of a preview link that is ready. */ intl.formatMessage({ id: "k4t301rd", defaultMessage: "Preview link" })
              : /* i18n: Small heading above the site's live address once it is online. Short. */ intl.formatMessage({ id: "jf8xrz0o", defaultMessage: "Live at" })
          }
        />
        {preview ? (
          <p className="deploy-setup__note">
            <Icon name="eye" />
            <span>
              {/* i18n: Under a ready preview link. Followed by the host's own note on who can open it and for how long. */ intl.formatMessage({ id: "j76f8syi", defaultMessage: "This link shows your unpublished changes — send it to whoever should check them." })} {target?.previewNote}
            </span>
          </p>
        ) : (
          <>
            {!status.data?.liveAddressSet && !addressUsed ? (
              <div className="deploy-offer">
                <div>
                  <p className="deploy-offer__title">{/* i18n: Offer once the site is online: use its live address in Proof. */ intl.formatMessage({ id: "n99kuad9", defaultMessage: "Compare against the live site?" })}</p>
                  <p className="deploy-offer__text">{/* i18n: Under “Compare against the live site?”. Proof is the screen of changes waiting to be published. */ intl.formatMessage({ id: "q3q9eisz", defaultMessage: "Proof can show your changes beside what visitors see now. Use this address for that." })}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void applyLiveAddress(siteId).then(
                      () => setAddressUsed(true),
                      (caught: unknown) => setError(failureFor(errorShape(caught), host))
                    )
                  }
                >
                  {/* i18n: Button that makes the new live address the one Proof compares changes against. */ intl.formatMessage({ id: "ko06tfib", defaultMessage: "Use this address" })}
                </Button>
              </div>
            ) : (
              <p className="deploy-setup__note" role="status">
                <Icon name="check" />
                <span>{/* i18n: Note once Proof (the screen of changes waiting to be published) uses the live address. */ intl.formatMessage({ id: "gtp38cf2", defaultMessage: "Proof compares your changes against this address." })}</span>
              </p>
            )}
            <Button
              variant="quiet"
              size="sm"
              icon="globe"
              onClick={() => {
                close();
                useDeployUi.getState().setDomain(true);
              }}
            >
              {/* i18n: Button that opens the dialog for putting the site at the person's own domain (www.example.com). */ intl.formatMessage({ id: "fgqrpcg6", defaultMessage: "Use your own domain…" })}
            </Button>
            <Toggle
              checked={autoDeploy ?? Boolean(config?.autoDeploy)}
              onChange={(checked) => {
                // Shown at once; put back if saving it fails.
                setAutoDeployShown(checked);
                void setAutoDeploy(siteId, checked).catch((caught: unknown) => {
                  setAutoDeployShown(null);
                  setError(failureFor(errorShape(caught), host));
                });
              }}
              // i18n: Switch once the site is online: each publish also puts the new version on the live site.
              label={intl.formatMessage({ id: "nxvaspje", defaultMessage: "Put changes live every time I publish" })}
              // i18n: Under the switch “Put changes live every time I publish”. Put live is a button.
              description={intl.formatMessage({ id: "nsxih8hw", defaultMessage: "Each publish puts the new version online by itself. Off: you choose when, with Put live." })}
            />
          </>
        )}
        <SettingsWaiting siteId={siteId} />
      </div>
    );
  } else if (state.step === "failed") {
    body = job?.state === "error" ? <JobFailure job={job} /> : null;
  }

  const backLabel =
    state.step === "failed" && state.retryStep === "key"
      ? /* i18n: Button after a failure that goes back to the access key step. Short. */ intl.formatMessage({ id: "epvm7nnr", defaultMessage: "Check the access key" })
      : state.step === "failed" && state.retryStep === "name"
        ? /* i18n: Button after a failure that goes back to the project name step. Short. */ intl.formatMessage({ id: "stpzqtqb", defaultMessage: "Change the name" })
        : state.step === "failed" && state.retryStep === "account"
          ? chooseAccount
          : /* i18n: Button that goes back a step in the setup dialog. Short. */ intl.formatMessage({ id: "tu8fglnz", defaultMessage: "Back" });
  const footer = done ? (
    <Button ref={primary} variant="primary" onClick={close} data-autofocus>
      {/* i18n: Button that closes the setup dialog once the site is online or the preview link works. Short. */ intl.formatMessage({ id: "apqsl5v2", defaultMessage: "Done" })}
    </Button>
  ) : working ? (
    <Button variant="secondary" onClick={close}>
      {/* i18n: Button that closes the setup dialog while the site is still being put online; it carries on. */ intl.formatMessage({ id: "le13zwl6", defaultMessage: "Keep going in the background" })}
    </Button>
  ) : state.step === "failed" ? (
    <>
      <Button variant="secondary" onClick={close}>
        {/* i18n: Button that closes the setup dialog after a failure. Short. */ intl.formatMessage({ id: "bp1dw8mz", defaultMessage: "Close" })}
      </Button>
      {state.retryStep ? (
        <Button variant="secondary" onClick={() => dispatch({ type: "back" })}>
          {backLabel}
        </Button>
      ) : null}
      <Button
        variant="primary"
        busy={busy}
        // i18n: The Try again button while it starts. Short.
        busyLabel={intl.formatMessage({ id: "m01fqozl", defaultMessage: "Starting…" })}
        onClick={() => {
          setBusy(true);
          void startDeploy(siteId, effectiveIntent)
            .then((started) => dispatch({ type: "started", jobId: started.id }), fail)
            .finally(() => setBusy(false));
        }}
      >
        {/* i18n: Button after a failure in the setup dialog: starts again. Short. */ intl.formatMessage({ id: "q48ziwv1", defaultMessage: "Try again" })}
      </Button>
    </>
  ) : (
    <>
      {state.step !== "host" ? (
        <Button variant="secondary" onClick={() => dispatch({ type: "back" })} disabled={busy}>
          {/* i18n: Button that goes back a step in the setup dialog. Short. */ intl.formatMessage({ id: "bi54uaa4", defaultMessage: "Back" })}
        </Button>
      ) : (
        <Button variant="secondary" onClick={close}>
          {/* i18n: Button that closes the setup dialog at its first step. Short. */ intl.formatMessage({ id: "ptwl51cx", defaultMessage: "Not now" })}
        </Button>
      )}
      <Button
        ref={primary}
        variant="primary"
        type="submit"
        form="deploy-setup-form"
        busy={busy}
        busyLabel={
          state.step === "name"
            ? /* i18n: The setup dialog's main button while putting the site online starts. Short. */ intl.formatMessage({ id: "dqdrmjwq", defaultMessage: "Starting…" })
            : /* i18n: The setup dialog's main button while the host checks what was entered. Short. */ intl.formatMessage({ id: "y2xn84jd", defaultMessage: "Checking…" })
        }
        disabled={!canContinue(state, check) || (state.step === "name" && checking)}
      >
        {state.step === "name"
          ? preview
            ? /* i18n: Main button of the setup dialog's last step when making a preview link. Short. */ intl.formatMessage({ id: "bzyoz8gb", defaultMessage: "Make preview link" })
            : /* i18n: Main button of the setup dialog's last step: puts the site online. Short. */ intl.formatMessage({ id: "b11t4x21", defaultMessage: "Put it online" })
          : state.step === "key"
            ? /* i18n: Main button of the access key step: checks the key with the host. Short. */ intl.formatMessage({ id: "idnv9mjs", defaultMessage: "Connect" })
            : /* i18n: Main button of the setup dialog: goes to the next step. Short. */ intl.formatMessage({ id: "rzfxtweb", defaultMessage: "Continue" })}
      </Button>
    </>
  );

  return (
    <Dialog open={open} onClose={close} title={title} size="lg" footer={footer} dismissible={!busy}>
      <form id="deploy-setup-form" className="deploy-setup" onSubmit={(event) => void next(event)} noValidate>
        <StepEyebrow step={state.step} />
        {body}
        {error ? <ErrorState compact title={error.title} message={error.body} /> : null}
      </form>
    </Dialog>
  );
}
