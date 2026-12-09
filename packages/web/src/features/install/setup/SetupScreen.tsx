/**
 * /setup — a hosted install's first run, one question per screen: the
 * owner's account (name, e-mail, password), connect the site, a few
 * details, done. Public, like /login: it
 * runs on the one-time setup code from the setup link until the password
 * step signs this browser in. Always resumes from where the server says first
 * run is (GET /api/setup), so a reload anywhere picks up the same screen.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { useIntl } from "react-intl";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { MIN_INSTALL_PASSWORD_LENGTH, type SetupStatus } from "@galley/core/install/types";
import { api, errorShape, getSetupCode, isApiFailure, setSetupCode } from "@/lib/api";
import { hostedInstall } from "@/lib/hosted";
import { useMeta } from "@/lib/stores/meta";
import { useSites } from "@/lib/stores/sites";
import { Button, ErrorState, Field, Input, Logo, Skeleton, buttonClass } from "@/ui";
import { SETUP_STEPS, passwordProblem, setupBlock, type SetupBlock, type SetupStepId } from "../logic";
import { Problem, RestoreFlow } from "../parts";
import { emailProblem, nameProblem } from "@/features/accounts/logic";
import { NOT_YOURS_TITLE } from "@/features/accounts/NotYours";
import { mayCall, useMay } from "@/lib/may";
import { DetailsStep } from "./DetailsStep";
import { StepHead, type StepProps } from "./head";
import { SiteStep } from "./SiteStep";
import "@/features/wizard/wizard.css";
import "../install.css";

function StepList({ current }: { current: SetupStepId }) {
  const intl = useIntl();
  const index = SETUP_STEPS.findIndex((step) => step.id === current);
  return (
    <ol className="wizard-steps" aria-label={/* i18n: Screen reader name of first run's numbered list of steps. */ intl.formatMessage({ id: "n2xlyx4i", defaultMessage: "Steps" })}>
      {SETUP_STEPS.map((step, at) => (
        <li key={step.id} className={at === index ? "wizard-step wizard-step--current" : at < index ? "wizard-step wizard-step--done" : "wizard-step"} aria-current={at === index ? "step" : undefined}>
          <span className="wizard-step__number">{at + 1}</span>
          <span className="wizard-step__label">{intl.formatMessage(step.label)}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The first owner's account: their name and e-mail (what they sign in with,
 * and what their publishes carry) and the password. The password is typed
 * twice rather than shown with a toggle: a mistyped one locks the owner out
 * of an editor whose only way back is on the server, and typing it twice
 * catches that without putting it on screen. A password manager fills both
 * (autocomplete="new-password").
 */
function AccountStep({ status, onStatus, heading, onRestore, onBlocked }: StepProps & { onRestore: () => void; onBlocked: (block: SetupBlock) => void }) {
  const intl = useIntl();
  // Whoever runs the server may have given the publishing name already: it is the owner's, most likely.
  const [name, setName] = useState(status.author?.name ?? "");
  const [email, setEmail] = useState(status.author?.email ?? "");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [problems, setProblems] = useState<{ name?: string; email?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = { name: nameProblem(name) ?? undefined, email: emailProblem(email) ?? undefined };
    setProblems(found);
    const issue = passwordProblem(password, again);
    setProblem(issue);
    if (found.name || found.email || issue) return;
    setBusy(true);
    setProblem(null);
    try {
      const next = await api("POST /api/setup/password", { body: { name: name.trim(), email: email.trim().toLowerCase(), password } });
      // Signed in now: the code is used up, and the session carries first run from here.
      setSetupCode(null);
      setPassword("");
      setAgain("");
      await useMeta.getState().load();
      onStatus(next);
    } catch (caught) {
      const block = isApiFailure(caught) ? setupBlock(caught.status, true) : null;
      if (block) onBlocked(block);
      else setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="wizard-form" onSubmit={(event) => void submit(event)} noValidate>
      <StepHead
        heading={heading}
        // i18n: Heading of first run's first step, where the first owner makes their account.
        title={intl.formatMessage({ id: "jnkb8j4w", defaultMessage: "Create your account." })}
        lede={intl.formatMessage(
          // i18n: Under “Create your account.” in first run. Owner is a role. {count} is the fewest characters a password may have (12).
          {
            id: "k8201m5m",
            defaultMessage:
              "You’re this editor’s first owner. You sign in with this e-mail and password, and what you publish carries this name. Make the password long: at least {count, plural, one {# character} other {# characters}}. A password manager can make one for you.",
          },
          { count: MIN_INSTALL_PASSWORD_LENGTH },
        )}
      />
      <div className="app-form-row">
        <Field label={/* i18n: First run, Create your account: label of the owner's name field. */ intl.formatMessage({ id: "bxq04dsq", defaultMessage: "Your name" })} error={problems.name}>
          <Input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} data-autofocus />
        </Field>
        <Field label={/* i18n: First run, Create your account: label of the e-mail field (what the owner signs in with). */ intl.formatMessage({ id: "o3fsdr0g", defaultMessage: "E-mail" })} error={problems.email}>
          <Input type="email" autoComplete="username" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
      </div>
      <Field label={/* i18n: First run, Create your account: label of the password field. */ intl.formatMessage({ id: "kb4qltph", defaultMessage: "Password" })}>
        <Input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Field label={/* i18n: First run, Create your account: label of the field where the password is typed a second time. */ intl.formatMessage({ id: "uc2faq6f", defaultMessage: "The same password again" })}>
        <Input type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
      </Field>
      {problem ? <Problem>{problem}</Problem> : null}
      <div className="wizard-actions">
        <Button type="button" variant="quiet" size="sm" onClick={onRestore}>
          {/* i18n: Link-style button in first run's Create your account: start this editor from a backup file instead. Keep it short. */ intl.formatMessage({ id: "ry0l47mm", defaultMessage: "Restore from a backup instead" })}
        </Button>
        <span className="g-toolbar__spacer" />
        <Button type="submit" variant="primary" busy={busy} busyLabel={/* i18n: The Create account button's label while it saves. Short. */ intl.formatMessage({ id: "xwsbvpes", defaultMessage: "Saving…" })}>
          {/* i18n: Button that makes the first owner's account in first run. Short. */ intl.formatMessage({ id: "hd00l2rq", defaultMessage: "Create account" })}
        </Button>
      </div>
    </form>
  );
}

function RestoreStep({ heading, onBack }: { heading: RefObject<HTMLHeadingElement | null>; onBack: () => void }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  return (
    <div className="wizard-form">
      <StepHead
        heading={heading}
        // i18n: Heading of first run's screen for starting the editor from a backup file.
        title={intl.formatMessage({ id: "mlevlxzg", defaultMessage: "Restore from a backup." })}
        // i18n: Under “Restore from a backup.” in first run.
        lede={intl.formatMessage({
          id: "wwhwptga",
          defaultMessage: "Start this editor from a backup file instead: the site, its unpublished changes, its settings and the keys stored with it all come back, along with the people who could sign in to that editor.",
        })}
      />
      <RestoreFlow
        onBusy={setBusy}
        onDone={() => {
          setSetupCode(null);
          void useMeta.getState().load().then(() => navigate("/login", { replace: true }));
        }}
      />
      <div className="wizard-actions">
        <Button type="button" variant="quiet" onClick={onBack} disabled={busy}>
          {/* i18n: Button in first run's Restore from a backup: back to making the owner's account. Keep it short. */ intl.formatMessage({ id: "g8gskkiw", defaultMessage: "Create an account instead" })}
        </Button>
      </div>
    </div>
  );
}

function DoneStep({ status, heading }: Pick<StepProps, "status" | "heading">) {
  const intl = useIntl();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const siteId = status.site.id;
  const site = status.site.name;
  return (
    <div className="wizard-form">
      <StepHead
        heading={heading}
        // i18n: Heading of first run's last screen, once everything is set up.
        title={intl.formatMessage({ id: "ggawcmvd", defaultMessage: "The editor is ready." })}
        lede={
          site
            ? intl.formatMessage(
                // i18n: Under “The editor is ready.” at the end of first run. {site} is the site's name. People and server is the name of a page (glossary term).
                { id: "fc4m1i6a", defaultMessage: "{site} is connected. From now on, sign in with your e-mail and password. Invite the people who work on the site from People and server, in the menu under your name." },
                { site },
              )
            : /* i18n: Under “The editor is ready.” at the end of first run, when the site has no name. People and server is the name of a page (glossary term). */ intl.formatMessage({
                id: "m1p9tbi8",
                defaultMessage: "The site is connected. From now on, sign in with your e-mail and password. Invite the people who work on the site from People and server, in the menu under your name.",
              })
        }
      />
      <div className="wizard-actions">
        <span className="g-toolbar__spacer" />
        <Button
          variant="primary"
          busy={busy}
          // i18n: The Open the site button's label while the site opens. Short.
          busyLabel={intl.formatMessage({ id: "g87clpp7", defaultMessage: "Opening…" })}
          data-autofocus
          onClick={() => {
            setBusy(true);
            void Promise.all([useMeta.getState().load(), useSites.getState().load()]).then(() => navigate(siteId ? `/sites/${encodeURIComponent(siteId)}` : "/", { replace: true }));
          }}
        >
          {/* i18n: Button at the end of first run that opens the connected site in the editor. Keep it short. */ intl.formatMessage({ id: "g5mt3wkr", defaultMessage: "Open the site" })}
        </Button>
      </div>
    </div>
  );
}

/**
 * Signed in, but first run is an owner's: an editor or contributor who opens
 * an old setup link, or whose role changed. The same plain page as anywhere
 * else their role doesn't reach, never the setup link's wording, which would
 * send them looking for a link they don't need.
 */
function NotYoursHere({ heading }: { heading: RefObject<HTMLHeadingElement | null> }) {
  const intl = useIntl();
  return (
    <div className="wizard-form">
      <StepHead
        heading={heading}
        title={intl.formatMessage(NOT_YOURS_TITLE)}
        // i18n: Under the heading of first run when an Editor or Contributor opens it (only an Owner may set the editor up). Owner is a role, lower case in text.
        lede={intl.formatMessage({ id: "t43l77pj", defaultMessage: "Setting up this editor is for its owners. If something here needs doing, ask an owner of this editor." })}
      />
      <div className="wizard-actions">
        <span className="g-toolbar__spacer" />
        <Link className={buttonClass("primary", "md")} to="/">
          {/* i18n: Button under it that leaves first run for the site. Keep it short. */ intl.formatMessage({ id: "sr7qc1ww", defaultMessage: "Go to the site" })}
        </Link>
      </div>
    </div>
  );
}

function Blocked({ block, heading }: { block: SetupBlock; heading: RefObject<HTMLHeadingElement | null> }) {
  const intl = useIntl();
  if (block === "no-link") {
    return (
      <div className="wizard-form">
        <StepHead
          heading={heading}
          // i18n: Heading of first run opened without the setup link (a link that works once and opens first run).
          title={intl.formatMessage({ id: "z6ol3gsi", defaultMessage: "Open the setup link to begin." })}
          // i18n: Under “Open the setup link to begin.”. The log is the editor's output on the server. Owner is a role.
          lede={intl.formatMessage({
            id: "nx8i6pc8",
            defaultMessage:
              "For safety, this editor is set up only from the link it printed when it started — whoever runs the server finds it in the editor’s log. Open that link in this browser. If the owner’s account has been made already, sign in to carry on.",
          })}
        />
        <div className="wizard-actions">
          <span className="g-toolbar__spacer" />
          <Link className={buttonClass("secondary", "md")} to="/login">
            {/* i18n: Button under “Open the setup link to begin.” that goes to the sign-in screen. Short. */ intl.formatMessage({ id: "ks5zl2s1", defaultMessage: "Sign in" })}
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="wizard-form">
      <StepHead
        heading={heading}
        // i18n: Heading of first run when its setup link (a link that works once) was refused.
        title={intl.formatMessage({ id: "tngtwg8h", defaultMessage: "This setup link can’t be used." })}
        // i18n: Under “This setup link can’t be used.”. Owner is a role.
        lede={intl.formatMessage({
          id: "soznn2iq",
          defaultMessage: "It has been used already, or it isn’t this editor’s. If the owner’s account has been made, sign in with it. Otherwise whoever runs the server can make a new setup link there.",
        })}
      />
      <div className="wizard-actions">
        <span className="g-toolbar__spacer" />
        <Link className={buttonClass("primary", "md")} to="/login">
          {/* i18n: Button under “This setup link can’t be used.” that goes to the sign-in screen. Short. */ intl.formatMessage({ id: "a6voswwh", defaultMessage: "Sign in" })}
        </Link>
      </div>
    </div>
  );
}

export function SetupScreen() {
  const intl = useIntl();
  const meta = useMeta((s) => s.meta);
  const install = hostedInstall(meta);
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [block, setBlock] = useState<SetupBlock | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [restoring, setRestoring] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const may = useMay();
  // Refused by the server while signed in (a role changed since the page loaded): the same page as when the role says so up front.
  const [refused, setRefused] = useState(false);
  const notYours = Boolean(meta?.authenticated) && (!may("GET /api/setup") || refused);
  // Opened when first run was already over: nothing to do here.
  const [finishedBefore] = useState(() => Boolean(install && !install.setupNeeded));

  const load = useCallback(async () => {
    setFailure(null);
    const hadCode = getSetupCode() !== null;
    // Without the link and without a session, the server can only refuse: say so without asking it.
    const current = useMeta.getState().meta;
    if (!hadCode && !current?.authenticated) {
      setBlock("no-link");
      return;
    }
    if (current?.authenticated && !mayCall(current, "GET /api/setup")) return;
    try {
      setStatus(await api("GET /api/setup"));
      setBlock(null);
    } catch (caught) {
      if (isApiFailure(caught) && caught.status === 403 && useMeta.getState().meta?.account) {
        setRefused(true);
        return;
      }
      const block = isApiFailure(caught) ? setupBlock(caught.status, hadCode) : null;
      if (block) setBlock(block);
      else setFailure(caught);
    }
  }, []);

  useEffect(() => {
    if (!finishedBefore) void load();
  }, [finishedBefore, load]);

  // i18n: Window title of first run, the hosted editor's one-time setup. The product name follows it.
  const title = intl.formatMessage({ id: "agq6fet2", defaultMessage: "Set up" });
  useEffect(() => {
    document.title = meta ? `${title} · ${meta.brand.productName}` : "";
  }, [meta, title]);

  const screen = notYours ? "not-yours" : block ? `block-${block}` : restoring ? "restore" : (status?.step ?? "loading");
  // Each screen announces itself and takes focus at its heading, for keyboard and screen-reader users.
  useEffect(() => {
    heading.current?.focus();
  }, [screen]);

  if (!meta || !install) return null;
  if (finishedBefore) return <Navigate to="/" replace />;

  let body: ReactNode;
  if (notYours) body = <NotYoursHere heading={heading} />;
  else if (block) body = <Blocked block={block} heading={heading} />;
  else if (failure) body = <ErrorState title={/* i18n: Error title when first run's state couldn't be loaded. First run is a glossary term. */ intl.formatMessage({ id: "cyy8pg8q", defaultMessage: "Couldn’t load first run" })} error={failure} onRetry={() => void load()} />;
  else if (!status) {
    body = (
      <div className="wizard-form" aria-busy="true">
        <Skeleton width={260} height={28} />
        <Skeleton lines={3} height={14} />
      </div>
    );
  } else if (restoring && status.step === "password") body = <RestoreStep heading={heading} onBack={() => setRestoring(false)} />;
  else if (status.step === "password") body = <AccountStep status={status} onStatus={setStatus} heading={heading} onRestore={() => setRestoring(true)} onBlocked={setBlock} />;
  else if (status.step === "site") body = <SiteStep status={status} onStatus={setStatus} heading={heading} />;
  else if (status.step === "details") body = <DetailsStep status={status} onStatus={setStatus} heading={heading} />;
  else body = <DoneStep status={status} heading={heading} />;

  const step = status && !notYours && !block && !restoring && status.step !== "done" ? status.step : null;
  return (
    <main className="setup">
      <div className="setup__brand">
        <Logo />
        <span className="g-brand__name">{meta.brand.productName}</span>
      </div>
      <div className="wizard-sheet">
        {step ? <StepList current={step} /> : null}
        {body}
      </div>
    </main>
  );
}
