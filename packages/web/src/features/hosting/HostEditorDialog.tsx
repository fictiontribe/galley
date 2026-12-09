/**
 * "Host the editor online" — the guided flow, built like "Put this site
 * online": one question per step, Back and Continue, kept while the dialog is
 * open. Where (the hosts, found out from the server) → Connect (the access
 * keys, and what they can do on the account) → the address and the host's
 * choices → what the new install is handed → the plan, with its cost, read
 * before anything exists → creating, as a job → done.
 *
 * Nothing is created before the review's button; keys are handed over only
 * when each one is ticked; the setup link is asked for at the click that
 * opens it and never shown.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { EditorHostAccount, EditorHostInfo, HostedEditorPlan, HostedEditorStatus } from "@galley/core/hosting/types";
import { formatList } from "@galley/core/lists";
import type { Job, SecretName } from "@galley/core/types";
import { useFollowJob } from "@/features/install/transport";
import { api, errorShape } from "@/lib/api";
import { inEnglish } from "@/lib/format";
import { currentIntl } from "@/lib/intl";
import { invalidate, useQuery } from "@/lib/query";
import { useShowingJob } from "@/lib/stores/jobs";
import { useSite } from "@/lib/stores/site";
import { keys } from "@/lib/sync";
import { Badge, Button, Checkbox, Dialog, ErrorState, Field, Icon, Input, ProofMark, Select, Skeleton, Toggle, buttonClass, cx } from "@/ui";
import {
  blockingGaps,
  byHandGaps,
  chosenAccount,
  choiceProblems,
  costHeadline,
  credentialName,
  displayRepository,
  emptyDraft,
  keysReady,
  kindWords,
  nextStep,
  offeredKeys,
  planIsStale,
  planRequest,
  previousStep,
  priceDate,
  reachLines,
  secretOf,
  sleepsWhileUnused,
  stepLabel,
  suggestedAddresses,
  threeNames,
  toggleKey,
  withDefaultOptions,
  type FlowDraft,
  type FlowStep,
} from "./logic";
import { CostBlock, EditorJobFailure, EditorProgress, FilesList, HandoverLines, PlanProblems, ResourceSections, StepsList } from "./parts";
import { openFirstRun, useEditorHosts, useEditorHostingUi } from "./useHosting";

const FORM_ID = "host-editor-form";

/** The three names as a list: the editor's, the preview's and the live comparison's. */
function NamesList({ names, label }: { names: { editor: string; preview: string; live: string }; label?: string }) {
  const intl = useIntl();
  return (
    <dl className="host-names" aria-label={label}>
      <dt>{/* i18n: In the list of the hosted editor's three addresses: the editor's own (the app). Short. */ intl.formatMessage({ id: "mpvvl2q4", defaultMessage: "Editor" })}</dt>
      <dd className="g-mono">{names.editor}</dd>
      <dt>{/* i18n: In the list of the hosted editor's three addresses: the preview's (the site with unpublished changes). Short. */ intl.formatMessage({ id: "qu58t9c1", defaultMessage: "Preview" })}</dt>
      <dd className="g-mono">{names.preview}</dd>
      <dt>{/* i18n: In the list of the hosted editor's three addresses: the live comparison's (to compare changes with the live site). Short. */ intl.formatMessage({ id: "uy8y0ja6", defaultMessage: "Live comparison" })}</dt>
      <dd className="g-mono">{names.live}</dd>
    </dl>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="host-section">
      <h3 className="host-section__title">{title}</h3>
      {children}
    </section>
  );
}

// ─────────────────────────────────────────────────────────────── 1. where

/**
 * "Vercel, Netlify or Cloudflare Containers": the hosts that can't run the
 * editor, joined with "or". English keeps this question's own list, with no
 * comma before "or" (lib/format's joinWords puts one there); other languages
 * list them their own way.
 */
function orList(names: string[]): string {
  if (!inEnglish()) return formatList(currentIntl().locale, names, { type: "disjunction" });
  return names.join(", ").replace(/, ([^,]*)$/, " or $1");
}

function WhereStep({ hosts, absent, value, onPick }: { hosts: EditorHostInfo[]; absent: Array<{ name: string; reason: string }>; value: string | null; onPick: (id: string) => void }) {
  const intl = useIntl();
  return (
    <>
      <p className="deploy-setup__lede">
        {/* i18n: First step of the dialog “Host the editor online”, above the list of hosts. The editor is the app. */ intl.formatMessage({
          id: "bkqj0nky",
          defaultMessage: "Choose where the editor runs. It’s yours: on your own account or computer, with its own sign-in.",
        })}
      </p>
      <fieldset className="deploy-choices deploy-choices--list">
        <legend className="g-sr">{/* i18n: Screen reader name of the list of hosts in the dialog “Host the editor online”. */ intl.formatMessage({ id: "cf9gktgw", defaultMessage: "Where the editor runs" })}</legend>
        {hosts.map((host, index) => (
          <label key={host.id} className={cx("deploy-choice", value === host.id && "deploy-choice--on")}>
            <input type="radio" name="editor-host" value={host.id} checked={value === host.id} onChange={() => onPick(host.id)} data-autofocus={index === 0 ? true : undefined} />
            <span className="deploy-choice__body">
              <span className="deploy-choice__title">{host.name}</span>
              <span className="deploy-choice__text">{host.summary}</span>
              <span className="host-choice__facts">
                <span>{kindWords(host.kind)}</span>
                <span>
                  {intl.formatMessage(
                    /* i18n: Under a host's name in the dialog “Host the editor online”. {cost} is what it costs (“About $13 a month”, “No
                       monthly cost”); {date} the day this app last read the host's prices (“23 Nov 2026”). */
                    { id: "h4e1h1th", defaultMessage: "{cost} · prices read {date}" },
                    { cost: costHeadline(host.cost), date: priceDate(host.cost.checked) },
                  )}
                </span>
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {absent.length > 0 ? (
        <details className="host-absent">
          <summary>
            {intl.formatMessage(
              /* i18n: A fold under the list of hosts in the dialog “Host the editor online”, opening why some hosts can't run the
                 editor. {hosts} is their names, joined with “or” (“Vercel, Netlify or Cloudflare Containers”). */
              { id: "go5u2j4l", defaultMessage: "Why not {hosts}?" },
              { hosts: orList(absent.map((entry) => entry.name)) },
            )}
          </summary>
          <ul className="host-absent__list">
            {absent.map((entry) => (
              <li key={entry.name}>
                <strong>{entry.name}</strong> — {entry.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

// ─────────────────────────────────────────────────────────────── 2. connect

function CredentialBlock({
  host,
  index,
  credential,
  value,
  error,
  busy,
  onChange,
  onCheck,
}: {
  host: EditorHostInfo;
  index: number;
  credential: EditorHostInfo["credentials"][number];
  value: string;
  error: string | null;
  busy: boolean;
  onChange: (value: string) => void;
  onCheck: () => void;
}) {
  const intl = useIntl();
  const secret = secretOf(host, credential.secret);
  const [replacing, setReplacing] = useState(false);
  const stored = secret?.configured && !replacing;
  return (
    <div className="host-credential">
      <p className="host-credential__title">
        {credentialName(credential.label)}
        {!credential.required ? (
          <>
            {" "}
            <Badge tone="neutral" mark={null}>
              {/* i18n: Badge beside an access key's name in the dialog “Host the editor online”, step Connect: the key isn't needed. Short. */ intl.formatMessage({ id: "es6627ss", defaultMessage: "Optional" })}
            </Badge>
          </>
        ) : null}
      </p>
      <p className="host-text">{credential.help}</p>
      {stored ? (
        <div className="deploy-key__stored" role="status">
          <Icon name="check" />
          <span>
            {secret?.source === "env"
              ? /* i18n: In the dialog “Host the editor online”, step Connect, when the key came from this app's start-up settings. {hint} is its last four characters (“cf01”). */ intl.formatMessage(
                  { id: "u915oipm", defaultMessage: "Using the key this app was started with, ending in {hint}." },
                  { hint: secret.hint ?? "····" },
                )
              : /* i18n: In the dialog “Host the editor online”, step Connect, when a key is stored on this computer. {hint} is its last four characters (“cf01”). */ intl.formatMessage(
                  { id: "m91fkohe", defaultMessage: "A key is saved, ending in {hint}." },
                  { hint: secret?.hint ?? "····" },
                )}
          </span>
          {secret?.source === "env" ? null : (
            <button type="button" className="app-link-button" onClick={() => setReplacing(true)}>
              {/* i18n: Link-style button beside “A key is saved, ending in …”: shows the field to paste another key. Keep it short. */ intl.formatMessage({ id: "pxzku0ln", defaultMessage: "Use a different key" })}
            </button>
          )}
        </div>
      ) : (
        <>
          <a className={buttonClass("secondary", "sm")} href={credential.docsUrl} target="_blank" rel="noopener noreferrer" style={{ justifySelf: "start" }}>
            <Icon name="external" />
            {/* i18n: Button in the dialog “Host the editor online”, step Connect: opens the host's page where an access key is made, in a new tab. Keep it short. */ intl.formatMessage({ id: "p9fdqy00", defaultMessage: "Where to make the key" })}
          </a>
          {credential.permissions.length > 0 ? (
            <div className="deploy-key__grants">
              <Icon name="key" />
              <div>
                <span>{/* i18n: Above the host's own list of permissions an access key needs, in the dialog “Host the editor online”. */ intl.formatMessage({ id: "wqv2ci2g", defaultMessage: "Give it these permissions, in this order:" })}</span>
                <ol className="deploy-key__steps">
                  {credential.permissions.map((permission) => (
                    <li key={permission}>{permission}</li>
                  ))}
                </ol>
              </div>
            </div>
          ) : null}
          <div className="host-credential__row">
            <Field
              label={credentialName(credential.label)}
              // i18n: Under an access key's field in the dialog “Host the editor online”, step Connect.
              hint={intl.formatMessage({ id: "or904c3t", defaultMessage: "Kept on this computer only. Afterwards only its last four characters are shown." })}
              error={error ?? undefined}
            >
              <Input
                type="password"
                mono
                autoComplete="off"
                spellCheck={false}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onCheck();
                  }
                }}
                data-autofocus={index === 0 ? true : undefined}
              />
            </Field>
            <Button
              variant="secondary"
              onClick={onCheck}
              busy={busy}
              // i18n: The Check button beside an access key's field while it checks the key with the host. Short.
              busyLabel={intl.formatMessage({ id: "pd0u1fjp", defaultMessage: "Checking…" })}
              disabled={!value.trim()}
            >
              {/* i18n: Button beside an access key's field in the dialog “Host the editor online”: asks the host what the key can do. Short. */ intl.formatMessage({ id: "ukmumywq", defaultMessage: "Check" })}
            </Button>
          </div>
          {!credential.required ? (
            <p className="g-hint">
              {/* i18n: Under an optional access key's field in the dialog “Host the editor online”, step Connect. */ intl.formatMessage({ id: "i2g9odm5", defaultMessage: "You can go on without it. What it would do is then listed as steps to do by hand." })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

function Gaps({ account }: { account: EditorHostAccount }) {
  const intl = useIntl();
  const blocking = blockingGaps(account);
  const byHand = byHandGaps(account);
  if (blocking.length === 0 && byHand.length === 0) return null;
  const one = (gap: EditorHostAccount["gaps"][number]) => (
    <p key={gap.what} className={cx("host-gap", gap.blocking && "host-gap--blocking")} role={gap.blocking ? "alert" : undefined}>
      <ProofMark kind={gap.blocking ? "bang" : "stet"} />
      <span>
        <span className="host-gap__what">{gap.what}</span>
        {gap.where}
        {gap.url ? (
          <>
            {" "}
            <a className="g-link" href={gap.url} target="_blank" rel="noopener noreferrer">
              {/* i18n: Link after something an access key can't do (in the host's words), in the dialog “Host the editor online”: opens the host's page to fix it. Short. */ intl.formatMessage({ id: "c7zrcgg1", defaultMessage: "Open the page" })}
            </a>
          </>
        ) : null}
        {gap.blocking ? null : (
          <span className="g-hint">
            {" "}
            {/* i18n: After something an access key can't do, in the dialog “Host the editor online”, when the person can do that step themselves later. */ intl.formatMessage({ id: "ogjms0pf", defaultMessage: "You’ll do this step by hand." })}
          </span>
        )}
      </span>
    </p>
  );
  return (
    <div className="host-gaps">
      {blocking.length > 0 ? (
        <p className="host-confirm-line">
          {/* i18n: Above what an access key can't do (in the host's words), in the dialog “Host the editor online”, when that stops the editor (the app) being created. */ intl.formatMessage({ id: "sph02suv", defaultMessage: "This has to be fixed before the editor can be created:" })}
        </p>
      ) : null}
      {blocking.map(one)}
      {byHand.map(one)}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────── 3. address and choices

function ChoicesStep({ host, account, draft, update, showProblems }: { host: EditorHostInfo; account: EditorHostAccount | null; draft: FlowDraft; update: (patch: Partial<FlowDraft>) => void; showProblems: boolean }) {
  const problems = showProblems ? choiceProblems(draft, account) : {};
  const names = threeNames(draft);
  const suggestions = suggestedAddresses(account).filter((name) => name !== draft.address.trim());
  const accounts = account?.accounts ?? [];
  const regions = account?.regions ?? [];
  const accountId = chosenAccount(draft, account);
  const intl = useIntl();
  const emptyHint = (derived: string | undefined) =>
    derived
      ? /* i18n: Under a name field in the fold “Change these names”: left empty, the field takes this name. {name} is it (cms-preview.example.com). */ intl.formatMessage({ id: "njj6g9ps", defaultMessage: "Empty: {name}" }, { name: derived })
      : /* i18n: Under a name field in the fold “Change these names”: left empty, the field's name is made from the editor's address. */ intl.formatMessage({ id: "d5zhf1uk", defaultMessage: "Empty: made from the editor’s address" });
  return (
    <>
      <Field
        // i18n: Field label in the dialog “Host the editor online”: the hosted editor's web address. The editor is the app.
        label={intl.formatMessage({ id: "wk0sm5u3", defaultMessage: "The editor’s address" })}
        // i18n: Under the field “The editor’s address”. cms.example.com is an example address: keep it as is.
        hint={intl.formatMessage({ id: "gj7wla7o", defaultMessage: "Just the name, like cms.example.com." })}
        error={problems.address}
      >
        <Input
          mono
          value={draft.address}
          spellCheck={false}
          autoComplete="off"
          // i18n-ignore: an example address.
          placeholder="cms.example.com"
          onChange={(event) => update({ address: event.target.value })}
          data-autofocus
        />
      </Field>
      {suggestions.length > 0 ? (
        <p className="host-suggest">
          <span>{/* i18n: Before addresses on the person's own domains, to pick for the hosted editor instead of typing one. */ intl.formatMessage({ id: "ud0emkaj", defaultMessage: "On your domains:" })}</span>
          {suggestions.map((name) => (
            <button key={name} type="button" className="g-chip" onClick={() => update({ address: name })}>
              {name}
            </button>
          ))}
        </p>
      ) : null}
      {names ? (
        <NamesList
          names={names}
          // i18n: Screen reader name of the list of the hosted editor's three addresses (its own, the preview's, the live comparison's).
          label={intl.formatMessage({ id: "u1ojrmg2", defaultMessage: "The three names" })}
        />
      ) : null}
      <p className="deploy-setup__note">
        <Icon name="globe" />
        <span>
          {/* i18n: In the dialog “Host the editor online”, under the editor's address. The editor is the app; the names are web addresses. */ intl.formatMessage({
            id: "fntlnhbw",
            defaultMessage: "The editor uses three names: its own, one for the preview of your changes, and one to compare against the live site. All three must be on a domain that’s yours.",
          })}
        </span>
      </p>
      <details className="app-details" open={Boolean(problems.preview || problems.live || draft.previewAddress || draft.liveAddress) || undefined}>
        <summary>{/* i18n: A fold in the dialog “Host the editor online” with fields to type the preview's and the live comparison's addresses. */ intl.formatMessage({ id: "ml6p53de", defaultMessage: "Change these names" })}</summary>
        <div className="host-names-edit">
          <Field
            // i18n: Field label in the fold “Change these names”: the address of the hosted editor's preview.
            label={intl.formatMessage({ id: "hhf9eshl", defaultMessage: "The preview’s name" })}
            hint={emptyHint(names?.preview)}
            error={problems.preview}
          >
            <Input mono value={draft.previewAddress} spellCheck={false} autoComplete="off" onChange={(event) => update({ previewAddress: event.target.value })} />
          </Field>
          <Field
            // i18n: Field label in the fold “Change these names”: the address of the hosted editor's live comparison (to compare changes with the live site).
            label={intl.formatMessage({ id: "hc34vuay", defaultMessage: "The live comparison’s name" })}
            hint={emptyHint(names?.live)}
            error={problems.live}
          >
            <Input mono value={draft.liveAddress} spellCheck={false} autoComplete="off" onChange={(event) => update({ liveAddress: event.target.value })} />
          </Field>
        </div>
      </details>
      <Field
        // i18n: Field label in the dialog “Host the editor online”: a short name (like acme-editor) that everything created on the host carries.
        label={intl.formatMessage({ id: "fox1jwui", defaultMessage: "Short name" })}
        // i18n: Under the field “Short name”. The host is a company like Fly.io.
        hint={intl.formatMessage({ id: "kg639ilo", defaultMessage: "Everything created carries it, so you can find it on the host. Lowercase letters, digits and dashes." })}
        error={problems.name}
      >
        <Input mono value={draft.name} maxLength={25} spellCheck={false} autoComplete="off" onChange={(event) => update({ name: event.target.value.toLowerCase().replace(/\s+/g, "-") })} />
      </Field>
      {accounts.length > 1 ? (
        <Field
          // i18n: Field label in the dialog “Host the editor online”: a menu of the person's accounts on the host.
          label={intl.formatMessage({ id: "d8wkrays", defaultMessage: "Account" })}
          // i18n: Under the field Account. {host} is the host's name (Fly.io, Google Cloud…).
          hint={intl.formatMessage({ id: "uhuwac6n", defaultMessage: "Where on {host} it’s created." }, { host: host.name })}
          error={problems.account}
        >
          <Select
            value={accountId}
            onChange={(value) => update({ account: value })}
            // i18n: The Account menu's text before one is chosen.
            placeholder={intl.formatMessage({ id: "zzz5zu48", defaultMessage: "Choose an account" })}
            options={accounts.map((entry) => ({ value: entry.id, label: entry.name }))}
          />
        </Field>
      ) : accounts.length === 1 ? (
        <p className="host-text">
          {/* i18n: In the dialog “Host the editor online”, when the person has one account on the host. {account} is its name, {host} the host's (Fly.io, Google Cloud…). */ intl.formatMessage(
            { id: "uci8dkeg", defaultMessage: "Created in “{account}” on {host}." },
            { account: accounts[0]!.name, host: host.name },
          )}
        </p>
      ) : null}
      {regions.length > 0 ? (
        <Field
          // i18n: Field label in the dialog “Host the editor online”: a menu of the host's places (regions) to run the editor in.
          label={intl.formatMessage({ id: "dh7zksob", defaultMessage: "Where it runs" })}
          // i18n: Under the field “Where it runs”: the place closest to the people who edit the site is quickest.
          hint={intl.formatMessage({ id: "fc0jpa5r", defaultMessage: "Closest to the people who edit is quickest." })}
        >
          <Select value={draft.options.region ?? regions[0]!.id} onChange={(value) => update({ options: { ...draft.options, region: value } })} options={regions.map((region) => ({ value: region.id, label: region.name }))} />
        </Field>
      ) : null}
      {host.options.length > 0 ? (
        <div className="host-options">
          {host.options.map((option) => (
            <fieldset key={option.key} className="deploy-choices deploy-choices--list">
              <legend className="g-label">{option.label}</legend>
              {option.help ? <p className="g-hint" style={{ margin: 0 }}>{option.help}</p> : null}
              {option.choices.map((choice) => (
                <label key={choice.value} className={cx("deploy-choice deploy-choice--row", (draft.options[option.key] ?? option.default) === choice.value && "deploy-choice--on")}>
                  <input type="radio" name={`option-${option.key}`} value={choice.value} checked={(draft.options[option.key] ?? option.default) === choice.value} onChange={() => update({ options: { ...draft.options, [option.key]: choice.value } })} />
                  <span className="deploy-choice__body">
                    <span className="deploy-choice__title">{choice.label}</span>
                    {choice.note ? <span className="deploy-choice__text">{choice.note}</span> : null}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      ) : null}
    </>
  );
}

// ─────────────────────────────────────────────────────────────── 4. handover

function HandoverStep({ siteId, draft, update }: { siteId: string; draft: FlowDraft; update: (patch: Partial<FlowDraft>) => void }) {
  const detail = useSite((s) => (s.detail?.id === siteId ? s.detail : null));
  const settings = useQuery(keys.settings(), () => api("GET /api/settings"));
  const repository = displayRepository(detail?.remoteUrl);
  const author = settings.data?.author;
  const identity = author?.name?.trim() && author.email?.trim() ? `${author.name} <${author.email}>` : null;
  const live = detail?.model.urls.production ?? null;
  const offered = offeredKeys(settings.data?.secrets);
  const set = (patch: Partial<FlowDraft["handover"]>) => update({ handover: { ...draft.handover, ...patch } });
  const value = (shown: string | null, missing: string) => <p className={cx("host-handover-choice__value", shown && "g-mono")}>{shown ?? missing}</p>;
  const intl = useIntl();

  return (
    <>
      <p className="deploy-setup__lede">
        {/* i18n: Step “What it will be handed” of the dialog “Host the editor online”, above switches for what the new hosted editor (the app) gets from this site. */ intl.formatMessage({
          id: "xn4dxqbe",
          defaultMessage: "What the new editor gets from this site, so it opens ready to work. Turn off anything it shouldn’t have.",
        })}
      </p>
      <div className="host-handover-choice">
        <Toggle
          checked={draft.handover.repository}
          onChange={(checked) => set({ repository: checked })}
          // i18n: Switch in the step “What it will be handed”: give the hosted editor the address of the site's code repository (on GitHub or the like). Keep it short.
          label={intl.formatMessage({ id: "bpm3knfz", defaultMessage: "The repository’s address" })}
          // i18n: Under the switch “The repository’s address”. First run is the hosted editor's one-time setup page.
          description={intl.formatMessage({ id: "au2xr40i", defaultMessage: "The editor makes its own key for it — you’ll add that key to the repository during first run." })}
        />
        {draft.handover.repository
          ? value(
              repository,
              // i18n: Under the switch “The repository’s address” when this site has none. First run is the hosted editor's one-time setup page.
              intl.formatMessage({ id: "org3woib", defaultMessage: "This site has no repository address, so first run asks for one." }),
            )
          : null}
      </div>
      <div className="host-handover-choice">
        <Toggle
          checked={draft.handover.identity}
          onChange={(checked) => set({ identity: checked })}
          // i18n: Switch in the step “What it will be handed”: give the hosted editor the name and e-mail versions are published under (the publishing author). Keep it short.
          label={intl.formatMessage({ id: "mfjvn59q", defaultMessage: "The publishing name and e-mail" })}
          // i18n: Under the switch “The publishing name and e-mail”.
          description={intl.formatMessage({ id: "g7apdi8b", defaultMessage: "Published versions are signed with them." })}
        />
        {draft.handover.identity
          ? value(
              settings.loading ? "…" : identity,
              // i18n: Under the switch “The publishing name and e-mail” when none is set on this computer. First run is the hosted editor's one-time setup page.
              intl.formatMessage({ id: "iwbhgdiv", defaultMessage: "None is set here, so first run asks for them." }),
            )
          : null}
      </div>
      <div className="host-handover-choice">
        <Toggle
          checked={draft.handover.liveAddress}
          onChange={(checked) => set({ liveAddress: checked })}
          // i18n: Switch in the step “What it will be handed”: give the hosted editor the live site's address. Keep it short.
          label={intl.formatMessage({ id: "gsxs8ksw", defaultMessage: "The live address" })}
          // i18n: Under the switch “The live address”: visitors are the people viewing the published site.
          description={intl.formatMessage({ id: "jdbywgfo", defaultMessage: "So changes can be compared with what visitors see." })}
        />
        {draft.handover.liveAddress
          ? value(
              live,
              // i18n: Under the switch “The live address” when the site has none yet. First run is the hosted editor's one-time setup page.
              intl.formatMessage({ id: "nnc55vc8", defaultMessage: "This site has no live address yet, so first run asks for it." }),
            )
          : null}
      </div>
      <fieldset className="host-keys">
        <legend>{/* i18n: Heading over the tick boxes of keys (the assistant's, OpenAI's…) that may be copied to the hosted editor. Short. */ intl.formatMessage({ id: "hv8s4nn8", defaultMessage: "Keys" })}</legend>
        {settings.loading ? (
          <Skeleton lines={2} />
        ) : offered.length === 0 ? (
          <p className="host-text">{/* i18n: Under Keys in the step “What it will be handed”, when no key stored here is one the hosted editor could use. */ intl.formatMessage({ id: "hejvhaak", defaultMessage: "No keys on this computer that the editor could use." })}</p>
        ) : (
          <>
            <p className="host-text">{/* i18n: Under Keys in the step “What it will be handed”, above the keys' tick boxes. */ intl.formatMessage({ id: "qvvtb40s", defaultMessage: "Each one is a copy: it stays on this computer too. None is sent unless you tick it." })}</p>
            {offered.map((key) => (
              <Checkbox
                key={key.name}
                checked={draft.handover.keys.includes(key.name)}
                onChange={(checked) => set({ keys: toggleKey(draft.handover.keys, key.name as SecretName, checked) })}
                label={intl.formatMessage(key.label, { hint: key.hint })}
                description={intl.formatMessage(key.does)}
              />
            ))}
          </>
        )}
      </fieldset>
      <p className="deploy-setup__note">
        <Icon name="key" />
        <span>
          {/* i18n: At the end of the step “What it will be handed”. The setup link opens the hosted editor's first run; owner is a role (Owner); the editor is the app. */ intl.formatMessage({
            id: "toks25o0",
            defaultMessage: "Nothing else leaves this computer. Whoever opens the editor’s setup link creates its owner’s account, and the editor gets its own key for the repository — this computer’s aren’t copied.",
          })}
        </span>
      </p>
    </>
  );
}

// ─────────────────────────────────────────────────────────────── 5. review

function ReviewStep({ plan, host, account, options, refreshed }: { plan: HostedEditorPlan; host: EditorHostInfo; account: EditorHostAccount | null; options: Record<string, string>; refreshed: boolean }) {
  const intl = useIntl();
  return (
    <>
      {refreshed ? (
        <p className="deploy-setup__note" role="status">
          <Icon name="refresh" />
          <span>
            {/* i18n: In the step “Check the plan” of the dialog “Host the editor online”, when the plan (what will be created, and its cost) had to be made again. */ intl.formatMessage({
              id: "swn0md6g",
              defaultMessage: "The plan was more than fifteen minutes old, so it was made again. Check it once more.",
            })}
          </span>
        </p>
      ) : null}
      {plan.problems.length > 0 ? <PlanProblems problems={plan.problems} /> : null}
      <Section
        // i18n: Heading in the step “Check the plan” over the hosted editor's three addresses (its own, the preview's, the live comparison's).
        title={intl.formatMessage({ id: "nsin0ag3", defaultMessage: "The three names" })}
      >
        <NamesList names={plan.addresses} />
      </Section>
      {plan.resources.length > 0 ? (
        <ResourceSections
          resources={plan.resources}
          host={{ id: plan.host, name: plan.hostName }}
          known={account ?? undefined}
          // i18n: Heading in the step “Check the plan” over the numbered list of what will be made on one host. {place} is the host (Fly.io, Cloudflare…).
          title={(place) => intl.formatMessage({ id: "ilykhgrm", defaultMessage: "What will be created on {place}" }, { place })}
          // i18n: Heading in the step “Check the plan” over the numbered list of what will be made, where the host didn't say where.
          fallback={intl.formatMessage({ id: "ggs2rk80", defaultMessage: "What will be created elsewhere" })}
        />
      ) : (
        <Section
          // i18n: Heading in the step “Check the plan” over what will be made on the host.
          title={intl.formatMessage({ id: "yjbfvdel", defaultMessage: "What will be created" })}
        >
          <p className="host-text">
            {/* i18n: In the step “Check the plan”, for an editor the person runs on their own computer. The files are listed under it. */ intl.formatMessage({
              id: "s6u8bn7r",
              defaultMessage: "Nothing is created on an account. You start the editor yourself with the files below.",
            })}
          </p>
        </Section>
      )}
      <Section
        // i18n: Heading in the step “Check the plan” over the estimated cost.
        title={intl.formatMessage({ id: "c9htnxd1", defaultMessage: "What it costs" })}
      >
        <CostBlock cost={plan.cost} hostName={host.name} sleeps={sleepsWhileUnused(host, options)} />
      </Section>
      <Section
        // i18n: Heading in the step “Check the plan” over what the new hosted editor gets from this site. Same words as the step's title.
        title={intl.formatMessage({ id: "bkkh8fc9", defaultMessage: "What it will be handed" })}
      >
        <HandoverLines lines={plan.handover} />
      </Section>
      {plan.steps.length > 0 ? (
        <Section
          title={
            host.kind === "self-run"
              ? /* i18n: Heading in the step “Check the plan” over the steps to start the editor on the person's own computer. */ intl.formatMessage({ id: "t2cpmtps", defaultMessage: "What you’ll do" })
              : /* i18n: Heading in the step “Check the plan” over the steps the host's access key can't do, which the person does themselves. */ intl.formatMessage({ id: "wcmxr0pm", defaultMessage: "What you’ll do by hand" })
          }
        >
          <StepsList steps={plan.steps} />
        </Section>
      ) : null}
      {plan.files.length > 0 ? (
        <Section
          // i18n: Heading in the step “Check the plan” over the files to run the editor on the person's own computer.
          title={intl.formatMessage({ id: "qpn54s27", defaultMessage: "The files" })}
        >
          <FilesList files={plan.files} />
        </Section>
      ) : null}
    </>
  );
}

// ─────────────────────────────────────────────────────────────── the dialog

interface Failure {
  title: string;
  error: unknown;
}

export function HostEditorDialog({ siteId, status, onStatus }: { siteId: string; status: HostedEditorStatus | undefined; onStatus: () => Promise<HostedEditorStatus | undefined> }) {
  const intl = useIntl();
  const open = useEditorHostingUi((s) => s.openFor === siteId);
  const close = useEditorHostingUi((s) => s.close);
  const hosts = useEditorHosts(open);
  const [step, setStep] = useState<FlowStep>("where");
  const [draft, setDraft] = useState<FlowDraft>(() => emptyDraft());
  const [account, setAccount] = useState<{ host: string; value: EditorHostAccount } | null>(null);
  const [keyInput, setKeyInput] = useState<Partial<Record<SecretName, string>>>({});
  const [keyError, setKeyError] = useState<Partial<Record<SecretName, string>>>({});
  const [checkingKey, setCheckingKey] = useState<SecretName | null>(null);
  const [plan, setPlan] = useState<{ value: HostedEditorPlan; at: number; refreshed: boolean } | null>(null);
  const [created, setCreated] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [notYet, setNotYet] = useState<string | null>(null);
  const job = useFollowJob(created);
  const body = useRef<HTMLDivElement>(null);
  useShowingJob(created?.id ?? null, open);

  const host = hosts.data?.hosts.find((entry) => entry.id === draft.host) ?? null;
  const accountHere = account && account.host === draft.host ? account.value : null;
  const update = (patch: Partial<FlowDraft>) => {
    setFailure(null);
    setDraft((current) => ({ ...current, ...patch }));
  };

  // Fresh each time it opens — unless an editor is being created from it right now.
  useEffect(() => {
    if (!open) return;
    if (created && job?.state === "running") return;
    setStep("where");
    setDraft(emptyDraft(status?.suggestedName ?? ""));
    setAccount(null);
    setKeyInput({});
    setKeyError({});
    setPlan(null);
    setCreated(null);
    setFailure(null);
    setShowProblems(false);
    setNotYet(null);
    void hosts.refetch();
  }, [open]);

  // The first host listed starts selected.
  useEffect(() => {
    if (open && step === "where" && !draft.host && hosts.data?.hosts[0]) setDraft((current) => ({ ...current, host: hosts.data!.hosts[0]!.id }));
  }, [open, step, draft.host, hosts.data]);

  // Each step takes focus at its first control, so keyboard and screen-reader users land in it.
  useEffect(() => {
    if (!open) return;
    const target = body.current?.querySelector<HTMLElement>("[data-autofocus]") ?? body.current;
    target?.focus({ preventScroll: true });
  }, [step, open, Boolean(hosts.data)]);

  /** What the stored keys can do on the account. Creates nothing. */
  const inspect = async (key?: { secret: SecretName; value: string }) => {
    if (!draft.host) return;
    const value = await api("POST /api/editor-hosts/:hostId/connect", { params: { hostId: draft.host }, body: key ? { key: key.value, secret: key.secret } : {} });
    setAccount({ host: draft.host, value });
    setDraft((current) => ({ ...current, options: host ? withDefaultOptions(current.options, host, value) : current.options }));
    return value;
  };

  // Arriving at Connect with every needed key stored: look at the account straight away.
  useEffect(() => {
    if (!open || step !== "connect" || !host || accountHere || !keysReady(host)) return;
    setBusy(true);
    inspect()
      .catch((caught: unknown) =>
        setFailure({
          // i18n: Error in the dialog “Host the editor online”, step Connect, when the stored key couldn't be checked with the host; the reason follows. {host} is the host's name (Fly.io, Google Cloud…).
          title: intl.formatMessage({ id: "hrfu3btl", defaultMessage: "Couldn’t check the {host} account" }, { host: host.name }),
          error: caught,
        }),
      )
      .finally(() => setBusy(false));
  }, [open, step, host?.id, Boolean(accountHere), host && keysReady(host)]);

  const checkKey = async (secret: SecretName) => {
    const value = keyInput[secret]?.trim();
    if (!value || !host) return;
    setCheckingKey(secret);
    setKeyError((current) => ({ ...current, [secret]: undefined }));
    setFailure(null);
    try {
      await inspect({ secret, value });
      setKeyInput((current) => ({ ...current, [secret]: "" }));
      await hosts.refetch();
      invalidate(keys.settings());
    } catch (caught) {
      // Under the field; a key saved before stays in use (the message says so).
      setKeyError((current) => ({ ...current, [secret]: errorShape(caught).message }));
    } finally {
      setCheckingKey(null);
    }
  };

  const makePlan = async (refreshed = false) => {
    setBusy(true);
    setFailure(null);
    try {
      const value = await api("POST /api/sites/:siteId/editor/plan", { params: { siteId }, body: planRequest(draft, accountHere) });
      setPlan({ value, at: Date.now(), refreshed });
      return value;
    } catch (caught) {
      setFailure({
        // i18n: Error in the dialog “Host the editor online” when the plan (what will be created, and its cost) couldn't be made; the reason follows.
        title: intl.formatMessage({ id: "tfgud80o", defaultMessage: "Couldn’t make the plan" }),
        error: caught,
      });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!plan || plan.value.problems.length > 0) return;
    // A plan is good for fifteen minutes: an older one is made again and read again.
    if (planIsStale(plan.at)) {
      await makePlan(true);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const started = await api("POST /api/sites/:siteId/editor", { params: { siteId }, body: { plan: plan.value.id, confirm: true } });
      setCreated(started);
      setStep("creating");
    } catch (caught) {
      setFailure({
        // i18n: Error in the dialog “Host the editor online” when creating the hosted editor (the app) couldn't start; the reason follows.
        title: intl.formatMessage({ id: "sdyhksc7", defaultMessage: "Couldn’t start creating the editor" }),
        error: caught,
      });
    } finally {
      setBusy(false);
    }
  };

  // The job finishing moves the flow on: files and steps still to run, or done.
  useEffect(() => {
    if (step !== "creating" || !job || job.state === "running") return;
    if (job.state === "error") {
      setStep("failed");
      invalidate(keys.editor(siteId));
      return;
    }
    void onStatus().then((next) => setStep(next?.pending ? "pending" : "done"));
  }, [job?.state, step]);

  const check = async () => {
    setBusy(true);
    setFailure(null);
    setNotYet(null);
    try {
      const next = await api("POST /api/sites/:siteId/editor/check", { params: { siteId } });
      invalidate(keys.editor(siteId));
      if (!next.pending && next.record?.handedOver) setStep("done");
      else {
        const answering = next.record?.addresses.editor;
        setNotYet(
          answering
            ? /* i18n: In the dialog “Host the editor online” after “I’ve done these — check”, when the hosted editor doesn't answer yet. {address} is its address (cms.example.com). */ intl.formatMessage(
                { id: "ddne3euk", defaultMessage: "{address} isn’t answering yet. Check the steps, give it a minute, then check again." },
                { address: answering },
              )
            : /* i18n: In the dialog “Host the editor online” after “I’ve done these — check”, when the hosted editor (the app) doesn't answer yet. */ intl.formatMessage({
                id: "yk2bi8zy",
                defaultMessage: "The editor isn’t answering yet. Check the steps, give it a minute, then check again.",
              }),
        );
      }
    } catch (caught) {
      setFailure({
        // i18n: Error in the dialog “Host the editor online” when checking whether the hosted editor answers failed; the reason follows. The editor is the app.
        title: intl.formatMessage({ id: "qi2to8os", defaultMessage: "Couldn’t check the editor" }),
        error: caught,
      });
    } finally {
      setBusy(false);
    }
  };

  const next = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || !host) return;
    setFailure(null);
    if (step === "where") {
      if (host.credentials.length > 0) {
        setStep("connect");
        return;
      }
      // No key to connect: still ask what the host offers (it creates nothing).
      setBusy(true);
      try {
        if (!accountHere) await inspect();
        setStep("choices");
      } catch (caught) {
        setFailure({
          // i18n: Error in the dialog “Host the editor online” when the host couldn't be asked about its places and choices; the reason follows. {host} is the host's name.
          title: intl.formatMessage({ id: "q5k2acwd", defaultMessage: "Couldn’t ask {host} what it offers" }, { host: host.name }),
          error: caught,
        });
      } finally {
        setBusy(false);
      }
      return;
    }
    if (step === "connect") {
      if (!accountHere || blockingGaps(accountHere).length > 0) return;
      setStep("choices");
      return;
    }
    if (step === "choices") {
      setShowProblems(true);
      if (Object.keys(choiceProblems(draft, accountHere)).length > 0) return;
      setDraft((current) => ({ ...current, account: chosenAccount(current, accountHere) }));
      setStep("handover");
      return;
    }
    if (step === "handover") {
      setPlan(null);
      setStep("review");
      await makePlan();
      return;
    }
    if (step === "review") await create();
  };

  const back = () => {
    setFailure(null);
    setStep(previousStep(step, host));
  };

  const managed = host?.kind === "managed";
  const pending = status?.pending ?? (plan ? { steps: plan.value.steps, files: plan.value.files } : null);
  const address = plan?.value.addresses.editor ?? status?.record?.addresses.editor ?? null;
  const titles: Record<FlowStep, string> = {
    // i18n: Title of the dialog's first step: choose where the editor runs. Glossary term “Host the editor online”.
    where: intl.formatMessage({ id: "y7zeswfy", defaultMessage: "Host the editor online" }),
    connect: host
      ? /* i18n: Title of the dialog “Host the editor online”, step Connect: give the host an access key. {host} is its name (Fly.io, Google Cloud…). */ intl.formatMessage({ id: "a99t2yqb", defaultMessage: "Connect {host}" }, { host: host.name })
      : /* i18n: Title of the dialog “Host the editor online”, step Connect, when the chosen host isn't offered any more. */ intl.formatMessage({ id: "px6kxdmh", defaultMessage: "Connect the host" }),
    // i18n: Title of the dialog “Host the editor online”, step 3: the hosted editor's address and the host's choices.
    choices: intl.formatMessage({ id: "s9kwcp1t", defaultMessage: "Its address and choices" }),
    // i18n: Title of the dialog “Host the editor online”, step 4: what the new hosted editor gets from this site.
    handover: intl.formatMessage({ id: "jkhx5m22", defaultMessage: "What it will be handed" }),
    // i18n: Title of the dialog “Host the editor online”, last step: read what will be created, and its cost, before saying yes. Plan: the steps it will take, not a paid plan.
    review: intl.formatMessage({ id: "f9sww7qt", defaultMessage: "Check the plan" }),
    creating: managed
      ? /* i18n: Title of the dialog “Host the editor online” while the host creates the editor. */ intl.formatMessage({ id: "qewo070r", defaultMessage: "Putting the editor online…" })
      : /* i18n: Title of the dialog “Host the editor online” while the files to run the editor on the person's own computer are made. */ intl.formatMessage({ id: "dqk1jfqn", defaultMessage: "Getting it ready…" }),
    pending: managed
      ? /* i18n: Title of the dialog “Host the editor online” when the editor is created but the person has steps to do themselves. */ intl.formatMessage({ id: "t6870dti", defaultMessage: "A few steps by hand" })
      : /* i18n: Title of the dialog “Host the editor online” when the files are ready to start the editor on the person's own computer. */ intl.formatMessage({ id: "ux3lwxo7", defaultMessage: "Start it on your computer" }),
    // i18n: Title of the dialog “Host the editor online” once the hosted editor (the app) answers.
    done: intl.formatMessage({ id: "zw9ewgb0", defaultMessage: "The editor is online" }),
    // i18n: Title of the dialog “Host the editor online” when putting the editor online failed.
    failed: intl.formatMessage({ id: "y8874f7c", defaultMessage: "Couldn’t put the editor online" }),
  };

  let content: ReactNode;
  if (!hosts.data) {
    content =
      hosts.status === "error" ? (
        <ErrorState
          compact
          // i18n: Error in the dialog “Host the editor online” when the list of hosts couldn't be read; the reason follows.
          title={intl.formatMessage({ id: "lh32tnv4", defaultMessage: "Couldn’t load the places the editor can run" })}
          error={hosts.error}
          onRetry={() => void hosts.refetch()}
        />
      ) : (
        <Skeleton lines={5} />
      );
  } else if (step === "where") {
    content = <WhereStep hosts={hosts.data.hosts} absent={hosts.data.absent} value={draft.host} onPick={(id) => update({ host: id })} />;
  } else if (!host) {
    content = (
      <ErrorState
        compact
        // i18n: In the dialog “Host the editor online” when the host chosen in step 1 has gone from the list.
        title={intl.formatMessage({ id: "zgqw8kj4", defaultMessage: "That host isn’t offered any more" })}
        // i18n: Under “That host isn’t offered any more”.
        message={intl.formatMessage({ id: "jak1vgel", defaultMessage: "Go back and choose another." })}
      />
    );
  } else if (step === "connect") {
    content = (
      <>
        <p className="deploy-setup__lede">
          {/* i18n: Step Connect of the dialog “Host the editor online”, above the key fields. {host} is the host's name (Fly.io, Google Cloud…). The editor is the app. */ intl.formatMessage(
            { id: "s4x3w5es", defaultMessage: "{host} needs an access key so this app can see what your account can do — and, once you say yes, create the editor there." },
            { host: host.name },
          )}
        </p>
        {host.credentials.map((credential, index) => (
          <CredentialBlock
            key={credential.secret}
            host={host}
            index={index}
            credential={credential}
            value={keyInput[credential.secret] ?? ""}
            error={keyError[credential.secret] ?? null}
            busy={checkingKey === credential.secret}
            onChange={(value) => setKeyInput((current) => ({ ...current, [credential.secret]: value }))}
            onCheck={() => void checkKey(credential.secret)}
          />
        ))}
        {!keysReady(host) ? null : !accountHere ? (
          busy ? (
            <p className="host-text" role="status">
              {/* i18n: In the dialog “Host the editor online”, step Connect, while the key is checked. {host} is the host's name (Fly.io, Google Cloud…). */ intl.formatMessage(
                { id: "aukv94ow", defaultMessage: "Checking what the key can do on {host}…" },
                { host: host.name },
              )}
            </p>
          ) : null
        ) : (
          <>
            {blockingGaps(accountHere).length === 0 ? (
              <p className="deploy-key__stored" role="status">
                <Icon name="check" />
                <span>
                  {/* i18n: In the dialog “Host the editor online”, step Connect, once the key checks out. {host} is the host's name (Fly.io, Google Cloud…). The editor is the app. */ intl.formatMessage(
                    { id: "cxa15agg", defaultMessage: "The key can create the editor on {host}." },
                    { host: host.name },
                  )}
                </span>
              </p>
            ) : null}
            {reachLines(host, accountHere).length > 0 ? (
              <ul className="host-reach" aria-label={/* i18n: Screen reader name of the list of the host's accounts and domains a checked key can use. */ intl.formatMessage({ id: "n50n899c", defaultMessage: "What the keys can reach" })}>
                {reachLines(host, accountHere).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
            <Gaps account={accountHere} />
          </>
        )}
      </>
    );
  } else if (step === "choices") {
    content = <ChoicesStep host={host} account={accountHere} draft={draft} update={update} showProblems={showProblems} />;
  } else if (step === "handover") {
    content = <HandoverStep siteId={siteId} draft={draft} update={update} />;
  } else if (step === "review") {
    content = plan ? <ReviewStep plan={plan.value} host={host} account={accountHere} options={draft.options} refreshed={plan.refreshed} /> : busy ? <Skeleton lines={8} /> : null;
  } else if (step === "creating") {
    content = (
      <>
        <EditorProgress job={job} managed={managed} />
        <p className="host-text">
          {/* i18n: Under the progress while the editor is put online. Online is the screen's name. */ intl.formatMessage({ id: "l6lt7szd", defaultMessage: "You can close this. It keeps going, and the Online screen shows how it’s getting on." })}
        </p>
      </>
    );
  } else if (step === "pending") {
    content = (
      <>
        <p className="deploy-setup__lede">
          {managed
            ? /* i18n: In the dialog “Host the editor online” when the host has created the editor but steps are left for the person. {host} is the host's name (Fly.io, Google Cloud…). */ intl.formatMessage(
                { id: "w66wc2u3", defaultMessage: "It’s created on {host}. A few things are left for you to do." },
                { host: host.name },
              )
            : /* i18n: In the dialog “Host the editor online” when the files to run the editor on the person's own computer are ready. */ intl.formatMessage({
                id: "c4rirddg",
                defaultMessage: "Everything is ready. Start the editor on your computer with these files and steps.",
              })}
        </p>
        {pending?.steps.length ? <StepsList steps={pending.steps} /> : null}
        {pending?.files.length ? <FilesList files={pending.files} /> : null}
        {notYet ? (
          <p className="host-gap" role="status">
            <ProofMark kind="stet" />
            <span>{notYet}</span>
          </p>
        ) : null}
      </>
    );
  } else if (step === "done") {
    content = (
      <div className="deploy-done">
        {address ? (
          <div className="deploy-address">
            <p className="g-eyebrow">{/* i18n: Small heading over the new hosted editor's address once it is online. */ intl.formatMessage({ id: "zsmu1i5r", defaultMessage: "The editor’s address" })}</p>
            <a className={cx("deploy-address__link", address.length > 30 && "deploy-address__link--long")} href={`https://${address}`} target="_blank" rel="noopener noreferrer">
              {address}
            </a>
          </div>
        ) : null}
        <p className="host-text">
          {/* i18n: In the dialog “Host the editor online” once the editor is online, before the button “Open first run” (the hosted editor's one-time setup page). Owner is a role. */ intl.formatMessage({
            id: "q14qlgmu",
            defaultMessage: "Open first run to create the owner’s account and connect the repository with the editor’s own key. The link works once.",
          })}
        </p>
        <p className="deploy-setup__note">
          <Icon name="check" />
          <span>
            {/* i18n: In the dialog “Host the editor online” once the editor is online. The site's settings are its settings file (Site settings); Proof is the screen of changes waiting to be published. */ intl.formatMessage({
              id: "w39ssgse",
              defaultMessage: "The site’s settings now note the editor’s address. That change shows in Proof, to publish like any other.",
            })}
          </span>
        </p>
      </div>
    );
  } else if (step === "failed" && job?.state === "error") {
    content = (
      <EditorJobFailure
        job={job}
        // i18n: Heading of the failure in the dialog “Host the editor online” when putting the editor online failed; the host's reason follows.
        title={intl.formatMessage({ id: "jjui6e0u", defaultMessage: "Couldn’t put the editor online" })}
        madeSoFar
      />
    );
  }

  const label = stepLabel(step, host);
  const footer =
    step === "done" ? (
      <>
        <Button variant="secondary" onClick={close}>
          {/* i18n: Button that closes the dialog “Host the editor online” once the editor is online. Short. */ intl.formatMessage({ id: "sq8vih6o", defaultMessage: "Done" })}
        </Button>
        {status?.record?.setup !== "done" ? (
          <Button variant="primary" icon="external" onClick={() => openFirstRun(siteId)} data-autofocus>
            {/* i18n: Button that opens the hosted editor's first run (its one-time setup page) in a new tab. Glossary term “First run”. Keep it short. */ intl.formatMessage({ id: "u1bk4oko", defaultMessage: "Open first run" })}
          </Button>
        ) : null}
      </>
    ) : step === "creating" ? (
      <Button variant="secondary" onClick={close}>
        {/* i18n: Button in the dialog “Host the editor online” while the editor is put online: closes the dialog, and the work goes on. Keep it short. */ intl.formatMessage({ id: "rkrmnzqw", defaultMessage: "Keep going in the background" })}
      </Button>
    ) : step === "pending" ? (
      <>
        <Button variant="secondary" onClick={close}>
          {/* i18n: Button in the dialog “Host the editor online” that closes it, leaving the steps by hand for later (the Online screen keeps them). Short. */ intl.formatMessage({ id: "y67tuh7t", defaultMessage: "Later" })}
        </Button>
        <Button
          variant="primary"
          busy={busy}
          // i18n: The button “I’ve done these — check” while it checks that the hosted editor answers. Short.
          busyLabel={intl.formatMessage({ id: "kykyqsf3", defaultMessage: "Checking…" })}
          onClick={() => void check()}
        >
          {managed
            ? /* i18n: Button in the dialog “Host the editor online”, after the steps by hand: checks that the hosted editor answers. Keep it short. */ intl.formatMessage({ id: "ol9qmgfp", defaultMessage: "I’ve done these — check" })
            : /* i18n: Button in the dialog “Host the editor online”, after the steps to start the editor on the person's own computer: checks that it answers. Keep it short. */ intl.formatMessage({ id: "v40sjrqu", defaultMessage: "I’ve started it — check" })}
        </Button>
      </>
    ) : step === "failed" ? (
      <Button variant="primary" onClick={close}>
        {/* i18n: Button that closes the dialog “Host the editor online” after it failed. Short. */ intl.formatMessage({ id: "rzyo1qmt", defaultMessage: "Close" })}
      </Button>
    ) : (
      <>
        {step === "where" ? (
          <Button variant="secondary" onClick={close}>
            {/* i18n: Button on the first step of the dialog “Host the editor online”: closes it. Short. */ intl.formatMessage({ id: "i5u5j32g", defaultMessage: "Not now" })}
          </Button>
        ) : (
          <Button variant="secondary" onClick={back} disabled={busy}>
            {/* i18n: Button in the dialog “Host the editor online”: goes to the step before. Short. */ intl.formatMessage({ id: "bhusr6u2", defaultMessage: "Back" })}
          </Button>
        )}
        <Button
          variant="primary"
          type="submit"
          form={FORM_ID}
          busy={busy && step !== "connect"}
          busyLabel={
            step === "review"
              ? plan
                ? /* i18n: The button “Create the editor” (or “Get the files”) while creating starts. Short. */ intl.formatMessage({ id: "xshljx94", defaultMessage: "Starting…" })
                : /* i18n: The main button in the step “Check the plan” while the plan (what will be created, and its cost) is made. Short. */ intl.formatMessage({ id: "khpy01kf", defaultMessage: "Making the plan…" })
              : /* i18n: The Continue button in the dialog “Host the editor online” while it checks with the host. Short. */ intl.formatMessage({ id: "qjv8fabk", defaultMessage: "Checking…" })
          }
          disabled={
            !hosts.data ||
            !host ||
            (step === "connect" && (!accountHere || blockingGaps(accountHere).length > 0 || !keysReady(host))) ||
            (step === "review" && (!plan || plan.value.problems.length > 0))
          }
        >
          {step === "review"
            ? host?.kind === "self-run"
              ? /* i18n: Main button in the step “Check the plan” for an editor the person runs on their own computer: makes its files. Short. */ intl.formatMessage({ id: "exqkmw0v", defaultMessage: "Get the files" })
              : /* i18n: Main button in the step “Check the plan”: creates the hosted editor on the host. The editor is the app. Short. */ intl.formatMessage({ id: "smgmbx2u", defaultMessage: "Create the editor" })
            : step === "handover"
              ? /* i18n: Main button in the step “What it will be handed”: goes on to “Check the plan”. Short. */ intl.formatMessage({ id: "z91yjjnq", defaultMessage: "See the plan" })
              : /* i18n: Main button in the dialog “Host the editor online”: goes to the next step. Short. */ intl.formatMessage({ id: "dq2bzw25", defaultMessage: "Continue" })}
        </Button>
      </>
    );

  return (
    <Dialog open={open} onClose={close} title={titles[step]} size="lg" footer={footer} dismissible={!busy}>
      <form id={FORM_ID} className="deploy-setup" onSubmit={(event) => void next(event)} noValidate>
        {label ? <p className="g-eyebrow deploy-setup__eyebrow">{label}</p> : null}
        <div ref={body} className="host-flow" tabIndex={-1}>
          {content}
          {failure ? (
            <ErrorState
              compact
              title={failure.title}
              error={failure.error}
              onRetry={step === "review" ? () => void makePlan() : undefined}
              // i18n: Button under an error in the step “Check the plan”: tries to make the plan (what will be created, and its cost) again. Keep it short.
              retryLabel={intl.formatMessage({ id: "bub49k1w", defaultMessage: "Make the plan again" })}
            />
          ) : null}
          {step === "review" && plan && plan.value.problems.length === 0 ? (
            <p className="host-confirm-line">{/* i18n: At the end of the step “Check the plan”, before the button that creates the editor. */ intl.formatMessage({ id: "awp7sten", defaultMessage: "Nothing has been created yet." })}</p>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
