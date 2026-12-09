/**
 * "Forgot your password?" on the sign-in page. When the server e-mails links the
 * person asks for a link themselves, and the page always ends on the same
 * sentence, sent or not — so it can't be used to find out who has an
 * account. Without it, an owner makes the link.
 */
import { useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import { PASSWORD_LINK_MINUTES } from "@galley/core/install/accounts";
import { api, errorShape } from "@/lib/api";
import { message } from "@/lib/intl";
import { Button, Field, Input } from "@/ui";
import { emailProblem } from "./logic";

/* i18n: On the sign-in page after asking for a new-password link. Said the same whether or not the address has an account, so
   nobody can find out who has one. */
export const FORGOT_SENT = message({ id: "elqkbgs3", defaultMessage: "If that address has an account here, a link is on its way." });
/* i18n: On the sign-in page under "Forgot your password?", when the server can't e-mail links. "This editor" is the hosted app,
   not the Editor role; an owner is a person with the Owner role. */
export const FORGOT_ASK_OWNER = message({ id: "rsvqgom5", defaultMessage: "Ask an owner of this editor for a new-password link. It lets you choose a new password once." });

export function ForgotPassword({ emailAvailable, initialEmail, onBack }: { emailAvailable: boolean; initialEmail: string; onBack: () => void }) {
  const intl = useIntl();
  const [email, setEmail] = useState(initialEmail);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  // The server has the last word: one that doesn't e-mail links says so, even if the page thought otherwise.
  const [canEmail, setCanEmail] = useState(emailAvailable);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = emailProblem(email);
    if (issue) {
      setProblem(issue);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const answer = await api("POST /api/auth/forgot", { body: { email: email.trim().toLowerCase() } });
      if (answer.emailAvailable) setSent(true);
      else setCanEmail(false);
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const back = (
    <p className="app-login__body g-hint">
      <button type="button" className="app-link-button" onClick={onBack}>
        {/* i18n: Link-style button under the forgotten-password form: back to the sign-in form. Keep it short. */ intl.formatMessage({ id: "c4qd2tbk", defaultMessage: "Back to sign in" })}
      </button>
    </p>
  );
  const title = <h1 className="app-login__title">{/* i18n: Heading of the forgotten-password form on the sign-in page. */ intl.formatMessage({ id: "rmuq83tm", defaultMessage: "Forgot your password?" })}</h1>;

  if (!canEmail) {
    return (
      <>
        {title}
        <p className="app-login__body">{intl.formatMessage(FORGOT_ASK_OWNER)}</p>
        {back}
      </>
    );
  }
  if (sent) {
    return (
      <>
        <h1 className="app-login__title">{/* i18n: Heading on the sign-in page after asking for a new-password link. */ intl.formatMessage({ id: "ghy1f4b9", defaultMessage: "Check your e-mail." })}</h1>
        <p className="app-login__body" role="status">
          {intl.formatMessage(FORGOT_SENT)}
        </p>
        <p className="app-login__body g-hint">
          {intl.formatMessage(
            // i18n: Under “Check your e-mail.” on the sign-in page. {minutes} is how long a new-password link works (60). "This editor" is the hosted app; an owner is a person with the Owner role.
            { id: "idfjrirg", defaultMessage: "The link works once, within {minutes, plural, one {# minute} other {# minutes}}. If nothing arrives, ask an owner of this editor for one." },
            { minutes: PASSWORD_LINK_MINUTES },
          )}
        </p>
        {back}
      </>
    );
  }
  return (
    <form className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
      {title}
      <p className="app-login__body">{/* i18n: Under “Forgot your password?” on the sign-in page. */ intl.formatMessage({ id: "myag9a69", defaultMessage: "Give the e-mail you sign in with. A link to choose a new password is sent there." })}</p>
      <Field label={/* i18n: Field label in the forgotten-password form: the e-mail the person signs in with. */ intl.formatMessage({ id: "yb6f85js", defaultMessage: "E-mail" })} error={problem ?? undefined}>
        <Input type="email" autoComplete="username" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} data-autofocus autoFocus />
      </Field>
      <Button type="submit" variant="primary" block busy={busy} busyLabel={/* i18n: On the Send the link button while the new-password link is asked for. Keep it short. */ intl.formatMessage({ id: "bicku897", defaultMessage: "Sending" })}>
        {/* i18n: Button in the forgotten-password form: asks for a new-password link by e-mail. Keep it short. */ intl.formatMessage({ id: "a3nv9xo0", defaultMessage: "Send the link" })}
      </Button>
      {back}
    </form>
  );
}
