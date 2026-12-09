/**
 * /account — "Your account", for everyone on a hosted install with
 * accounts: your name and e-mail (what your publishes carry), your role in
 * words, your password, signing yourself out everywhere, the language the
 * editor shows you, and — for people who don't look after the editor's
 * settings — the theme, kept in this browser.
 */
import { useEffect, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { AccountSession } from "@galley/core/install/accounts";
import { useTopBar } from "@/app/chrome";
import { api, errorShape } from "@/lib/api";
import { signOut } from "@/lib/auth";
import { disconnectEvents } from "@/lib/events";
import { message } from "@/lib/intl";
import { ROLE_LINES, useAccount, useMay } from "@/lib/may";
import { clearQueries } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { useUi } from "@/lib/stores/ui";
import { THEME_OPTIONS, type ThemeSetting } from "@/lib/theme";
import { chooseTheme } from "@/app/theme";
import { Badge, Button, ConfirmDialog, Field, Input, PageHeader, SegmentedControl } from "@/ui";
import { passwordProblem } from "@/features/install/logic";
import { Problem } from "@/features/install/parts";
import { NotYours } from "./NotYours";
import { ThemeField } from "@/features/themes/ThemeField";
import { emailProblem, nameProblem, providerRefusal, roleLabel } from "./logic";
import { hostedInstall } from "@/lib/hosted";
import { LanguageSection } from "@/features/language/LanguageField";
import { Section } from "./parts";
import "./accounts.css";

/* i18n: Hint under the e-mail in Your account when it isn't theirs to change. "This editor" is the hosted app, not the Editor
   role; an owner is a person with the Owner role. */
export const EMAIL_BY_OWNER = message({ id: "iij35lyc", defaultMessage: "An owner of this editor can change it" });
// i18n: Hint under the e-mail in Your account, for someone who signs in through the identity provider: the e-mail comes from it.
export const EMAIL_BY_PROVIDER = message({ id: "ue0m4pj6", defaultMessage: "It comes from where you sign in, with each sign-in" });

/* i18n: Error in Your account when the current password is empty (changing the password, or connecting the identity
   provider). */
const ENTER_CURRENT = message({ id: "axn0i7f4", defaultMessage: "Enter the password you sign in with now." });

function You({ account }: { account: AccountSession }) {
  const intl = useIntl();
  const may = useMay();
  const mayPublish = may("POST /api/sites/:siteId/publish");
  // Your own e-mail is where a new-password link goes: an owner changes it (in People, or here for themselves); an account with none yet adds it here.
  // Someone who signs in through the identity provider has their e-mail from it, and no password to confirm a change with.
  const ownEmail = !account.viaProvider && (may("PATCH /api/people/:accountId") || !account.email);
  const [name, setName] = useState(account.name);
  const [email, setEmail] = useState(account.email);
  const [password, setPassword] = useState("");
  const [problems, setProblems] = useState<{ name?: string; email?: string; password?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(account.name);
    setEmail(account.email);
  }, [account.name, account.email]);
  const emailChanged = ownEmail && email.trim().toLowerCase() !== account.email;
  const dirty = name.trim() !== account.name || emailChanged;
  // i18n: Field label in Your account: the e-mail you sign in with.
  const emailLabel = intl.formatMessage({ id: "sjg4wgas", defaultMessage: "E-mail" });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const found = {
      name: nameProblem(name) ?? undefined,
      email: emailChanged ? (emailProblem(email) ?? undefined) : undefined,
      password: emailChanged && !password ? /* i18n: Error under Current password in Your account when the e-mail changed and the password is empty. */ intl.formatMessage({ id: "q4y0stvn", defaultMessage: "Enter your current password to change your e-mail." }) : undefined,
    };
    setProblems(found);
    if (found.name || found.email || found.password) return;
    setBusy(true);
    setProblem(null);
    try {
      await api("PATCH /api/account", { body: { name: name.trim(), ...(emailChanged ? { email: email.trim().toLowerCase(), password } : {}) } });
      setPassword("");
      await useMeta.getState().load();
      notify({
        tone: "success",
        title: /* i18n: Toast title after saving your name and e-mail in Your account. */ intl.formatMessage({ id: "f0qilj3s", defaultMessage: "Saved" }),
        body: mayPublish
          ? /* i18n: Toast body after saving your name in Your account, for someone who publishes. */ intl.formatMessage({ id: "lmd5vhcf", defaultMessage: "What you publish from now on carries this name and email." })
          : /* i18n: Toast body after saving your name in Your account, for a Contributor (who doesn't publish). "This editor" is the hosted app. */ intl.formatMessage({ id: "wk8xyk7i", defaultMessage: "The others who use this editor see your new name from now on." }),
      });
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      id="you"
      title={/* i18n: Heading of the Your account section with your name and e-mail. Keep it short. */ intl.formatMessage({ id: "vrywjlqw", defaultMessage: "You" })}
      description={
        mayPublish
          ? /* i18n: Under the You heading in Your account, for someone who publishes. Version history is a screen name. */ intl.formatMessage({ id: "t4bc17sv", defaultMessage: "Your name and e-mail go with every version you publish, in Version history. You sign in with this e-mail." })
          : /* i18n: Under the You heading in Your account, for a Contributor (who doesn't publish). "This editor" is the hosted app. */ intl.formatMessage({ id: "cdlftyzl", defaultMessage: "Your name is how the others who use this editor know you. You sign in with this e-mail." })
      }
    >
      <form className="app-form-stack" onSubmit={(event) => void save(event)} noValidate>
        <div className="app-form-row">
          <Field label={/* i18n: Field label in Your account: your name. */ intl.formatMessage({ id: "gpvq9b90", defaultMessage: "Name" })} error={problems.name}>
            <Input value={name} autoComplete="name" onChange={(event) => setName(event.target.value)} />
          </Field>
          {ownEmail ? (
            <Field label={emailLabel} error={problems.email}>
              <Input type="email" value={email} autoComplete="email" spellCheck={false} onChange={(event) => setEmail(event.target.value)} />
            </Field>
          ) : (
            <Field label={emailLabel} hint={intl.formatMessage(account.viaProvider ? EMAIL_BY_PROVIDER : EMAIL_BY_OWNER)}>
              <Input type="email" value={account.email} readOnly spellCheck={false} />
            </Field>
          )}
        </div>
        {emailChanged ? (
          <Field
            label={/* i18n: Field label in Your account, shown when the e-mail changed: the password you sign in with now. */ intl.formatMessage({ id: "qmx96o77", defaultMessage: "Current password" })}
            hint={/* i18n: Hint under Current password in Your account, shown when the e-mail changed. */ intl.formatMessage({ id: "c3sgfmie", defaultMessage: "Needed to change the e-mail: it’s where a new-password link is sent" })}
            error={problems.password}
          >
            <Input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
        ) : null}
        {problem ? <Problem>{problem}</Problem> : null}
        <div>
          <Button type="submit" variant="secondary" size="sm" disabled={!dirty} busy={busy} busyLabel={/* i18n: On the Save button in Your account while it saves. Keep it short. */ intl.formatMessage({ id: "xv2ulynp", defaultMessage: "Saving…" })}>
            {/* i18n: Button that saves your name and e-mail in Your account. Keep it short. */ intl.formatMessage({ id: "z87snrft", defaultMessage: "Save" })}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function Role({ account }: { account: AccountSession }) {
  const intl = useIntl();
  return (
    <Section
      id="role"
      title={/* i18n: Heading of the Your account section with your role. Keep it short. */ intl.formatMessage({ id: "g4sqcfn7", defaultMessage: "Role" })}
      description={/* i18n: Under the Role heading in Your account. "This editor" is the hosted app, not the Editor role; an owner is a person with the Owner role. */ intl.formatMessage({ id: "ahfz5pkx", defaultMessage: "An owner of this editor chooses each person’s role." })}
    >
      <p className="accounts-role">
        <Badge mark={null}>{roleLabel(account.role, account.customRole)}</Badge>
        <span>{intl.formatMessage(ROLE_LINES[account.role])}</span>
      </p>
    </Section>
  );
}

function Password() {
  const intl = useIntl();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!current) {
      setProblem(intl.formatMessage(ENTER_CURRENT));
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
      await api("POST /api/account/password", { body: { current, next } });
      setCurrent("");
      setNext("");
      setAgain("");
      notify({
        tone: "success",
        title: /* i18n: Toast title after changing your password in Your account. */ intl.formatMessage({ id: "jfkcnqpf", defaultMessage: "Password changed" }),
        body: /* i18n: Toast body after changing your password in Your account. */ intl.formatMessage({ id: "h5s8n6cu", defaultMessage: "Your other browsers were signed out. This one stays signed in." }),
      });
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="password" title={/* i18n: Heading of the Your account section that changes your password. Keep it short. */ intl.formatMessage({ id: "es80f0do", defaultMessage: "Password" })}>
      <form className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
        <Field label={/* i18n: Field label in Your account › Password: the password you sign in with now. */ intl.formatMessage({ id: "vuendadz", defaultMessage: "Current password" })}>
          <Input type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
        </Field>
        <div className="app-form-row">
          <Field label={/* i18n: Field label in Your account › Password. */ intl.formatMessage({ id: "umc7wgz2", defaultMessage: "New password" })}>
            <Input type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} />
          </Field>
          <Field label={/* i18n: Field label in Your account › Password: the new password typed a second time, to check it. */ intl.formatMessage({ id: "x1x50ydx", defaultMessage: "New password again" })}>
            <Input type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
          </Field>
        </div>
        <p className="g-hint">{/* i18n: Under the password fields in Your account › Password. */ intl.formatMessage({ id: "n1tahx86", defaultMessage: "Changing it signs you out of your other browsers. This one stays signed in." })}</p>
        {problem ? <Problem>{problem}</Problem> : null}
        <div>
          <Button type="submit" variant="secondary" size="sm" busy={busy} busyLabel={/* i18n: On the Change password button while it changes. Keep it short. */ intl.formatMessage({ id: "hzr892tc", defaultMessage: "Changing…" })}>
            {/* i18n: Button in Your account that changes your password. Keep it short. */ intl.formatMessage({ id: "c7i8izr9", defaultMessage: "Change password" })}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/**
 * Sign in through the identity provider instead of a password: confirmed with
 * the current password, then a fresh sign-in at the provider, then a page to
 * confirm whom it signed in. Nothing changes until then.
 */
function ConnectProvider({ provider }: { provider: string }) {
  const intl = useIntl();
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(() => providerRefusal(params.get("link"), provider));
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) {
      setProblem(intl.formatMessage(ENTER_CURRENT));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const { url } = await api("POST /api/auth/oidc/link", { body: { password } });
      // A top-level navigation to the provider, never a fetch or a frame.
      window.location.assign(url);
    } catch (caught) {
      setProblem(errorShape(caught).message);
      setBusy(false);
    }
  };

  return (
    <Section
      id="provider"
      title={intl.formatMessage(
        // i18n: Heading of the Your account section that connects your account to the identity provider. {provider} is its name (“Acme ID”).
        { id: "dpvsu3o5", defaultMessage: "Sign in with {provider}" },
        { provider },
      )}
    >
      <form className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
        <p className="g-hint">
          {intl.formatMessage(
            // i18n: In Your account, under “Sign in with {provider}”. {provider} is the identity provider's name (“Acme ID”).
            { id: "yy9czqvz", defaultMessage: "Use your account at {provider} to sign in here, instead of a password. You’ll sign in there, then confirm who it signed in. After that your password here stops working, and you’re signed out everywhere else." },
            { provider },
          )}
        </p>
        <Field label={/* i18n: Field label in Your account › Sign in with the identity provider: the password you sign in with now, to confirm it's you. */ intl.formatMessage({ id: "ou2l1vul", defaultMessage: "Current password" })}>
          <Input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </Field>
        {problem ? <Problem>{problem}</Problem> : null}
        <div>
          <Button type="submit" variant="secondary" size="sm" busy={busy} busyLabel={/* i18n: On the Connect with … button while it goes to the identity provider. Keep it short. */ intl.formatMessage({ id: "crp1ce07", defaultMessage: "Going there…" })}>
            {intl.formatMessage(
              // i18n: Button in Your account that goes to the identity provider to connect your account. {provider} is its name (“Acme ID”). Keep it short.
              { id: "y4xk7128", defaultMessage: "Connect with {provider}" },
              { provider },
            )}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/** From the link `serve --reset-password` made: stop signing in through the provider (a wrong link put right) and choose a password. */
function RemoveProvider({ provider }: { provider: string }) {
  const intl = useIntl();
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = passwordProblem(next, again);
    if (issue) {
      setProblem(issue);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await api("POST /api/account/identity/remove", { body: { password: next } });
      await useMeta.getState().load();
      notify({
        tone: "success",
        title: intl.formatMessage(
          // i18n: Toast title after your account stopped signing in through the identity provider. {provider} is its name (“Acme ID”).
          { id: "he2ay5gt", defaultMessage: "{provider} taken off" },
          { provider },
        ),
        body: /* i18n: Toast body after your account stopped signing in through the identity provider and you chose a password. */ intl.formatMessage({ id: "uotb6win", defaultMessage: "You sign in with this password now. Your other browsers were signed out." }),
      });
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      id="provider"
      title={intl.formatMessage(
        // i18n: Heading of the Your account section that stops your account signing in through the identity provider. {provider} is its name (“Acme ID”).
        { id: "rpz34t0s", defaultMessage: "Stop signing in with {provider}" },
        { provider },
      )}
    >
      <form className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
        <p className="g-hint">
          {intl.formatMessage(
            /* i18n: In Your account, under “Stop signing in with {provider}”, for someone who came in with the link whoever runs the
               server made. {provider} is the identity provider's name (“Acme ID”), twice. */
            { id: "vimj1j0c", defaultMessage: "You came in with the link whoever runs the server made. If this account was connected to the wrong person at {provider}, take {provider} off it and choose a password: you’ll sign in with it from now on." },
            { provider },
          )}
        </p>
        <div className="app-form-row">
          <Field label={/* i18n: Field label in Your account › Stop signing in with the identity provider: the password to sign in with from now on. */ intl.formatMessage({ id: "lwcjmp35", defaultMessage: "New password" })}>
            <Input type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} />
          </Field>
          <Field label={/* i18n: Field label in Your account › Stop signing in with the identity provider: the new password typed a second time. */ intl.formatMessage({ id: "ycm140ya", defaultMessage: "New password again" })}>
            <Input type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
          </Field>
        </div>
        {problem ? <Problem>{problem}</Problem> : null}
        <div>
          <Button type="submit" variant="danger" size="sm" busy={busy} busyLabel={/* i18n: On the Take … off button while it works. Keep it short. */ intl.formatMessage({ id: "ebw3xnvc", defaultMessage: "Taking it off…" })}>
            {intl.formatMessage(
              // i18n: Button in Your account that stops your account signing in through the identity provider. {provider} is its name (“Acme ID”). Keep it short.
              { id: "fwreamxw", defaultMessage: "Take {provider} off" },
              { provider },
            )}
          </Button>
        </div>
      </form>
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
      title={/* i18n: Heading of the Your account section that signs you out of every browser. */ intl.formatMessage({ id: "bfx2mf1s", defaultMessage: "Sign out everywhere" })}
      description={/* i18n: Under the Sign out everywhere heading in Your account: when to use it. */ intl.formatMessage({ id: "l4rcs8rf", defaultMessage: "For a lost laptop, or a browser you signed in on and can’t reach now." })}
    >
      <div>
        <Button variant="secondary" onClick={() => setConfirming(true)}>
          {/* i18n: Button in Your account that asks before signing you out of every browser. Keep it short. */ intl.formatMessage({ id: "yeeso4bo", defaultMessage: "Sign out everywhere…" })}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={/* i18n: Title of the confirmation before signing you out of every browser. */ intl.formatMessage({ id: "es4hpc66", defaultMessage: "Sign out everywhere?" })}
        body={/* i18n: Body of the confirmation before signing you out of every browser. */ intl.formatMessage({ id: "gzz8b5hz", defaultMessage: "Every browser signed in as you is signed out, this one included. Other people stay signed in. Unpublished changes stay as they are." })}
        confirmLabel={/* i18n: Confirm button that signs you out of every browser. Keep it short. */ intl.formatMessage({ id: "f99n264h", defaultMessage: "Sign out everywhere" })}
        cancelLabel={/* i18n: The safe button in the confirmation before signing you out everywhere. Keep it short. */ intl.formatMessage({ id: "lo1fcivk", defaultMessage: "Stay signed in" })}
        busyLabel={/* i18n: On the Sign out everywhere button while it signs out. Keep it short. */ intl.formatMessage({ id: "x4jjnkcu", defaultMessage: "Signing out…" })}
        errorTitle={/* i18n: Above the server's reason when signing out everywhere failed. */ intl.formatMessage({ id: "txutrbtk", defaultMessage: "Couldn’t sign out everywhere" })}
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

/** The theme and the appearance for someone who doesn't look after the editor's settings: theirs, in this browser only. */
function Appearance() {
  const intl = useIntl();
  const theme = useUi((s) => s.theme);
  // i18n: Label of the light, dark or match-the-computer choice in Your account (a glossary term), for people who don't look after the editor's settings.
  const appearance = intl.formatMessage({ id: "pmpxc4ts", defaultMessage: "Appearance" });
  return (
    <Section id="appearance" title={/* i18n: Heading of the Your account section with the theme and appearance (glossary terms), kept in this browser. */ intl.formatMessage({ id: "gzk34o9j", defaultMessage: "Theme and appearance" })}>
      <ThemeField hint={/* i18n: Hint under the theme choice in Your account: the choice is this person's own, kept in this browser. */ intl.formatMessage({ id: "b48vg0yj", defaultMessage: "Yours, kept in this browser" })} />
      <Field
        label={appearance}
        group
        hint={
          /* i18n: Hint under Appearance in Your account. “Match my system” is the label of one of its choices: use the same words. */
          intl.formatMessage({ id: "vmtgmo3q", defaultMessage: "Kept in this browser. Match my system follows your computer’s light or dark setting" })
        }
      >
        <SegmentedControl<ThemeSetting> label={appearance} value={theme} options={[...THEME_OPTIONS]} onChange={chooseTheme} />
      </Field>
    </Section>
  );
}

export function AccountScreen() {
  const intl = useIntl();
  // i18n: The Your account screen's name (a glossary term): its breadcrumb, window title and heading.
  const title = intl.formatMessage({ id: "w3d5y2wa", defaultMessage: "Your account" });
  useTopBar({ crumbs: [{ label: title }] });
  const account = useAccount();
  const may = useMay();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const install = hostedInstall(useMeta((s) => s.meta));
  const provider = install?.provider?.name ?? null;
  // With passwords off, linking and choosing a password are done on the server.
  const passwordsOn = install?.signInWith !== "provider";
  if (!account) return <NotYours />;
  return (
    <div className="app-screen">
      <div className="app-screen__inner app-settings">
        <PageHeader
          title={title}
          description={
            account.email || account.name
              ? intl.formatMessage(
                  // i18n: Under the Your account heading. {who} is your e-mail, or your name when you have no e-mail.
                  { id: "owp0iqgb", defaultMessage: "Signed in as {who}." },
                  { who: account.email || account.name },
                )
              : intl.formatMessage(
                  // i18n: Under the Your account heading, for an account with neither an e-mail nor a name: your role. Owner, Editor and Contributor are role names.
                  { id: "pink81cr", defaultMessage: "Signed in as {role, select, owner {Owner} editor {Editor} other {Contributor}}." },
                  { role: account.role },
                )
          }
          actions={
            <Button
              variant="secondary"
              busy={signingOut}
              busyLabel={/* i18n: On the Sign out button in Your account while it signs out. Keep it short. */ intl.formatMessage({ id: "clperthj", defaultMessage: "Signing out" })}
              onClick={() => {
                setSigningOut(true);
                signOut()
                  .then(() => navigate("/login", { replace: true }))
                  .catch((caught: unknown) => notify({ tone: "danger", title: /* i18n: Toast title when signing out failed. The server's reason follows. */ intl.formatMessage({ id: "i0978dcd", defaultMessage: "Couldn’t sign out" }), body: errorShape(caught).message }))
                  .finally(() => setSigningOut(false));
              }}
            >
              {/* i18n: Button in Your account that signs you out of this browser. Keep it short. */ intl.formatMessage({ id: "hesxtqud", defaultMessage: "Sign out" })}
            </Button>
          }
        />
        <div className="app-settings__sections">
          <You account={account} />
          <Role account={account} />
          {account.viaProvider ? null : <Password />}
          {provider && passwordsOn && !account.viaProvider ? <ConnectProvider provider={provider} /> : null}
          {provider && passwordsOn && account.viaProvider && account.sessionKind === "recovery" ? <RemoveProvider provider={provider} /> : null}
          <SignOutEverywhere />
          <LanguageSection />
          {may("PATCH /api/settings") ? null : <Appearance />}
        </div>
      </div>
    </div>
  );
}
