import { useEffect, useRef, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { api, isApiFailure } from "@/lib/api";
import { exchangeToken } from "@/lib/auth";
import { hostedInstall } from "@/lib/hosted";
import { safeNext } from "@/lib/session";
import { useMeta } from "@/lib/stores/meta";
import { Button, buttonClass, Field, Input, Logo } from "@/ui";
import { loginBody, loginProblem, providerRefusal } from "@/features/accounts/logic";
import { ForgotPassword } from "@/features/accounts/ForgotPassword";

/**
 * Hosted mode: your e-mail and password (or, on an install from before
 * accounts, the password alone), and, where the install has an identity
 * provider, its button above them. Local mode: the session link printed when
 * the app started (or its token pasted here).
 */
export function LoginScreen() {
  const intl = useIntl();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const meta = useMeta((s) => s.meta);
  const reload = useMeta((s) => s.load);
  const [secret, setSecret] = useState("");
  const [email, setEmail] = useState("");
  const [forgot, setForgot] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // First run not finished: the password may not exist yet. Someone who chose it already can still sign in.
  const [signInAnyway, setSignInAnyway] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const emailInput = useRef<HTMLInputElement>(null);

  // i18n: Window title of the sign-in screen. The product name follows it.
  const title = intl.formatMessage({ id: "ut1dmwt4", defaultMessage: "Sign in" });
  useEffect(() => {
    document.title = meta ? `${title} · ${meta.brand.productName}` : "";
  }, [meta, title]);
  // Not on a change of language: words arriving late must not take the caret from a field someone is typing in.
  useEffect(() => {
    (emailInput.current ?? input.current)?.focus();
  }, [meta, signInAnyway, forgot]);

  if (!meta) return null;
  if (meta.authenticated) return <Navigate to={next} replace />;
  const hosted = meta.mode === "hosted";
  const install = hostedInstall(meta);
  const signInWith = install?.signInWith;
  // Signing in through the identity provider: a top-level navigation, never a fetch. A refusal comes back as ?signin=<why>.
  const provider = hosted ? install?.provider : undefined;
  const refused = provider ? providerRefusal(params.get("signin"), provider.name, params.get("at")) : null;
  const byEmail = hosted && signInWith === "email";
  const wrong = byEmail
    ? /* i18n: Error under the sign-in form on a hosted editor when the e-mail and password match no account. */ intl.formatMessage({ id: "jnw3psdn", defaultMessage: "That e-mail and password don’t match an account here. Try again." })
    : /* i18n: Error under the sign-in form on a hosted editor that has one shared password (no accounts) when it is wrong. */ intl.formatMessage({ id: "psuitezg", defaultMessage: "That password isn’t right. Try again." });
  // First run left half-way: the password exists, so this is the ordinary sign-in, and first run carries on after it.
  const unfinished = Boolean(install?.setupNeeded && install.passwordSet === true);
  const notSetUp = Boolean(install?.setupNeeded) && !unfinished && !signInAnyway;
  if (notSetUp) {
    return (
      <main className="app-login">
        <div className="g-sheet g-crop app-login__sheet">
          <div className="app-login__brand">
            <Logo />
            <span className="g-brand__name">{meta.brand.productName}</span>
          </div>
          <h1 className="app-login__title">
            {/* i18n: Heading of the sign-in screen of a hosted editor whose one-time setup (first run) hasn't been done. */ intl.formatMessage({ id: "w284oo8l", defaultMessage: "This editor isn’t set up yet." })}
          </h1>
          <p className="app-login__body">
            {/* i18n: Text under “This editor isn’t set up yet.”. The setup link is a link that works once and opens the editor's first run; owner is a role. */ intl.formatMessage({
              id: "njymevhs",
              defaultMessage:
                "No one can sign in until someone sets it up. Whoever runs the server has the setup link: it was printed when the editor started. Open that link to create the owner’s account and connect the site.",
            })}
          </p>
          <p className="app-login__body g-hint">
            {intl.formatMessage(
              /* i18n: Small print under it, for someone who did the setup already. The text between <button> and
                 </button> is a button that shows the sign-in form. Keep the button's words short. */
              { id: "ijf9cz4t", defaultMessage: "Already set it up? <button>Sign in</button>" },
              {
                button: (chunks) => (
                  <button type="button" className="app-link-button" onClick={() => setSignInAnyway(true)}>
                    {chunks}
                  </button>
                ),
              },
            )}
          </p>
        </div>
      </main>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const missing = hosted
      ? loginProblem(signInWith, email, secret.trim() ? secret : "")
      : secret.trim()
        ? null
        : /* i18n: Error under the session link field when it is empty. The session link is the one this app printed (in the terminal) when it started. */ intl.formatMessage({ id: "i92banjw", defaultMessage: "Paste the session link." });
    if (missing) {
      setError(missing);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (hosted) {
        await api("POST /api/auth/login", { body: loginBody(signInWith, email, secret) });
      } else {
        const token = secret.includes("token=") ? (new URL(secret, window.location.origin).searchParams.get("token") ?? "") : secret.trim();
        if (!(await exchangeToken(token))) throw new Error("rejected");
      }
      const fresh = await reload();
      if (fresh?.authenticated) navigate(next, { replace: true });
      else setError(hosted ? wrong : /* i18n: Error under the session link field when the link pasted is an old one. The app prints a new link (in the terminal) each time it starts. */ intl.formatMessage({ id: "kkcad1h9", defaultMessage: "That link has expired. Use the newest one the app printed when it started." }));
    } catch (caught) {
      // A wrong e-mail and a wrong password get one and the same answer; anything else (offline, too many tries) is the server's own sentence.
      if (isApiFailure(caught) && (caught.offline || (hosted && caught.status !== 401 && caught.status !== 400))) setError(caught.shape.message);
      else setError(hosted ? wrong : /* i18n: Error under the session link field when the link pasted isn't one this app made. The app prints a new link (in the terminal) each time it starts. */ intl.formatMessage({ id: "d2b6wzuk", defaultMessage: "That link isn’t valid. Use the newest one the app printed when it started." }));
    } finally {
      setBusy(false);
    }
  };

  // Passwords off: the provider's button is the one way in.
  if (provider && signInWith === "provider") {
    return (
      <main className="app-login">
        <div className="g-sheet g-crop app-login__sheet">
          <div className="app-login__brand">
            <Logo />
            <span className="g-brand__name">{meta.brand.productName}</span>
          </div>
          <h1 className="app-login__title">
            {/* i18n: Heading of the sign-in screen of a hosted editor. */ intl.formatMessage({ id: "ygd0fbdo", defaultMessage: "Sign in to edit." })}
          </h1>
          <p className="app-login__body">
            {intl.formatMessage(
              // i18n: Text under “Sign in to edit.” when the only way in is the organization's sign-in service. {provider} is its name, such as Okta or Google.
              { id: "t8wqp9o6", defaultMessage: "Sign in with your account at {provider}." },
              { provider: provider.name },
            )}
          </p>
          {refused ? (
            <p className="app-login__body app-login__refused" role="alert">
              {refused}
            </p>
          ) : null}
          <a className={buttonClass("primary", "md", "g-btn--block")} href={`/api/auth/oidc/start?return=${encodeURIComponent(next)}`}>
            {intl.formatMessage(
              // i18n: Button that signs in through the organization's sign-in service. {provider} is its name, such as Okta or Google.
              { id: "u5nkre7k", defaultMessage: "Sign in with {provider}" },
              { provider: provider.name },
            )}
          </a>
        </div>
      </main>
    );
  }

  if (forgot && byEmail) {
    return (
      <main className="app-login">
        <div className="g-sheet g-crop app-login__sheet">
          <div className="app-login__brand">
            <Logo />
            <span className="g-brand__name">{meta.brand.productName}</span>
          </div>
          <ForgotPassword emailAvailable={Boolean(install?.passwordEmail)} initialEmail={email} onBack={() => setForgot(false)} />
        </div>
      </main>
    );
  }

  return (
    <main className="app-login">
      <form className="g-sheet g-crop app-login__sheet" onSubmit={submit} noValidate>
        <div className="app-login__brand">
          <Logo />
          <span className="g-brand__name">{meta.brand.productName}</span>
        </div>
        <h1 className="app-login__title">
          {hosted
            ? /* i18n: Heading of the sign-in screen of a hosted editor. */ intl.formatMessage({ id: "el8y6rly", defaultMessage: "Sign in to edit." })
            : /* i18n: Heading of the screen that asks for the session link, the link this app printed (in the terminal) when it started on this computer. */ intl.formatMessage({
                id: "u32666w1",
                defaultMessage: "Open with your session link.",
              })}
        </h1>
        <p className="app-login__body">
          {provider
            ? intl.formatMessage(
                /* i18n: Text under “Sign in to edit.” when there are two ways in: the organization's sign-in service, or
                   an e-mail and password from an invitation. {provider} is the service's name, such as Okta or Google.
                   Owner is a role. */
                { id: "dg2jfn0j", defaultMessage: "Sign in with your account at {provider}. If an owner invited you instead, use the e-mail and password you chose." },
                { provider: provider.name },
              )
            : byEmail
              ? /* i18n: Text under “Sign in to edit.” on a hosted editor with accounts. Owner is a role. */ intl.formatMessage({
                  id: "i9j0ywgo",
                  defaultMessage: "Sign in with your e-mail and the password you chose. To get in, ask an owner of this editor for an invitation.",
                })
              : hosted
                ? /* i18n: Text under “Sign in to edit.” on a hosted editor that has one shared password (no accounts). */ intl.formatMessage({
                    id: "huvj175n",
                    defaultMessage: "This app is protected by a password. Ask whoever set it up if you don’t have it.",
                  })
                : /* i18n: Text under “Open with your session link.”. The link is the one this app printed (in the terminal) when it started. */ intl.formatMessage({
                    id: "u7jdmjyz",
                    defaultMessage: "For safety, this app only opens from the link it printed when it started. Open that link, or paste it here.",
                  })}
        </p>
        {unfinished ? (
          <p className="app-login__body g-hint">
            {/* i18n: Small print on the sign-in screen when the editor's one-time setup (first run) was left half-way. */ intl.formatMessage({
              id: "uzixm6av",
              defaultMessage: "Setting up this editor isn’t finished. It carries on where it was left once you sign in.",
            })}
          </p>
        ) : null}
        {refused ? (
          <p className="app-login__body app-login__refused" role="alert">
            {refused}
          </p>
        ) : null}
        {provider ? (
          <>
            <a className={buttonClass("primary", "md", "g-btn--block")} href={`/api/auth/oidc/start?return=${encodeURIComponent(next)}`}>
              {intl.formatMessage(
                // i18n: Button that signs in through the organization's sign-in service. {provider} is its name, such as Okta or Google.
                { id: "nws2lbsl", defaultMessage: "Sign in with {provider}" },
                { provider: provider.name },
              )}
            </a>
            <p className="app-login__body g-hint">
              {byEmail
                ? /* i18n: Small print between the sign-in service's button and the e-mail and password fields below it. */ intl.formatMessage({ id: "qfvtpz2b", defaultMessage: "Or with your e-mail and password:" })
                : /* i18n: Small print between the sign-in service's button and the shared password field below it. */ intl.formatMessage({ id: "vbkhlcfo", defaultMessage: "Or with the password:" })}
            </p>
          </>
        ) : null}
        {byEmail ? (
          <Field label={/* i18n: Label of the e-mail field on the sign-in screen. */ intl.formatMessage({ id: "ay76vtrh", defaultMessage: "E-mail" })}>
            <Input ref={emailInput} type="email" autoComplete="username" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
        ) : null}
        <Field
          label={
            hosted
              ? /* i18n: Label of the password field on the sign-in screen. */ intl.formatMessage({ id: "ya189iho", defaultMessage: "Password" })
              : /* i18n: Label of the field for the session link, the link this app printed (in the terminal) when it started. */ intl.formatMessage({ id: "p7no561i", defaultMessage: "Session link" })
          }
          hint={
            hosted
              ? undefined
              : /* i18n: Hint under the Session link field: the token at the end of the link can be pasted on its own. */ intl.formatMessage({ id: "ws7j30d2", defaultMessage: "The code at the end of the link works too" })
          }
          error={error ?? undefined}
        >
          <Input
            ref={input}
            type={hosted ? "password" : "text"}
            autoComplete={hosted ? "current-password" : "off"}
            spellCheck={false}
            mono={!hosted}
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
          />
        </Field>
        <Button
          type="submit"
          variant={provider ? "secondary" : "primary"}
          block
          busy={busy}
          busyLabel={
            hosted
              ? /* i18n: The Sign in button's label while it signs in. Keep it short. */ intl.formatMessage({ id: "b4rvkioq", defaultMessage: "Signing in" })
              : /* i18n: The Open button's label while it checks the session link. Keep it short. */ intl.formatMessage({ id: "bydsc2q0", defaultMessage: "Opening" })
          }
        >
          {hosted
            ? /* i18n: Button that signs in with the e-mail and password (or the shared password). Keep it short. */ intl.formatMessage({ id: "pixmhh13", defaultMessage: "Sign in" })
            : /* i18n: Button that opens this app with the session link pasted. Keep it short. */ intl.formatMessage({ id: "z5i46nkg", defaultMessage: "Open" })}
        </Button>
        {byEmail ? (
          <p className="app-login__body g-hint">
            <button type="button" className="app-link-button" onClick={() => setForgot(true)}>
              {/* i18n: Link-style button under the sign-in form that starts setting a new password. */ intl.formatMessage({ id: "xtfji6s8", defaultMessage: "Forgot your password?" })}
            </button>
          </p>
        ) : null}
      </form>
    </main>
  );
}
