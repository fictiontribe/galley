/**
 * /install — a hosted install's own page: where it is, what it runs, the
 * repository it is connected to (and its key), the publishing name, who can
 * sign in, backups, and what is stored where. With accounts, "who can sign
 * in" is People (features/accounts) and each person's own password lives in
 * Your account; a server from before accounts keeps the one shared password
 * and "Sign out everywhere" here, as before.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate } from "react-router-dom";
import { PRODUCT } from "@galley/core/brand";
import type { DeployKeyInfo, InstallInfo, InstallUpdateInfo } from "@galley/core/install/types";
import { useTopBar } from "@/app/chrome";
import { api, errorShape } from "@/lib/api";
import { disconnectEvents } from "@/lib/events";
import { absoluteTime, bytes, relativeTime, saidAsDate } from "@/lib/format";
import { clearQueries, setQueryData, useQuery } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Badge, Button, ConfirmDialog, Dialog, ErrorState, Field, Icon, Input, PageHeader, ProofMark, Skeleton } from "@/ui";
import { accessWords, isFixed, passphraseProblem, passwordProblem, serverPageName } from "./logic";
import { KeySteps, Problem, RestoreFlow } from "./parts";
import { downloadBackup } from "./transport";
import { useAccount } from "@/lib/may";
import { PeopleSection } from "@/features/accounts/People";
import "./install.css";

function Section({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="app-settings__section" id={id} aria-labelledby={`${id}-title`}>
      <header className="app-settings__section-head">
        <h2 className="app-section__title" id={`${id}-title`}>
          {title}
        </h2>
        {description ? <p className="app-settings__section-text">{description}</p> : null}
      </header>
      <div className="app-settings__section-body">{children}</div>
    </section>
  );
}

function SetOnServerNote() {
  const intl = useIntl();
  return <p className="g-hint">{/* i18n: People and server: under a setting that whoever runs the server set when starting it. */ intl.formatMessage({ id: "oy5qcdyf", defaultMessage: "Set by whoever runs the server, so it can’t be changed here." })}</p>;
}

const UPGRADE_CLI_COMMAND = "galley host upgrade";
const UPGRADE_DOCKER_COMMAND = "docker compose pull";

function VersionStatus({ version, update, onChecked }: { version: string; update?: InstallUpdateInfo; onChecked: (update: InstallUpdateInfo) => void }) {
  const intl = useIntl();
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!update || !update.enabled) {
    return <span className="g-mono">{version}</span>;
  }

  const checkNow = async () => {
    setChecking(true);
    setProblem(null);
    try {
      const next = await api("POST /api/install/updates/check");
      onChecked(next);
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setChecking(false);
    }
  };

  const hasUpdate = update.available && Boolean(update.latest);
  const errorText = problem ?? update.error;

  return (
    <div className="install-version">
      <div className="install-version__row">
        <span className="g-mono">{version}</span>
        {hasUpdate && update.latest ? (
          <>
            <Badge tone="info">
              {/* i18n: People and server, beside Version, when a newer release of the editor is available. {version} is the version number (“0.6.0”). */ intl.formatMessage(
                { id: "pcvimx1c", defaultMessage: "Update available: {version}" },
                { version: update.latest },
              )}
            </Badge>
            {update.releaseUrl ? (
              <a className="g-link install-version__link" href={update.releaseUrl} target="_blank" rel="noopener noreferrer">
                {/* i18n: People and server, beside the Update available badge: opens the release notes for the newer release. Short. */ intl.formatMessage({ id: "b472qbym", defaultMessage: "Release notes" })}
                <Icon name="external" size={14} />
              </a>
            ) : null}
          </>
        ) : !update.error && update.checkedAt ? (
          <span className="g-faint">{/* i18n: People and server, beside Version, when the server runs the latest release. Short. */ intl.formatMessage({ id: "lxvip8ke", defaultMessage: "Up to date" })}</span>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          busy={checking}
          busyLabel={/* i18n: The Check now button's label while checking for a newer release. Short. */ intl.formatMessage({ id: "h3ts1y5y", defaultMessage: "Checking…" })}
          onClick={() => void checkNow()}
        >
          {/* i18n: Button beside Version on People and server that checks for a newer release right now. Short. */ intl.formatMessage({ id: "w8y5tux8", defaultMessage: "Check now" })}
        </Button>
      </div>
      {errorText ? <Problem>{errorText}</Problem> : null}
      {hasUpdate && update.schemaUpgrade ? (
        <p className="install-warning">
          <ProofMark kind="bang" />
          <span>
            {/* i18n: People and server, under Version, when the newer release changes the data folder's layout. */ intl.formatMessage({
              id: "pelvvug2",
              defaultMessage: "This release changes the data folder’s layout. Download a backup below before upgrading.",
            })}
          </span>
        </p>
      ) : null}
      {update.pinned ? (
        <p className="install-note">
          {/* i18n: People and server, under Version, when the server runs a custom image rather than the standard release tag. */ intl.formatMessage({
            id: "n5puzsr2",
            defaultMessage: "This server runs a custom image, so whoever runs the server updates it directly.",
          })}
        </p>
      ) : null}
      {hasUpdate ? (
        <p className="install-note">
          {intl.formatMessage(
            /* i18n: People and server, under Version, when a newer release is available. {cliCommand} (“galley host upgrade”) and {dockerCommand} (“docker compose pull”) are terminal commands shown in code type — keep them as placeholders. */
            { id: "tagqiefm", defaultMessage: "To upgrade, run <mono>{cliCommand}</mono>, or update the server with <mono>{dockerCommand}</mono> and restart." },
            {
              cliCommand: UPGRADE_CLI_COMMAND,
              dockerCommand: UPGRADE_DOCKER_COMMAND,
              mono: (chunks) => <span className="g-mono">{chunks}</span>,
            },
          )}
        </p>
      ) : null}
    </div>
  );
}

function Where({ info, onChecked }: { info: InstallInfo; onChecked: (update: InstallUpdateInfo) => void }) {
  const intl = useIntl();
  return (
    <Section id="where" title={/* i18n: People and server: heading of the section with the editor's addresses, version and when it was set up. */ intl.formatMessage({ id: "if2zl3y3", defaultMessage: "Where it is" })}>
      <dl className="install-facts">
        <dt>{/* i18n: People and server, Where it is: the editor's own web address. Short. */ intl.formatMessage({ id: "tgkuwab0", defaultMessage: "Address" })}</dt>
        <dd>
          <a className="g-link g-mono" href={info.address} target="_blank" rel="noopener noreferrer">
            {info.address}
          </a>
        </dd>
        <dt>{/* i18n: People and server, Where it is: the address the site's preview (with unpublished changes) is shown at. Short. */ intl.formatMessage({ id: "dd19w4zu", defaultMessage: "Preview" })}</dt>
        <dd className={info.previewAddress ? "g-mono" : undefined}>
          {info.previewAddress ?? <span className="g-faint">{/* i18n: People and server, beside Preview, when no preview address was set. */ intl.formatMessage({ id: "tyex4bbh", defaultMessage: "No address set, so the preview stays empty" })}</span>}
        </dd>
        <dt>{/* i18n: People and server, Where it is: the live site's address, the one visitors use. Short. */ intl.formatMessage({ id: "rlm5y44o", defaultMessage: "Live site" })}</dt>
        <dd className={info.liveAddress ? "g-mono" : undefined}>{info.liveAddress ?? <span className="g-faint">{/* i18n: People and server, beside Live site, when no address was given. Short. */ intl.formatMessage({ id: "b3vs4kbz", defaultMessage: "Not set" })}</span>}</dd>
        <dt>{/* i18n: People and server, Where it is: the version of this app the server runs. Short. */ intl.formatMessage({ id: "ledzefs4", defaultMessage: "Version" })}</dt>
        <dd>
          <VersionStatus version={info.version} update={info.update} onChecked={onChecked} />
        </dd>
        <dt>{/* i18n: People and server, Where it is: the date and time the editor was set up (its first run). Short. */ intl.formatMessage({ id: "bh720bvi", defaultMessage: "Set up" })}</dt>
        <dd>{absoluteTime(info.createdAt)}</dd>
      </dl>
    </Section>
  );
}

function Repository({ info, onKey }: { info: InstallInfo; onKey: (key: DeployKeyInfo) => void }) {
  const intl = useIntl();
  const [confirming, setConfirming] = useState(false);
  const site = info.site;
  return (
    <Section
      id="repository"
      // i18n: People and server: heading of the section about the repository (on the code host) the site is kept in.
      title={intl.formatMessage({ id: "pw5kkey2", defaultMessage: "The site’s repository" })}
      // i18n: People and server: under “The site’s repository”.
      description={intl.formatMessage({ id: "yf6x4j5f", defaultMessage: "Where the site is kept. Each publish sends a new version there." })}
    >
      <dl className="install-facts">
        <dt>{/* i18n: People and server, The site's repository: the site's name. Short. */ intl.formatMessage({ id: "wlaxb8ly", defaultMessage: "Site" })}</dt>
        <dd>{site.name ?? <span className="g-faint">{/* i18n: People and server, beside Site, when no site is connected yet. */ intl.formatMessage({ id: "slj347xj", defaultMessage: "Not connected yet" })}</span>}</dd>
        <dt>{/* i18n: People and server, The site's repository: the repository's address. Short. */ intl.formatMessage({ id: "wampyd4q", defaultMessage: "Repository" })}</dt>
        <dd className={site.repository ? "g-mono" : undefined}>{site.repository ?? <span className="g-faint">{/* i18n: People and server, beside Repository, when no repository is connected yet. */ intl.formatMessage({ id: "pk5jchsf", defaultMessage: "Not connected yet" })}</span>}</dd>
        <dt>{/* i18n: People and server, The site's repository: how the editor reaches the repository (its own key, or an access token). Short. */ intl.formatMessage({ id: "yikvrewc", defaultMessage: "Reached with" })}</dt>
        <dd>{accessWords(site.access)}</dd>
      </dl>
      {site.access === "deploy-key" && site.deployKey ? (
        <>
          <KeySteps info={site.deployKey} repository={site.repository ?? ""} />
          <div>
            <Button variant="secondary" size="sm" icon="key" onClick={() => setConfirming(true)}>
              {/* i18n: Button in People and server that asks to replace this editor's key to the repository with a new one. Keep it short. */ intl.formatMessage({ id: "on8wol4g", defaultMessage: "Make a new key…" })}
            </Button>
          </div>
          <ConfirmDialog
            open={confirming}
            onClose={() => setConfirming(false)}
            // i18n: Title of the dialog that confirms making a new key for the repository.
            title={intl.formatMessage({ id: "jd1nv33n", defaultMessage: "Make a new key?" })}
            // i18n: Text of the dialog that confirms making a new key for the repository.
            body={intl.formatMessage({
              id: "k9msy42s",
              defaultMessage: "The key the repository has now stops working at once: until you add the new one, with write access, publishing can’t reach the repository. Your changes stay safe here meanwhile.",
            })}
            // i18n: Button in the Make a new key? dialog that makes it. Short.
            confirmLabel={intl.formatMessage({ id: "nc8od03e", defaultMessage: "Make a new key" })}
            // i18n: Button in the Make a new key? dialog that closes it without a change. Short.
            cancelLabel={intl.formatMessage({ id: "u20jhjgj", defaultMessage: "Keep this key" })}
            // i18n: The Make a new key button's label while the key is made. Short.
            busyLabel={intl.formatMessage({ id: "fxc11lm8", defaultMessage: "Making…" })}
            // i18n: Error title in the Make a new key? dialog when the key couldn't be made.
            errorTitle={intl.formatMessage({ id: "nfawvg15", defaultMessage: "Couldn’t make a new key" })}
            onConfirm={async () => {
              const key = await api("POST /api/setup/deploy-key", { body: { rotate: true } });
              onKey(key);
              notify({
                tone: "success",
                // i18n: Toast title after a new key for the repository was made.
                title: intl.formatMessage({ id: "ob5ecmvl", defaultMessage: "New key made" }),
                // i18n: Toast text after a new key for the repository was made.
                body: intl.formatMessage({ id: "v8v2orqe", defaultMessage: "Add it to the repository with write access before the next publish." }),
              });
            }}
          />
        </>
      ) : site.access === "token" ? (
        <p className="install-note">
          {/* i18n: People and server, when the repository is reached with an access token (a key made on the code host). */ intl.formatMessage({
            id: "slbfw2jw",
            defaultMessage: "The access token is stored on the server and is never shown again. To use another one, whoever runs the server replaces it there.",
          })}
        </p>
      ) : null}
    </Section>
  );
}

/** Without accounts: the one name versions are published under. With accounts each person's own is used, and Your account has it. */
function Author({ info }: { info: InstallInfo }) {
  const intl = useIntl();
  return (
    <Section
      id="author"
      // i18n: Server page (without accounts): heading of the section with the name and e-mail versions are published under.
      title={intl.formatMessage({ id: "webbciap", defaultMessage: "Publishing name" })}
      // i18n: Server page (without accounts): under “Publishing name”.
      description={intl.formatMessage({ id: "dcqx0yra", defaultMessage: "Recorded with each version published from this editor." })}
    >
      {info.author ? (
        <p className="install-note">
          {info.author.name} <span className="g-mono">&lt;{info.author.email}&gt;</span>
        </p>
      ) : (
        <p className="install-note g-faint">{/* i18n: Server page, under Publishing name, when none is set. */ intl.formatMessage({ id: "ol0ada5t", defaultMessage: "Not set yet." })}</p>
      )}
      {isFixed(info.fixed, "author") ? (
        <SetOnServerNote />
      ) : (
        <p className="install-note">
          {intl.formatMessage(
            /* i18n: Server page, under Publishing name. The text between <link> and </link> links to the You section of
               App settings: translate App settings and You as those screens' names. */
            { id: "w0m6unru", defaultMessage: "Change it in <link>App settings › You</link>." },
            {
              link: (chunks) => (
                <Link className="g-link" to="/settings#you">
                  {chunks}
                </Link>
              ),
            },
          )}
        </p>
      )}
    </Section>
  );
}

function Password({ info, onChanged }: { info: InstallInfo; onChanged: () => void }) {
  const intl = useIntl();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!current) {
      // i18n: Error in the Server page's Password section when Current password is empty.
      setProblem(intl.formatMessage({ id: "va34jy9w", defaultMessage: "Enter the password you sign in with now." }));
      return;
    }
    const issue = passwordProblem(next, again);
    if (issue) {
      setProblem(issue);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await api("POST /api/install/password", { body: { current, next } });
      setCurrent("");
      setNext("");
      setAgain("");
      onChanged();
      notify({
        tone: "success",
        // i18n: Toast title after the editor's shared password was changed (Server page, without accounts).
        title: intl.formatMessage({ id: "ge79jxgi", defaultMessage: "Password changed" }),
        // i18n: Toast text after the editor's shared password was changed.
        body: intl.formatMessage({ id: "qjfr4h95", defaultMessage: "Every other browser was signed out. This one stays signed in." }),
      });
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const changedAt = info.passwordChangedAt;
  const changed = changedAt
    ? saidAsDate(changedAt)
      ? /* i18n: Server page, under Password: when the shared password was last changed. {when} is a date and time (“12 Mar, 14:05”). */ intl.formatMessage(
          { id: "evonplb3", defaultMessage: "Changed {when}." },
          { when: relativeTime(changedAt) },
        )
      : /* i18n: Server page, under Password: when the shared password was last changed. {when} is how long ago (“3 min ago”, “yesterday”). */ intl.formatMessage(
          { id: "et0q8z8v", defaultMessage: "Changed {when}." },
          { when: relativeTime(changedAt) },
        )
    : undefined;
  return (
    <Section id="password" title={/* i18n: Server page (without accounts): heading of the section for the editor's one shared password. */ intl.formatMessage({ id: "hzquondr", defaultMessage: "Password" })} description={changed}>
      {isFixed(info.fixed, "password") ? (
        <SetOnServerNote />
      ) : (
        <form className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
          <Field label={/* i18n: Server page: label of the field for the password in use now. */ intl.formatMessage({ id: "rfufr9fu", defaultMessage: "Current password" })}>
            <Input type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
          </Field>
          <div className="app-form-row">
            <Field label={/* i18n: Server page: label of the field for the new password. */ intl.formatMessage({ id: "wzs8l5l8", defaultMessage: "New password" })}>
              <Input type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} />
            </Field>
            <Field label={/* i18n: Server page: label of the field where the new password is typed a second time. */ intl.formatMessage({ id: "axhmf3vn", defaultMessage: "New password again" })}>
              <Input type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
            </Field>
          </div>
          <p className="g-hint">{/* i18n: Server page, under the new password fields. */ intl.formatMessage({ id: "r7k3tl1s", defaultMessage: "Changing it signs out every other browser signed in to this editor. This one stays signed in." })}</p>
          {problem ? <Problem>{problem}</Problem> : null}
          <div>
            <Button type="submit" variant="secondary" size="sm" busy={busy} busyLabel={/* i18n: The Change password button's label while it saves. Short. */ intl.formatMessage({ id: "maogs7n8", defaultMessage: "Changing…" })}>
              {/* i18n: Button on the Server page that saves the new password. Short. */ intl.formatMessage({ id: "pukbiuwh", defaultMessage: "Change password" })}
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

function SignOutEverywhere() {
  const intl = useIntl();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  return (
    <Section
      id="sessions"
      // i18n: Server page (without accounts): heading of the section that signs every browser out.
      title={intl.formatMessage({ id: "i8p0iweh", defaultMessage: "Sign out everywhere" })}
      // i18n: Server page: under “Sign out everywhere”, when it is for.
      description={intl.formatMessage({ id: "uwsdbn69", defaultMessage: "For a lost laptop or a password that was shared too widely." })}
    >
      <div>
        <Button variant="secondary" onClick={() => setConfirming(true)}>
          {/* i18n: Button on the Server page that asks to sign every browser out. Keep it short. */ intl.formatMessage({ id: "jdpoy5nl", defaultMessage: "Sign out everywhere…" })}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        // i18n: Title of the dialog that confirms signing every browser out.
        title={intl.formatMessage({ id: "jdkp9o8r", defaultMessage: "Sign out everywhere?" })}
        // i18n: Text of the dialog that confirms signing every browser out. The password is the editor's one shared password.
        body={intl.formatMessage({
          id: "pxpg1x2m",
          defaultMessage: "Every browser signed in to this editor is signed out, this one included. Anyone who wants back in needs the password. Unpublished changes stay as they are.",
        })}
        // i18n: Button in the Sign out everywhere? dialog that does it. Short.
        confirmLabel={intl.formatMessage({ id: "oiv9km0d", defaultMessage: "Sign out everywhere" })}
        // i18n: Button in the Sign out everywhere? dialog that closes it. Short.
        cancelLabel={intl.formatMessage({ id: "mxl0mhai", defaultMessage: "Stay signed in" })}
        // i18n: The Sign out everywhere button's label while it signs out. Short.
        busyLabel={intl.formatMessage({ id: "lx0xypbn", defaultMessage: "Signing out…" })}
        // i18n: Error title in the Sign out everywhere? dialog when it failed.
        errorTitle={intl.formatMessage({ id: "vz1ervt4", defaultMessage: "Couldn’t sign out everywhere" })}
        onConfirm={async () => {
          await api("POST /api/auth/logout-all");
          disconnectEvents();
          clearQueries();
          await useMeta.getState().load();
          navigate("/login", { replace: true });
        }}
      />
    </Section>
  );
}

function BackupDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const intl = useIntl();
  const [passphrase, setPassphrase] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setPassphrase("");
    setAgain("");
    setProblem(null);
    onClose();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = passphraseProblem(passphrase, again);
    if (issue) {
      setProblem(issue);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const name = await downloadBackup(passphrase, PRODUCT.slug);
      notify({
        tone: "success",
        // i18n: Toast title after the backup file was downloaded.
        title: intl.formatMessage({ id: "htaob64f", defaultMessage: "Backup downloaded" }),
        // i18n: Toast text after the backup file was downloaded. {name} is the file's name (“galley-backup-2026-11-23.bin”). The passphrase is the one that seals the backup.
        body: intl.formatMessage({ id: "pm2r1jj7", defaultMessage: "Saved as “{name}”. Keep it somewhere safe, apart from the passphrase." }, { name }),
      });
      onDone();
      close();
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      // i18n: Title of the dialog that downloads a backup file of everything this editor keeps.
      title={intl.formatMessage({ id: "zfya6efn", defaultMessage: "Download a backup" })}
      dismissible={!busy}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            {/* i18n: Button that closes the Download a backup dialog. Short. */ intl.formatMessage({ id: "w0yjzzoi", defaultMessage: "Not now" })}
          </Button>
          <Button type="submit" form="install-backup-form" variant="primary" busy={busy} busyLabel={/* i18n: The Download backup button's label while the file is made. Short. */ intl.formatMessage({ id: "ahezt9if", defaultMessage: "Preparing…" })}>
            {/* i18n: Button in the Download a backup dialog that makes and downloads the file. Short. */ intl.formatMessage({ id: "zd4lcecd", defaultMessage: "Download backup" })}
          </Button>
        </>
      }
    >
      <form id="install-backup-form" className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
        <p className="install-note">
          {/* i18n: Opening text of the Download a backup dialog. The passphrase is a password for the backup file, not the sign-in password. */ intl.formatMessage({
            id: "tup6kjoq",
            defaultMessage: "The file holds the site with its unpublished changes, this editor’s settings, and the keys stored here — so it is sealed with a passphrase you choose now.",
          })}
        </p>
        <p className="install-warning">
          <ProofMark kind="bang" />
          <span>{/* i18n: Warning in the Download a backup dialog. */ intl.formatMessage({ id: "xy6uk6us", defaultMessage: "The passphrase can’t be recovered. Without it, the backup can’t be opened by anyone, you included." })}</span>
        </p>
        <Field label={/* i18n: Download a backup dialog: label of the field for the passphrase that seals the file. Not the sign-in password. */ intl.formatMessage({ id: "wo0ls8no", defaultMessage: "Passphrase" })}>
          <Input type="password" autoComplete="new-password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} data-autofocus />
        </Field>
        <Field label={/* i18n: Download a backup dialog: label of the field where the passphrase is typed a second time. */ intl.formatMessage({ id: "d4x2xlz4", defaultMessage: "The same passphrase again" })}>
          <Input type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
        </Field>
        {problem ? <Problem>{problem}</Problem> : null}
      </form>
    </Dialog>
  );
}

function RestoreDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const intl = useIntl();
  const [busy, setBusy] = useState(false);
  const accounts = useAccount() !== null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      // i18n: Title of the dialog that restores this editor from a backup file.
      title={intl.formatMessage({ id: "t95toqye", defaultMessage: "Restore from a backup" })}
      dismissible={!busy}
      footer={
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          {/* i18n: Button that closes the Restore from a backup dialog. Short. */ intl.formatMessage({ id: "mytqbzm1", defaultMessage: "Not now" })}
        </Button>
      }
    >
      <div className="app-form-stack">
        <p className="install-warning">
          <ProofMark kind="bang" />
          <span>
            {accounts
              ? /* i18n: Warning in the Restore from a backup dialog, on an editor with accounts (the people who can sign in come from the backup). */ intl.formatMessage({
                  id: "p8t605v5",
                  defaultMessage:
                    "Restoring replaces everything this editor keeps — the site and its unpublished changes, settings, stored keys and the people who can sign in — with what the backup holds. What’s here now is gone unless you download a backup of it first.",
                })
              : /* i18n: Warning in the Restore from a backup dialog, on an editor with one shared password (no accounts). */ intl.formatMessage({
                  id: "qcwh9y6b",
                  defaultMessage:
                    "Restoring replaces everything this editor keeps — the site and its unpublished changes, settings, stored keys and the password — with what the backup holds. What’s here now is gone unless you download a backup of it first.",
                })}
          </span>
        </p>
        <RestoreFlow
          onBusy={setBusy}
          // Everything was replaced, sessions included: start again from the top.
          onDone={() => window.location.assign("/")}
        />
      </div>
    </Dialog>
  );
}

function Backup({ info, onChanged }: { info: InstallInfo; onChanged: () => void }) {
  const intl = useIntl();
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const last = info.lastBackupAt;
  return (
    <Section
      id="backup"
      // i18n: People and server: heading of the section for downloading and restoring backups.
      title={intl.formatMessage({ id: "kio8lf7x", defaultMessage: "Backup" })}
      // i18n: People and server: under “Backup”.
      description={intl.formatMessage({ id: "w4dr0fcp", defaultMessage: "One file with everything this editor keeps, to put back here or on a new server." })}
    >
      <p className="install-note">
        {last
          ? saidAsDate(last)
            ? /* i18n: People and server, Backup: when a backup was last downloaded. {when} is a date and time (“12 Mar, 14:05”). */ intl.formatMessage(
                { id: "kqxzse42", defaultMessage: "Last backup downloaded {when}." },
                { when: relativeTime(last) },
              )
            : /* i18n: People and server, Backup: when a backup was last downloaded. {when} is how long ago (“3 min ago”, “yesterday”). */ intl.formatMessage(
                { id: "gvity4vt", defaultMessage: "Last backup downloaded {when}." },
                { when: relativeTime(last) },
              )
          : /* i18n: People and server, Backup: when no backup has been downloaded. */ intl.formatMessage({ id: "rlra5f5s", defaultMessage: "No backup has been downloaded yet." })}
      </p>
      <div className="install-actions">
        <Button variant="secondary" icon="download" onClick={() => setBackingUp(true)}>
          {/* i18n: Button in People and server that opens the Download a backup dialog. Keep it short. */ intl.formatMessage({ id: "f3ltjczm", defaultMessage: "Download a backup…" })}
        </Button>
        <Button variant="secondary" icon="upload" onClick={() => setRestoring(true)}>
          {/* i18n: Button in People and server that opens the Restore from a backup dialog. Keep it short. */ intl.formatMessage({ id: "qhr4dv3j", defaultMessage: "Restore from a backup…" })}
        </Button>
      </div>
      <BackupDialog open={backingUp} onClose={() => setBackingUp(false)} onDone={onChanged} />
      <RestoreDialog open={restoring} onClose={() => setRestoring(false)} />
    </Section>
  );
}

function Storage({ info }: { info: InstallInfo }) {
  const intl = useIntl();
  return (
    <Section id="storage" title={/* i18n: People and server: heading of the section listing what the editor keeps on the server, and in which folder. */ intl.formatMessage({ id: "y3af4bfk", defaultMessage: "What is stored where" })}>
      <p className="install-note">
        {intl.formatMessage(
          /* i18n: People and server, What is stored where. The text between <mono> and </mono> is {folder}, the folder's
             path on the server (“/data”), shown in code type. */
          { id: "y16la4bj", defaultMessage: "Everything this editor keeps is in one folder on the server, <mono>{folder}</mono>. Previews are the site’s own code, running on this server." },
          { folder: info.dataFolder, mono: (chunks) => <span className="g-mono">{chunks}</span> },
        )}
      </p>
      <table className="app-table install-table">
        <caption className="g-sr">{/* i18n: Screen reader caption of the table in People and server's What is stored where section. */ intl.formatMessage({ id: "ee3koxtn", defaultMessage: "What is stored where" })}</caption>
        <thead>
          <tr>
            <th scope="col">{/* i18n: Column heading in What is stored where: the kind of data (the site, keys, settings…). Short. */ intl.formatMessage({ id: "tn0a7561", defaultMessage: "What" })}</th>
            <th scope="col">{/* i18n: Column heading in What is stored where: the folder on the server. Short. */ intl.formatMessage({ id: "s5f0mn7a", defaultMessage: "Where" })}</th>
            <th scope="col">{/* i18n: Column heading in What is stored where: how much space it takes. Short. */ intl.formatMessage({ id: "a73sq6m7", defaultMessage: "Size" })}</th>
            <th scope="col">{/* i18n: Column heading in What is stored where: whether a downloaded backup carries it. Short. */ intl.formatMessage({ id: "ufai0wh6", defaultMessage: "In a backup" })}</th>
          </tr>
        </thead>
        <tbody>
          {info.storage.map((line) => (
            <tr key={line.id}>
              <th scope="row">{line.label}</th>
              <td className="g-mono">{line.path}</td>
              <td className="install-table__num">{line.bytes === null ? "—" : bytes(line.bytes)}</td>
              <td>
                {line.inBackup ? (
                  <Badge tone="success">{/* i18n: Badge in the In a backup column: a backup carries this. Short. */ intl.formatMessage({ id: "zym5njfw", defaultMessage: "Yes" })}</Badge>
                ) : (
                  <Badge mark={null}>{/* i18n: Badge in the In a backup column: a backup leaves this out. Short. */ intl.formatMessage({ id: "gregp763", defaultMessage: "Not carried" })}</Badge>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

export function InstallScreen() {
  const intl = useIntl();
  const accounts = useAccount() !== null;
  const name = serverPageName(accounts);
  useTopBar({ crumbs: [{ label: name }] });
  const info = useQuery(keys.install(), () => api("GET /api/install"));
  const refresh = () => void info.refetch();
  return (
    <div className="app-screen">
      <div className="app-screen__inner app-settings">
        <PageHeader
          title={name}
          description={
            accounts
              ? /* i18n: Under the heading People and server, on an editor with accounts. */ intl.formatMessage({ id: "tv9ifg0u", defaultMessage: "Who can sign in, and this editor on its server: where it is, the repository it works on, and its backups." })
              : /* i18n: Under the heading Server, on an editor with one shared password (no accounts). */ intl.formatMessage({ id: "ws2sdehq", defaultMessage: "This editor on its server: where it is, the repository it works on, its password, and its backups." })
          }
        />
        {info.loading ? (
          <div aria-busy="true">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} height={140} style={{ marginBlockEnd: "var(--space-6)" }} />
            ))}
          </div>
        ) : info.status === "error" && !info.data ? (
          <ErrorState title={/* i18n: Error title on People and server when its details couldn't be loaded. */ intl.formatMessage({ id: "l67ympiu", defaultMessage: "Couldn’t load the install’s details" })} error={info.error} onRetry={refresh} />
        ) : info.data ? (
          <div className="app-settings__sections">
            {accounts ? <PeopleSection /> : null}
            <Where info={info.data} onChecked={(update) => info.data && setQueryData(keys.install(), { ...info.data, update })} />
            <Repository info={info.data} onKey={(deployKey) => info.data && setQueryData(keys.install(), { ...info.data, site: { ...info.data.site, deployKey } })} />
            {accounts ? null : (
              <>
                <Author info={info.data} />
                <Password info={info.data} onChanged={refresh} />
                <SignOutEverywhere />
              </>
            )}
            <Backup info={info.data} onChanged={refresh} />
            <Storage info={info.data} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
