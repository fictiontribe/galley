/**
 * /join and /new-password — where a one-time link lands: an invitation, or a
 * link to choose a new password. Public, like /login. The code rides in the
 * address's fragment and leaves the address bar at once; the page checks it,
 * says what it is for, asks for a name (invitations) and a password, then
 * signs this browser in. A link that can't be used gets one calm page.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useIntl, type IntlShape } from "react-intl";
import { useLocation, useNavigate } from "react-router-dom";
import { MIN_INSTALL_PASSWORD_LENGTH } from "@galley/core/install/types";
import type { AccountRole, LinkPreview } from "@galley/core/install/accounts";
import { roleMayCall } from "@galley/core/install/route-access";
import { api, errorShape, isApiFailure } from "@/lib/api";
import { disconnectEvents } from "@/lib/events";
import { message } from "@/lib/intl";
import { clearQueries } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { Button, ErrorState, Field, Input, Logo, Skeleton } from "@/ui";
import { passwordProblem } from "@/features/install/logic";
import { Problem } from "@/features/install/parts";
import { linkKindAt, nameProblem, takeLinkCode, timeLeft } from "./logic";
import "./accounts.css";

/** What the name is for, true to the role the invitation gives: only a role that publishes puts its name on versions. */
function nameHint(intl: IntlShape, role: AccountRole | undefined): string {
  return role && !roleMayCall(role, "POST /api/sites/:siteId/publish")
    ? /* i18n: Hint under Your name when accepting an invitation as a Contributor (who doesn't publish). "This editor" is the hosted app, not the Editor role. */ intl.formatMessage({ id: "muodd297", defaultMessage: "The others who use this editor see it" })
    : /* i18n: Hint under Your name when accepting an invitation for a role that publishes: the name is shown with each version they publish. */ intl.formatMessage({ id: "iuug21n1", defaultMessage: "It goes with everything you publish" });
}

type Stage = { at: "checking" } | { at: "refused" } | { at: "wait" } | { at: "failed"; error: unknown } | { at: "ready"; preview: LinkPreview };

/**
 * A link that is used, taken back, run out or unknown: the server answers
 * 404 with one sentence for each, and this page says the same for each.
 * Nothing else means the link is bad — too many tries (429) means wait.
 */
export function isRefusal(error: unknown): boolean {
  return isApiFailure(error) && error.status === 404;
}

/** Too many tries from this address: the link may be fine, so the page says to wait rather than that the link is bad. */
export function isWait(error: unknown): boolean {
  return isApiFailure(error) && error.status === 429;
}

// i18n: On the page a one-time link (an invitation or a new-password link) opens, after too many tries from this address.
export const LINK_WAIT = message({ id: "oxaozmwx", defaultMessage: "Too many tries from here. Wait a minute, then try again." });

function Sheet({ children }: { children: ReactNode }) {
  const brand = useMeta((s) => s.meta?.brand);
  return (
    <main className="app-login">
      <div className="g-sheet g-crop app-login__sheet">
        <div className="app-login__brand">
          <Logo />
          <span className="g-brand__name">{brand?.productName}</span>
        </div>
        {children}
      </div>
    </main>
  );
}

function LinkWait({ onRetry }: { onRetry: () => void }) {
  const intl = useIntl();
  return (
    <>
      <h1 className="app-login__title">{/* i18n: Heading of the one-time link page after too many tries from this address. */ intl.formatMessage({ id: "c4oniaa0", defaultMessage: "Wait a minute." })}</h1>
      <p className="app-login__body" role="status">
        {intl.formatMessage(LINK_WAIT)}
      </p>
      <Button variant="primary" block onClick={onRetry}>
        {/* i18n: Button on the one-time link page after too many tries: checks the link again. Keep it short. */ intl.formatMessage({ id: "kbkgm4v7", defaultMessage: "Try again" })}
      </Button>
    </>
  );
}

export function LinkRefused() {
  const intl = useIntl();
  return (
    <>
      <h1 className="app-login__title">{/* i18n: Heading of the page a one-time link (an invitation or a new-password link) opens when the link can't be used. */ intl.formatMessage({ id: "cvsfcl14", defaultMessage: "This link can’t be used." })}</h1>
      <p className="app-login__body">{/* i18n: Under “This link can’t be used.” */ intl.formatMessage({ id: "jmub3t1m", defaultMessage: "It may have been used already, taken back, or run out of time. Ask whoever sent it for a new one." })}</p>
    </>
  );
}

function LinkForm({ code, preview, onRefused }: { code: string; preview: LinkPreview; onRefused: () => void }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const invitation = preview.kind === "invitation";
  // The server's way back in, for someone who signs in through the identity provider or with passwords off: no password is asked for.
  const signIn = preview.kind === "sign-in";
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [problems, setProblems] = useState<{ name?: string; password?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = { name: invitation ? (nameProblem(name) ?? undefined) : undefined, password: signIn ? undefined : (passwordProblem(password, again) ?? undefined) };
    setProblems(found);
    if (found.name || found.password) return;
    setBusy(true);
    setProblem(null);
    const wasSignedIn = Boolean(useMeta.getState().meta?.authenticated);
    try {
      await api("POST /api/auth/link", { body: { code, ...(signIn ? {} : { password }), ...(invitation ? { name: name.trim() } : {}) } });
      setPassword("");
      setAgain("");
      if (wasSignedIn) {
        // This browser was someone else a moment ago: start clean, as them.
        window.location.assign("/");
        return;
      }
      disconnectEvents();
      clearQueries();
      await useMeta.getState().load();
      navigate("/", { replace: true });
    } catch (caught) {
      if (isRefusal(caught)) onRefused();
      else setProblem(isWait(caught) ? intl.formatMessage(LINK_WAIT) : errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const role = preview.role;
  const strong = (chunks: ReactNode[]) => <strong>{chunks}</strong>;
  return (
    <form className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
      <h1 className="app-login__title">
        {invitation
          ? /* i18n: Heading of the page an invitation link opens. */ intl.formatMessage({ id: "npbhuoqu", defaultMessage: "You’re invited." })
          : signIn
            ? /* i18n: Heading of the page a sign-in link opens (a link whoever runs the server made to let someone back in). */ intl.formatMessage({ id: "p2fcajav", defaultMessage: "Sign in." })
            : /* i18n: Heading of the page a new-password link opens. */ intl.formatMessage({ id: "o6wbbkl7", defaultMessage: "Choose a new password." })}
      </h1>
      {invitation ? (
        <p className="app-login__body">
          {preview.invitedBy
            ? role
              ? intl.formatMessage(
                  /* i18n: On the page an invitation link opens. {inviter} is the name of the person who invited them; {email} is the
                     invited address; {role} is the role the invitation gives (Owner, Editor and Contributor are role names). */
                  { id: "kjb87mrx", defaultMessage: "{inviter} invited <strong>{email}</strong> to edit this site as <strong>{role, select, owner {Owner} editor {Editor} other {Contributor}}</strong>." },
                  { inviter: preview.invitedBy, email: preview.email, role, strong },
                )
              : intl.formatMessage(
                  // i18n: On the page an invitation link opens. {inviter} is the name of the person who invited them; {email} is the invited address.
                  { id: "asib7vz6", defaultMessage: "{inviter} invited <strong>{email}</strong> to edit this site." },
                  { inviter: preview.invitedBy, email: preview.email, strong },
                )
            : role
              ? intl.formatMessage(
                  // i18n: On the page an invitation link opens, when who invited them isn't known. {email} is the invited address; {role} is the role it gives (Owner, Editor and Contributor are role names).
                  { id: "umsmppmi", defaultMessage: "This invitation is for <strong>{email}</strong> as <strong>{role, select, owner {Owner} editor {Editor} other {Contributor}}</strong>." },
                  { email: preview.email, role, strong },
                )
              : intl.formatMessage(
                  // i18n: On the page an invitation link opens, when who invited them isn't known. {email} is the invited address.
                  { id: "e8nh6n3w", defaultMessage: "This invitation is for <strong>{email}</strong>." },
                  { email: preview.email, strong },
                )}
        </p>
      ) : signIn ? (
        <p className="app-login__body">
          {preview.email
            ? intl.formatMessage(
                // i18n: On the page a sign-in link opens: a link whoever runs the server made to let someone back in without a password. {email} is the account's e-mail.
                { id: "yyhiwx08", defaultMessage: "For <strong>{email}</strong>. Whoever runs the server made this link to let you back in. It signs you in once, without a password, and changes nothing else." },
                { email: preview.email, strong },
              )
            : /* i18n: On the page a sign-in link opens: a link whoever runs the server made to let someone back in without a password. */ intl.formatMessage({ id: "cnagnjkv", defaultMessage: "Whoever runs the server made this link to let you back in. It signs you in once, without a password, and changes nothing else." })}
        </p>
      ) : (
        <p className="app-login__body">
          {intl.formatMessage(
            // i18n: On the page a new-password link opens. {email} is the account's e-mail.
            { id: "u2heg89x", defaultMessage: "For <strong>{email}</strong>. Your old password works until you choose this one." },
            { email: preview.email, strong },
          )}
        </p>
      )}
      {invitation && role ? (
        <p className="app-login__body g-hint">
          {intl.formatMessage(
            /* i18n: On the page an invitation link opens: the role it gives, then what that role may do. Owner, Editor and Contributor
               are role names (Editor is the role, not the app); "the server page" is the hosted editor's People and server page; Proof
               and the inbox are screens of the app. Each line also shows on its own under the role's name elsewhere: keep the same words. */
            { id: "z6oxux18", defaultMessage: "{role, select, owner {Owner: Everything, including the people who can sign in, stored keys, backups and the server page.} editor {Editor: Edits the site, checks changes in Proof, publishes, and reads the inbox.} other {Contributor: Edits the site and sees changes in Proof. An editor or owner publishes them.}}" },
            { role },
          )}
        </p>
      ) : null}
      {invitation ? (
        <Field label={/* i18n: Field label on the page an invitation link opens: the invited person's own name. */ intl.formatMessage({ id: "umi4ie8i", defaultMessage: "Your name" })} hint={nameHint(intl, role)} error={problems.name}>
          <Input ref={first} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
      ) : null}
      {signIn ? null : (
        <>
          <input type="email" autoComplete="username" value={preview.email} readOnly hidden />
          <Field
            label={
              invitation
                ? /* i18n: Field label on the page an invitation link opens: the password the new account will sign in with. */ intl.formatMessage({ id: "ng2eirzl", defaultMessage: "Password" })
                : /* i18n: Field label on the page a new-password link opens. */ intl.formatMessage({ id: "g7qvyd1u", defaultMessage: "New password" })
            }
            hint={intl.formatMessage(
              // i18n: Hint under the password field on the page a one-time link opens. {count} is the shortest length a password may have (12).
              { id: "ry78p86c", defaultMessage: "At least {count, plural, one {# character} other {# characters}}" },
              { count: MIN_INSTALL_PASSWORD_LENGTH },
            )}
            error={problems.password}
          >
            <Input ref={invitation ? undefined : first} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
          <Field label={/* i18n: Field label on the page a one-time link opens: the password typed a second time, to check it. */ intl.formatMessage({ id: "d47doqpu", defaultMessage: "The same password again" })}>
            <Input type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
          </Field>
        </>
      )}
      {problem ? <Problem>{problem}</Problem> : null}
      <Button
        type="submit"
        variant="primary"
        block
        busy={busy}
        busyLabel={
          invitation
            ? /* i18n: On the Join button while the invitation is accepted. Keep it short. */ intl.formatMessage({ id: "c7ymcchw", defaultMessage: "Joining…" })
            : signIn
              ? /* i18n: On the Sign in button of a sign-in link's page while it signs in. Keep it short. */ intl.formatMessage({ id: "m23e4lcx", defaultMessage: "Signing in…" })
              : /* i18n: On the Save password button while the new password is saved. Keep it short. */ intl.formatMessage({ id: "rt7964pr", defaultMessage: "Saving…" })
        }
      >
        {invitation
          ? /* i18n: Button that accepts an invitation and makes the account. Keep it short. */ intl.formatMessage({ id: "ur01iqyp", defaultMessage: "Join" })
          : signIn
            ? /* i18n: Button on a sign-in link's page: signs in once without a password. Keep it short. */ intl.formatMessage({ id: "w87lohne", defaultMessage: "Sign in" })
            : /* i18n: Button on a new-password link's page: saves the new password. Keep it short. */ intl.formatMessage({ id: "dlnmviwz", defaultMessage: "Save password" })}
      </Button>
      <p className="app-login__body g-hint">
        {intl.formatMessage(
          // i18n: At the foot of the page a one-time link opens. {when} is how long until it stops working, as Intl says it: “in 7 days”, “in 45 minutes”, or “now”.
          { id: "fg3oxxcg", defaultMessage: "This link stops working {when}, or once it’s used." },
          { when: timeLeft(preview.expiresAt) },
        )}
      </p>
    </form>
  );
}

export function LinkScreen() {
  const intl = useIntl();
  const location = useLocation();
  const meta = useMeta((s) => s.meta);
  const kind = linkKindAt(location.pathname);
  const [code] = useState(() => takeLinkCode());
  const [stage, setStage] = useState<Stage>(() => (code ? { at: "checking" } : { at: "refused" }));

  const check = useCallback(async () => {
    if (!code) return;
    setStage({ at: "checking" });
    try {
      const preview = await api("POST /api/auth/link/check", { body: { code } });
      // A link opened at the other page's address is still the link it is.
      setStage({ at: "ready", preview });
    } catch (caught) {
      setStage(isRefusal(caught) ? { at: "refused" } : isWait(caught) ? { at: "wait" } : { at: "failed", error: caught });
    }
  }, [code]);

  useEffect(() => {
    void check();
  }, [check]);

  const title =
    kind === "password"
      ? /* i18n: Window title of the page a new-password link opens. The product name follows it. */ intl.formatMessage({ id: "s25r46u0", defaultMessage: "New password" })
      : kind === "sign-in"
        ? /* i18n: Window title of the page a sign-in link opens. The product name follows it. */ intl.formatMessage({ id: "ypta7t0y", defaultMessage: "Sign in" })
        : /* i18n: Window title of the page an invitation link opens. The product name follows it. */ intl.formatMessage({ id: "mm23j8eu", defaultMessage: "Join" });
  useEffect(() => {
    if (meta) document.title = `${title} · ${meta.brand.productName}`;
  }, [meta, title]);

  if (!meta) return null;
  let body: ReactNode;
  if (stage.at === "checking") {
    body = (
      <div aria-busy="true" className="app-form-stack">
        <Skeleton width={220} height={28} />
        <Skeleton lines={2} height={14} />
      </div>
    );
  } else if (stage.at === "refused") body = <LinkRefused />;
  else if (stage.at === "wait") body = <LinkWait onRetry={() => void check()} />;
  else if (stage.at === "failed") body = <ErrorState compact title={/* i18n: Above the reason when the page a one-time link opens couldn't check the link. */ intl.formatMessage({ id: "sygbp6l3", defaultMessage: "Couldn’t check this link" })} error={stage.error} onRetry={() => void check()} />;
  else body = <LinkForm code={code ?? ""} preview={stage.preview} onRefused={() => setStage({ at: "refused" })} />;
  return <Sheet>{body}</Sheet>;
}
