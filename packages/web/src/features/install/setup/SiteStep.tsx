/**
 * First run, step 2: connect the install's one site — a repository that
 * already holds it, or a starter sent to an empty one — reached with the
 * editor's own key (recommended) or an access token from the code host.
 * Follows the connect job through a reload: the server keeps its state.
 */
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import type { DeployKeyInfo, SetupStatus, SiteAccessCheck } from "@galley/core/install/types";
import type { Job } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { looksLikeRepository } from "@/lib/hosted";
import { useQuery } from "@/lib/query";
import { useSites } from "@/lib/stores/sites";
import { keys } from "@/lib/sync";
import { Badge, Button, ErrorState, Field, Icon, Input, ProofMark, Select, Skeleton, cx } from "@/ui";
import { connectRequest, describeCheck, emptySiteDraft, siteDraftProblem, type SiteDraft } from "../logic";
import { JobProgress, KeySteps, Problem } from "../parts";
import { useFollowJob } from "../transport";
import { StepHead, type StepProps } from "./head";

/** The form, minus the access token, kept for this tab so a reload (or "Check again") still knows it. */
const SAVED = "galley.setup.site";

function loadDraft(status: SetupStatus): SiteDraft {
  // The folder comes with the repository: a site the server already knows in a folder is connected in that folder.
  const fromServer: Partial<SiteDraft> = status.site.repository
    ? { repository: status.site.repository, folder: status.site.folder ?? "", ...(status.site.access !== "none" ? { access: status.site.access } : {}) }
    : {};
  try {
    const raw = sessionStorage.getItem(SAVED);
    const saved = raw ? (JSON.parse(raw) as Partial<SiteDraft>) : {};
    // What the server knows wins over what this tab remembered.
    return { ...emptySiteDraft(), ...saved, ...fromServer };
  } catch {
    return { ...emptySiteDraft(), ...fromServer };
  }
}

function Choice<T extends string>({ name, value, current, title, text, badge, onChange }: { name: string; value: T; current: T; title: string; text: string; badge?: string; onChange: (value: T) => void }) {
  return (
    <label className={cx("deploy-choice", current === value && "deploy-choice--on")}>
      <input type="radio" name={name} value={value} checked={current === value} onChange={() => onChange(value)} />
      <span className="deploy-choice__body">
        <span className="deploy-choice__title">
          {title}
          {badge ? (
            <Badge tone="accent" mark={null}>
              {badge}
            </Badge>
          ) : null}
        </span>
        <span className="deploy-choice__text">{text}</span>
      </span>
    </label>
  );
}

function useDeployKey(enabled: boolean, known: DeployKeyInfo | null): { key: DeployKeyInfo | null; error: unknown; retry: () => void } {
  const [key, setKey] = useState<DeployKeyInfo | null>(known);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || key) return;
    let current = true;
    setError(null);
    api("POST /api/setup/deploy-key", { body: {} })
      .then((made) => current && setKey(made))
      .catch((caught: unknown) => current && setError(caught));
    return () => {
      current = false;
    };
  }, [enabled, key, attempt]);
  return { key, error, retry: () => setAttempt((n) => n + 1) };
}

function CheckLine({ check, draft }: { check: SiteAccessCheck; draft: SiteDraft }) {
  const said = describeCheck(check, draft.source, draft.access);
  return (
    <p className={`setup__check setup__check--${said.tone}`} role="status">
      {said.tone === "success" ? <Icon name="check" /> : <ProofMark kind="bang" />}
      <span>{said.text}</span>
    </p>
  );
}

/** The connect job, live. When it ends, the server's own status says what's next. */
function Connecting({ job, onEnded }: { job: Job | null; onEnded: () => void }) {
  const intl = useIntl();
  const live = useFollowJob(job, onEnded);
  useEffect(() => {
    if (live && live.state !== "running") onEnded();
  }, [live?.state]);
  return <JobProgress job={live} title={live?.label ?? /* i18n: Title over the progress bar while first run connects the site, before the server names the job. */ intl.formatMessage({ id: "s1rtfu1m", defaultMessage: "Connecting the site…" })} />;
}

export function SiteStep({ status, onStatus, heading }: StepProps) {
  const intl = useIntl();
  const [draft, setDraft] = useState<SiteDraft>(() => loadDraft(status));
  // Kept apart from the draft: an access token is never written to storage.
  const [token, setToken] = useState("");
  const [editing, setEditing] = useState(status.site.state === "none");
  const [check, setCheck] = useState<SiteAccessCheck | null>(null);
  const [busy, setBusy] = useState<"check" | "connect" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const starters = useQuery(keys.starters(), () => api("GET /api/starters"), { enabled: draft.source === "starter" });
  const deployKey = useDeployKey(draft.access === "deploy-key" && (editing || status.site.state === "waiting"), status.site.deployKey);
  const fixed = status.fixed.includes("site");

  useEffect(() => {
    try {
      sessionStorage.setItem(SAVED, JSON.stringify(draft));
    } catch {
      // Not remembered across reloads; the server still knows the repository.
    }
  }, [draft]);

  useEffect(() => {
    const first = starters.data?.[0];
    if (draft.source === "starter" && first && !starters.data?.some((starter) => starter.id === draft.starter)) setDraft((current) => ({ ...current, starter: first.id, look: null }));
  }, [starters.data, draft.source, draft.starter]);

  const update = (patch: Partial<SiteDraft>) => {
    setProblem(null);
    setCheck(null);
    setDraft((current) => ({ ...current, ...patch }));
  };

  const refresh = async () => {
    try {
      const next = await api("GET /api/setup");
      if (next.site.state === "connected") void useSites.getState().load();
      setEditing(next.site.state === "none");
      onStatus(next);
    } catch (caught) {
      setProblem(errorShape(caught).message);
    }
  };

  const runCheck = async (): Promise<SiteAccessCheck | null> => {
    const issue = siteDraftProblem(draft, token, looksLikeRepository);
    if (issue) {
      setProblem(issue);
      return null;
    }
    setProblem(null);
    const result = await api("POST /api/setup/site/check", { body: connectRequest(draft, token) });
    setCheck(result);
    return result;
  };

  const doCheck = async () => {
    setBusy("check");
    try {
      await runCheck();
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(null);
    }
  };

  const connect = async (event?: FormEvent) => {
    event?.preventDefault();
    const issue = siteDraftProblem(draft, token, looksLikeRepository);
    if (issue) {
      setProblem(issue);
      return;
    }
    setBusy("connect");
    setProblem(null);
    try {
      const job = await api("POST /api/setup/site", { body: connectRequest(draft, token) });
      setToken("");
      setEditing(false);
      onStatus({ ...status, site: { ...status.site, state: "connecting", repository: draft.repository.trim(), access: draft.access, job, problem: null } });
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(null);
    }
  };

  /** Waiting for the key: check, and connect as soon as the repository answers. */
  const checkAgain = async () => {
    setBusy("check");
    try {
      const result = await runCheck();
      if (result && describeCheck(result, draft.source, draft.access).canConnect) {
        setBusy(null);
        await connect();
        return;
      }
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(null);
    }
  };

  const starter = useMemo(() => starters.data?.find((candidate) => candidate.id === draft.starter) ?? null, [starters.data, draft.starter]);

  if (status.site.state === "connecting") {
    return (
      <div className="wizard-form">
        <StepHead
          heading={heading}
          // i18n: Heading of first run while the site is connected.
          title={intl.formatMessage({ id: "y0uztl6t", defaultMessage: "Connecting the site…" })}
          lede={
            draft.source === "starter"
              ? /* i18n: Under “Connecting the site…” when the site starts from a starter (a ready-made site) sent to an empty repository. */ intl.formatMessage({
                  id: "ur38jlhh",
                  defaultMessage: "The starter is copied, recorded as the site’s first version and sent to the repository. This can take a minute.",
                })
              : /* i18n: Under “Connecting the site…” when the site is copied from a repository that already holds it. */ intl.formatMessage({
                  id: "sn14or4k",
                  defaultMessage: "The site is copied from the repository to this editor. A large site can take a few minutes.",
                })
          }
        />
        <Connecting job={status.site.job} onEnded={() => void refresh()} />
      </div>
    );
  }

  if (status.site.state === "waiting" && !editing) {
    return (
      <div className="wizard-form">
        <StepHead
          heading={heading}
          // i18n: Heading of first run while the repository hasn't yet accepted this editor's key (an SSH key the editor made).
          title={intl.formatMessage({ id: "y7ncg4mm", defaultMessage: "Waiting for the key." })}
          // i18n: Under “Waiting for the key.” in first run. Check again is the button below.
          lede={intl.formatMessage({ id: "gr0wd5ag", defaultMessage: "The repository hasn’t accepted this editor’s key yet. Add it with write access, then check again — nothing else needs doing here." })}
        />
        <p className="install-note">
          {status.site.folder
            ? intl.formatMessage(
                /* i18n: First run, Waiting for the key: the repository being connected, and the folder in it that holds the
                   site. {repository} is its address and {folder} the folder's path, each shown in code type between
                   <mono> and </mono>. */
                { id: "n7zj1nyq", defaultMessage: "Repository: <mono>{repository}</mono> · the site is its folder <mono>{folder}</mono>" },
                { repository: status.site.repository ?? "", folder: status.site.folder, mono: (chunks) => <span className="g-mono">{chunks}</span> },
              )
            : intl.formatMessage(
                // i18n: First run, Waiting for the key: the repository being connected. {repository} is its address, shown in code type between <mono> and </mono>.
                { id: "sb6li69o", defaultMessage: "Repository: <mono>{repository}</mono>" },
                { repository: status.site.repository ?? "", mono: (chunks) => <span className="g-mono">{chunks}</span> },
              )}
        </p>
        {deployKey.key ? (
          <KeySteps info={deployKey.key} repository={status.site.repository ?? draft.repository} />
        ) : deployKey.error ? (
          <ErrorState compact title={/* i18n: Error title in first run when this editor's key couldn't be shown. */ intl.formatMessage({ id: "jne23hem", defaultMessage: "Couldn’t show the key" })} error={deployKey.error} onRetry={deployKey.retry} />
        ) : (
          <Skeleton height={96} />
        )}
        {check ? <CheckLine check={check} draft={draft} /> : null}
        {problem ? <Problem>{problem}</Problem> : null}
        <div className="wizard-actions">
          {fixed ? null : (
            <Button type="button" variant="quiet" onClick={() => setEditing(true)}>
              {/* i18n: Button in first run's Waiting for the key: back to the form, to connect another repository. Keep it short. */ intl.formatMessage({ id: "snfxai76", defaultMessage: "Change the repository" })}
            </Button>
          )}
          <span className="g-toolbar__spacer" />
          <Button
            variant="primary"
            busy={busy !== null}
            busyLabel={
              busy === "connect"
                ? /* i18n: The Check again button's label while the site connects. Short. */ intl.formatMessage({ id: "nwp6ca5k", defaultMessage: "Connecting…" })
                : /* i18n: The Check again button's label while the repository is checked. Short. */ intl.formatMessage({ id: "cvkgegb8", defaultMessage: "Checking…" })
            }
            onClick={() => void checkAgain()}
          >
            {/* i18n: Button in first run's Waiting for the key: checks the repository again, and connects it if the key now works. Short. */ intl.formatMessage({ id: "jy5llwtf", defaultMessage: "Check again" })}
          </Button>
        </div>
      </div>
    );
  }

  if (status.site.state === "failed" && !editing) {
    return (
      <div className="wizard-form">
        <StepHead
          heading={heading}
          // i18n: Heading of first run when connecting the site failed.
          title={intl.formatMessage({ id: "mfg0k057", defaultMessage: "Couldn’t connect the site." })}
          lede={status.site.problem ?? /* i18n: Under “Couldn’t connect the site.” when the server didn't say why. */ intl.formatMessage({ id: "l5ceafuc", defaultMessage: "The repository couldn’t be copied to this editor." })}
        />
        {status.site.job?.output ? (
          <details className="app-details">
            <summary>{/* i18n: Disclosure under an error with the raw output, for developers. Glossary term. */ intl.formatMessage({ id: "o9ybnxyl", defaultMessage: "Technical details" })}</summary>
            <pre className="app-error__detail">{status.site.job.output}</pre>
          </details>
        ) : null}
        <p className="install-note">{/* i18n: First run, under Couldn't connect the site. */ intl.formatMessage({ id: "k7enj49n", defaultMessage: "Check the address and how the editor reaches the repository, then try again." })}</p>
        <div className="wizard-actions">
          <span className="g-toolbar__spacer" />
          <Button variant="primary" onClick={() => setEditing(true)} data-autofocus>
            {/* i18n: Button in first run after connecting the site failed: back to the form. Short. */ intl.formatMessage({ id: "bsa18lfv", defaultMessage: "Try again" })}
          </Button>
        </div>
      </div>
    );
  }

  if (fixed) {
    return (
      <div className="wizard-form">
        <StepHead
          heading={heading}
          // i18n: Heading of first run's second step: connecting the site's repository.
          title={intl.formatMessage({ id: "lwx6omlo", defaultMessage: "Connect the site." })}
          // i18n: Under “Connect the site.” when whoever runs the server set the repository when starting it.
          lede={intl.formatMessage({ id: "zzyzj72f", defaultMessage: "Whoever runs the server set which repository this editor works on, so it’s connected from there." })}
        />
        <p className="install-note">
          {status.site.repository
            ? intl.formatMessage(
                // i18n: First run, when the server set the repository: its address. {repository} is the address, shown in code type between <mono> and </mono>.
                { id: "goc0ethh", defaultMessage: "Repository: <mono>{repository}</mono>" },
                { repository: status.site.repository, mono: (chunks) => <span className="g-mono">{chunks}</span> },
              )
            : intl.formatMessage(
                // i18n: First run, when the server is to set the repository but hasn't yet. The words between <mono> and </mono> show in code type, where an address would be.
                { id: "dz86jiqu", defaultMessage: "Repository: <mono>not set yet</mono>" },
                { mono: (chunks) => <span className="g-mono">{chunks}</span> },
              )}
        </p>
        <div className="wizard-actions">
          <span className="g-toolbar__spacer" />
          <Button variant="primary" onClick={() => void refresh()}>
            {/* i18n: Button in first run that asks the server again whether the repository it set is connected. Short. */ intl.formatMessage({ id: "etbw21g6", defaultMessage: "Check again" })}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form className="wizard-form" onSubmit={(event) => void connect(event)} noValidate>
      <StepHead
        heading={heading}
        // i18n: Heading of first run's second step: connecting the site's repository.
        title={intl.formatMessage({ id: "rw5ekjxo", defaultMessage: "Connect the site." })}
        // i18n: Under “Connect the site.” in first run. The code host is GitHub, GitLab or the like.
        lede={intl.formatMessage({ id: "big83iq5", defaultMessage: "This editor works on one site, kept in a repository on your code host. Each publish sends a new version there." })}
      />
      <fieldset className="deploy-choices">
        <legend className="g-sr">{/* i18n: Screen reader name of the first choice in Connect the site: an existing site, or a starter. */ intl.formatMessage({ id: "irc3z4i3", defaultMessage: "Where the site comes from" })}</legend>
        <Choice
          name="setup-source"
          value="existing"
          current={draft.source}
          // i18n: Choice in first run's Connect the site: connect a repository that has the site in it.
          title={intl.formatMessage({ id: "pqpdq36i", defaultMessage: "A repository that already holds the site" })}
          // i18n: Under the choice “A repository that already holds the site”.
          text={intl.formatMessage({ id: "amytg402", defaultMessage: "The editor copies the site from it and opens it." })}
          onChange={(source) => update({ source })}
        />
        <Choice
          name="setup-source"
          value="starter"
          current={draft.source}
          // i18n: Choice in first run's Connect the site: begin with a starter (a ready-made site). Also quoted in an error, so keep the two the same.
          title={intl.formatMessage({ id: "sm1ow57u", defaultMessage: "Start from a starter" })}
          // i18n: Under the choice “Start from a starter”.
          text={intl.formatMessage({ id: "k1mvtnks", defaultMessage: "A complete sample site, sent to an empty repository as its first version." })}
          onChange={(source) => update({ source })}
        />
      </fieldset>

      {draft.source === "starter" ? (
        starters.loading ? (
          <Skeleton height={72} />
        ) : !starters.data ? (
          <ErrorState compact title={/* i18n: Error title in first run when the starters (ready-made sites) couldn't be listed. */ intl.formatMessage({ id: "u86mpnsx", defaultMessage: "Couldn’t list the starters" })} error={starters.error} onRetry={() => void starters.refetch()} />
        ) : (
          <>
            <fieldset className="app-fieldset wizard-starters">
              <legend className="g-label">{/* i18n: Label over the list of starters (ready-made sites) in first run. Short. */ intl.formatMessage({ id: "swq5qnby", defaultMessage: "Starter" })}</legend>
              {starters.data.map((candidate) => (
                <label key={candidate.id} className={cx("app-model wizard-starter", draft.starter === candidate.id && "app-model--checked")}>
                  <input type="radio" name="setup-starter" className="app-model__radio" checked={draft.starter === candidate.id} onChange={() => update({ starter: candidate.id, look: null })} />
                  <span className="app-model__text">
                    <span className="app-model__name">{candidate.name}</span>
                    <span className="app-model__blurb">{candidate.description}</span>
                  </span>
                  {candidate.previewUrl ? <img className="wizard-starter__image" src={candidate.previewUrl} alt="" /> : <span className="g-tag">{candidate.framework}</span>}
                </label>
              ))}
            </fieldset>
            <div className="app-form-row">
              <Field
                // i18n: First run, Start from a starter: label of the field for the new site's name.
                label={intl.formatMessage({ id: "lpftt4bl", defaultMessage: "Site name" })}
                // i18n: Hint under Site name in first run.
                hint={intl.formatMessage({ id: "zkltphe5", defaultMessage: "Optional. Shown in the editor; you can change it later" })}
              >
                <Input value={draft.name} onChange={(event) => update({ name: event.target.value })} maxLength={100} autoComplete="organization" />
              </Field>
              {starter?.looks && starter.looks.length > 1 ? (
                <Field label={/* i18n: First run, Start from a starter: label of the menu of the starter's looks (visual designs). Glossary term. Short. */ intl.formatMessage({ id: "e101occz", defaultMessage: "Look" })}>
                  <Select value={draft.look ?? starter.looks[0]?.id ?? ""} onChange={(look) => update({ look })} options={starter.looks.map((look) => ({ value: look.id, label: look.label }))} />
                </Field>
              ) : null}
            </div>
          </>
        )
      ) : null}

      <Field
        // i18n: First run, Connect the site: label of the field for the repository's address.
        label={intl.formatMessage({ id: "rbc207df", defaultMessage: "Repository address" })}
        hint={
          draft.source === "starter"
            ? /* i18n: Hint under Repository address when starting from a starter, which needs an empty repository. */ intl.formatMessage({ id: "m30p95ig", defaultMessage: "An empty repository — make one on your code host first, with nothing in it" })
            : /* i18n: Hint under Repository address when connecting a repository that holds the site. */ intl.formatMessage({ id: "aovtmoxr", defaultMessage: "Copy it from the repository’s page on your code host" })
        }
      >
        <Input
          mono
          spellCheck={false}
          autoComplete="off"
          value={draft.repository}
          placeholder={/* i18n-ignore: a sample repository address */ "git@github.com:you/site.git"}
          onChange={(event) => update({ repository: event.target.value })}
          data-autofocus
        />
      </Field>

      {draft.source === "existing" ? (
        <Field
          // i18n: First run, Connect the site: label of the field for the folder in the repository that holds the site.
          label={intl.formatMessage({ id: "mn904ytk", defaultMessage: "Folder inside the repository" })}
          // i18n: Hint under Folder inside the repository. apps/site is a sample folder path: keep it as it is.
          hint={intl.formatMessage({ id: "sl1pljth", defaultMessage: "Optional. Only when the site isn’t at the top of the repository — for example apps/site" })}
        >
          <Input
            mono
            spellCheck={false}
            autoComplete="off"
            value={draft.folder}
            // i18n: Placeholder of Folder inside the repository: left empty, the site is at the repository's top level.
            placeholder={intl.formatMessage({ id: "o53t2gad", defaultMessage: "the top of the repository" })}
            onChange={(event) => update({ folder: event.target.value })}
          />
        </Field>
      ) : null}

      <fieldset className="deploy-choices">
        <legend className="g-label">{/* i18n: Label over the two ways the editor can reach the repository, in first run. */ intl.formatMessage({ id: "o6atpk8z", defaultMessage: "How the editor reaches it" })}</legend>
        <Choice
          name="setup-access"
          value="deploy-key"
          current={draft.access}
          // i18n: Choice in first run: the editor reaches the repository with an SSH key it made itself.
          title={intl.formatMessage({ id: "kai09v13", defaultMessage: "This editor’s own key" })}
          // i18n: Badge beside the choice “This editor’s own key”. Short.
          badge={intl.formatMessage({ id: "p0l059w7", defaultMessage: "Recommended" })}
          // i18n: Under the choice “This editor’s own key”.
          text={intl.formatMessage({ id: "jounrqre", defaultMessage: "Add a key this editor made to the repository. It opens that one repository and nothing else." })}
          onChange={(access) => update({ access })}
        />
        <Choice
          name="setup-access"
          value="token"
          current={draft.access}
          // i18n: Choice in first run: the editor reaches the repository with an access token (a key) made on the code host.
          title={intl.formatMessage({ id: "h69p6bu4", defaultMessage: "An access token from your code host" })}
          // i18n: Under the choice “An access token from your code host”.
          text={intl.formatMessage({ id: "a1w3aqj8", defaultMessage: "Paste one you made there. It reaches whatever your code host lets it reach." })}
          onChange={(access) => update({ access })}
        />
      </fieldset>

      {draft.access === "deploy-key" ? (
        deployKey.key ? (
          <KeySteps info={deployKey.key} repository={draft.repository} />
        ) : deployKey.error ? (
          <ErrorState compact title={/* i18n: Error title in first run when this editor's key couldn't be made. */ intl.formatMessage({ id: "tcwphz80", defaultMessage: "Couldn’t make the editor’s key" })} error={deployKey.error} onRetry={deployKey.retry} />
        ) : (
          <Skeleton height={96} />
        )
      ) : (
        <Field
          // i18n: First run, Connect the site: label of the field for the access token (a key made on the code host).
          label={intl.formatMessage({ id: "b5usdycw", defaultMessage: "Access token" })}
          // i18n: Hint under Access token in first run.
          hint={intl.formatMessage({
            id: "aunuedxe",
            defaultMessage: "Made on your code host, with read and write access to this repository. Stored in this editor’s key store on the server — never in the site or its repository — and never shown again.",
          })}
        >
          <Input type="password" mono autoComplete="off" spellCheck={false} value={token} onChange={(event) => (setToken(event.target.value), setCheck(null), setProblem(null))} />
        </Field>
      )}

      {check ? <CheckLine check={check} draft={draft} /> : null}
      {problem ? <Problem>{problem}</Problem> : null}
      <div className="wizard-actions">
        <Button
          type="button"
          variant="secondary"
          busy={busy === "check"}
          // i18n: The Check button's label while the repository is checked. Short.
          busyLabel={intl.formatMessage({ id: "iqk2c80q", defaultMessage: "Checking…" })}
          disabled={busy === "connect"}
          onClick={() => void doCheck()}
        >
          {/* i18n: Button in first run's Connect the site: checks the editor can reach the repository, without connecting it. Short. */ intl.formatMessage({ id: "o891kk81", defaultMessage: "Check" })}
        </Button>
        <span className="g-toolbar__spacer" />
        <Button
          type="submit"
          variant="primary"
          busy={busy === "connect"}
          // i18n: The Connect button's label while the site connects. Short.
          busyLabel={intl.formatMessage({ id: "vh0axw4q", defaultMessage: "Connecting…" })}
          disabled={busy === "check" || (check !== null && !describeCheck(check, draft.source, draft.access).canConnect)}
        >
          {/* i18n: Button in first run's Connect the site: connects the repository and copies the site. Short. */ intl.formatMessage({ id: "gdpk9y01", defaultMessage: "Connect" })}
        </Button>
      </div>
    </form>
  );
}
