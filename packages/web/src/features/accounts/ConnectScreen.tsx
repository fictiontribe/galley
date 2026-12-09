/**
 * /account/connect — where linking your account to the identity provider
 * comes back to: whom the provider signed in (the e-mail only when it
 * confirmed it; otherwise its name for the person and their subject), and
 * Connect or Cancel. Nothing is bound until Connect; two accounts are never
 * merged. With no provider set up, or nothing waiting, there is nothing to
 * connect: an empty page with the way back, and no request at all without a
 * provider.
 */
import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate } from "react-router-dom";
import type { PendingLinkView } from "@galley/core/install/accounts";
import { useTopBar } from "@/app/chrome";
import { api, errorShape, isApiFailure } from "@/lib/api";
import { disconnectEvents } from "@/lib/events";
import { hostedInstall } from "@/lib/hosted";
import { clearQueries } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { Button, EmptyState, PageHeader, buttonClass } from "@/ui";
import { Problem } from "@/features/install/parts";

export function ConnectScreen() {
  const intl = useIntl();
  useTopBar({
    crumbs: [
      { label: /* i18n: Breadcrumb back to the Your account screen (a screen name). */ intl.formatMessage({ id: "vzcw1qin", defaultMessage: "Your account" }), to: "/account" },
      { label: /* i18n: Breadcrumb and window title of the page that confirms connecting your account to the identity provider. */ intl.formatMessage({ id: "ery6elzy", defaultMessage: "Connect" }) },
    ],
  });
  const navigate = useNavigate();
  const provider = hostedInstall(useMeta((s) => s.meta))?.provider?.name ?? null;
  const [pending, setPending] = useState<PendingLinkView | null>(null);
  const [nothingWaiting, setNothingWaiting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<"connect" | "cancel" | null>(null);

  useEffect(() => {
    if (!provider) return;
    api("GET /api/auth/oidc/link/pending")
      .then(setPending)
      .catch((caught: unknown) => {
        if (isApiFailure(caught) && caught.status === 404) setNothingWaiting(true);
        else setProblem(errorShape(caught).message);
      });
  }, [provider]);

  const answer = async (connect: boolean) => {
    setBusy(connect ? "connect" : "cancel");
    setProblem(null);
    try {
      await api("POST /api/auth/oidc/link/confirm", { body: { connect } });
      if (connect) {
        // Every session of the account ended; this browser has a new one, through the provider.
        disconnectEvents();
        clearQueries();
        await useMeta.getState().load();
        notify({
          tone: "success",
          title: pending
            ? intl.formatMessage(
                // i18n: Toast title after connecting your account to the identity provider. {provider} is its name (“Acme ID”).
                { id: "odoceku7", defaultMessage: "Connected with {provider}" },
                { provider: pending.provider },
              )
            : /* i18n: Toast title after connecting your account to the identity provider, when its name isn't known. */ intl.formatMessage({ id: "xxlru5pg", defaultMessage: "Connected with the provider" }),
          body: /* i18n: Toast body after connecting your account to the identity provider: you sign in there from now on. */ intl.formatMessage({ id: "tz0d6qko", defaultMessage: "You sign in there from now on. Your password here no longer works, and your other browsers were signed out." }),
        });
      }
      navigate("/account", { replace: true });
    } catch (caught) {
      setProblem(errorShape(caught).message);
      setBusy(null);
    }
  };

  if (!provider || nothingWaiting) {
    return (
      <div className="app-screen app-screen--center">
        <EmptyState
          title={/* i18n: Heading of the connect page when no sign-in through the identity provider is waiting to be connected. */ intl.formatMessage({ id: "cfevbh0w", defaultMessage: "Nothing to connect." })}
          body={/* i18n: Under “Nothing to connect.” */ intl.formatMessage({ id: "murtj7v0", defaultMessage: "No sign-in is waiting to be connected to your account." })}
          mark="reg"
          actions={
            <Link className={buttonClass("secondary")} to="/account">
              {/* i18n: Button back to the Your account screen. Keep it short. */ intl.formatMessage({ id: "m32wb00o", defaultMessage: "Back to your account" })}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="app-screen">
      <div className="app-screen__inner app-settings">
        <PageHeader
          title={
            pending
              ? intl.formatMessage(
                  // i18n: Heading of the page that confirms connecting your account to the identity provider. {provider} is its name (“Acme ID”).
                  { id: "ea1085z9", defaultMessage: "Connect with {provider}?" },
                  { provider: pending.provider },
                )
              : /* i18n: Heading of the page that confirms connecting your account to the identity provider, while it loads. */ intl.formatMessage({ id: "bvnlh0pb", defaultMessage: "Connect" })
          }
        />
        {problem ? <Problem>{problem}</Problem> : null}
        {pending ? (
          <div className="app-form-stack">
            <p className="app-login__body">
              {pending.email
                ? intl.formatMessage(
                    // i18n: On the page that confirms connecting your account to the identity provider: whom it signed in. {provider} is its name (“Acme ID”); {email} is the e-mail it confirmed.
                    { id: "i4biordf", defaultMessage: "{provider} signed in <strong>{email}</strong>." },
                    { provider: pending.provider, email: pending.email, strong: (chunks) => <strong>{chunks}</strong> },
                  )
                : pending.name
                  ? intl.formatMessage(
                      /* i18n: On the page that confirms connecting your account to the identity provider: whom it signed in, when it
                         confirmed no e-mail. {provider} is its name (“Acme ID”), twice; {name} is its name for the person; {subject} is its
                         id for them (code, keep it as it is). */
                      { id: "itmhorze", defaultMessage: "{provider} signed in <strong>{name}</strong> (subject <code>{subject}</code>). {provider} hasn’t confirmed an e-mail for this account." },
                      { provider: pending.provider, name: pending.name, subject: pending.subject, strong: (chunks) => <strong>{chunks}</strong>, code: (chunks) => <code>{chunks}</code> },
                    )
                  : intl.formatMessage(
                      /* i18n: On the page that confirms connecting your account to the identity provider, when it gave neither a name nor
                         a confirmed e-mail. {provider} is its name (“Acme ID”), twice; {subject} is its id for the person (code, keep it as
                         it is). */
                      { id: "wq8c53rp", defaultMessage: "{provider} signed in someone (subject <code>{subject}</code>). {provider} hasn’t confirmed an e-mail for this account." },
                      { provider: pending.provider, subject: pending.subject, code: (chunks) => <code>{chunks}</code> },
                    )}
            </p>
            <p className="app-login__body">
              {pending.keepsOwner
                ? intl.formatMessage(
                    /* i18n: On the page that confirms connecting your account to the identity provider, for the last owner who can sign
                       in: they stay an Owner whatever role the provider gives. {provider} is its name (“Acme ID”); {role} is the role it
                       gives. Owner, Editor and Contributor are role names. */
                    { id: "tejw0uur", defaultMessage: "You stay Owner: you’re the last owner who can sign in here, though {provider} says {role, select, owner {Owner} editor {Editor} other {Contributor}}." },
                    { provider: pending.provider, role: pending.role },
                  )
                : intl.formatMessage(
                    /* i18n: On the page that confirms connecting your account to the identity provider: the role you'll have, which it
                       gives. {provider} is its name (“Acme ID”). Owner, Editor and Contributor are role names. */
                    { id: "vjkb8h93", defaultMessage: "You’ll be {role, select, owner {Owner} editor {Editor} other {Contributor}} here, as {provider} says." },
                    { provider: pending.provider, role: pending.role },
                  )}
            </p>
            <p className="g-hint">
              {
                /* i18n: Under the role, on the page that confirms connecting your account to the identity provider. "It" is the identity provider. */
                intl.formatMessage({ id: "zm4ibci4", defaultMessage: "Connect only if that is you. From then on you sign in with it, your password here stops working, and you’re signed out everywhere else." })
              }
            </p>
            <div className="app-form-row">
              <Button
                variant="primary"
                busy={busy === "connect"}
                busyLabel={/* i18n: On the Connect button while the account is connected. Keep it short. */ intl.formatMessage({ id: "j8dgglgm", defaultMessage: "Connecting…" })}
                disabled={busy !== null}
                onClick={() => void answer(true)}
              >
                {/* i18n: Button that connects your account to the identity provider. Keep it short. */ intl.formatMessage({ id: "mei9da24", defaultMessage: "Connect" })}
              </Button>
              <Button
                variant="secondary"
                busy={busy === "cancel"}
                busyLabel={/* i18n: On the Cancel button while connecting is called off. Keep it short. */ intl.formatMessage({ id: "dqdfj8iv", defaultMessage: "Cancelling…" })}
                disabled={busy !== null}
                onClick={() => void answer(false)}
              >
                {/* i18n: Button that calls off connecting your account to the identity provider. Keep it short. */ intl.formatMessage({ id: "o1le5hs4", defaultMessage: "Cancel" })}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
