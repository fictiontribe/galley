/**
 * The owner of an install set up before accounts existed has no name or
 * e-mail yet. Right after signing in they are asked, once, for both (and the
 * current password, which changing an e-mail needs). "Not now" lets them on;
 * the question comes back the next time the app is opened.
 *
 * Someone who has an e-mail but no name is asked for the name alone: they
 * accepted an invitation with a name someone here already has (nothing at
 * the door says so; it is said here, to a member), or their name held
 * nothing a reader can see.
 */
import { useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import { useLocation } from "react-router-dom";
import { create } from "zustand";
import { api, errorShape, setNameNeededHandler } from "@/lib/api";
import { message } from "@/lib/intl";
import { useAccount } from "@/lib/may";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { SETUP_PATH } from "@/lib/hosted";
import { Button, Dialog, Field, Input } from "@/ui";
import { Problem } from "@/features/install/parts";
import { completeKind, emailProblem, linkKindAt, nameProblem } from "./logic";

/** "Not now", for as long as this page is open: in memory on purpose, so the question comes back next time. */
const useLater = create<{ later: boolean; setLater: (later: boolean) => void }>((set) => ({ later: false, setLater: (later) => set({ later }) }));

// Publishing is refused until the account has a name (the server says so in words): the question comes back at once, "Not now" or not.
setNameNeededHandler(() => useLater.getState().setLater(false));

// i18n: Title of the dialog that asks the owner of an editor set up before accounts for their name and e-mail, right after they sign in.
export const COMPLETE_TITLE = message({ id: "gld6h7je", defaultMessage: "Add your name and e-mail" });
// i18n: Title of the dialog that asks someone whose account has no name for one, right after they sign in.
export const NAME_TITLE = message({ id: "ydvn92xk", defaultMessage: "Choose your name" });

export function CompleteAccountPrompt() {
  const intl = useIntl();
  const account = useAccount();
  const location = useLocation();
  const later = useLater((s) => s.later);
  const setLater = useLater((s) => s.setLater);
  // Null until typed in: what the account already has shows meanwhile.
  const [name, setName] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [problems, setProblems] = useState<{ name?: string; email?: string; password?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Not over first run, sign-in or a one-time link: those pages have their own question.
  const elsewhere = location.pathname === "/login" || location.pathname === SETUP_PATH || linkKindAt(location.pathname) !== null;
  const open = Boolean(account?.incomplete) && !later && !elsewhere;
  if (!account) return null;
  const nameOnly = completeKind(account) === "name";
  // i18n: Field label in the dialog that asks for a name after signing in: the person's own name.
  const nameLabel = intl.formatMessage({ id: "zxbu7la3", defaultMessage: "Name" });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextName = name ?? account.name;
    const nextEmail = email ?? account.email;
    const found = nameOnly
      ? { name: nameProblem(nextName) ?? undefined }
      : {
          name: nameProblem(nextName) ?? undefined,
          email: emailProblem(nextEmail) ?? undefined,
          password: password ? undefined : /* i18n: Error under Current password in the dialog that asks for a name and e-mail, when it is empty. */ intl.formatMessage({ id: "b0piuwfj", defaultMessage: "Enter the password you signed in with." }),
        };
    setProblems(found);
    if (Object.values(found).some(Boolean)) return;
    setBusy(true);
    setProblem(null);
    try {
      await api("PATCH /api/account", { body: nameOnly ? { name: nextName.trim() } : { name: nextName.trim(), email: nextEmail.trim().toLowerCase(), password } });
      setPassword("");
      await useMeta.getState().load();
      // i18n: Toast title after saving the name (and e-mail) asked for right after signing in.
      const title = intl.formatMessage({ id: "m6ap602j", defaultMessage: "Saved" });
      notify(nameOnly ? { tone: "success", title } : { tone: "success", title, body: /* i18n: Toast body after the owner of an editor set up before accounts added their name and e-mail. */ intl.formatMessage({ id: "neb788lr", defaultMessage: "From now on, sign in with your email and password." }) });
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => setLater(true)}
      title={intl.formatMessage(nameOnly ? NAME_TITLE : COMPLETE_TITLE)}
      dismissible={!busy}
      footer={
        <>
          <Button variant="secondary" onClick={() => setLater(true)} disabled={busy}>
            {/* i18n: Button in the dialog that asks for a name (and e-mail) after signing in: closes it; it asks again the next time the app opens. Keep it short. */ intl.formatMessage({ id: "zoho2tmh", defaultMessage: "Not now" })}
          </Button>
          <Button type="submit" form="complete-account-form" variant="primary" busy={busy} busyLabel={/* i18n: On the Save button of the dialog that asks for a name, while it saves. Keep it short. */ intl.formatMessage({ id: "t9d5bgnt", defaultMessage: "Saving…" })}>
            {/* i18n: Button that saves the name (and e-mail) asked for after signing in. Keep it short. */ intl.formatMessage({ id: "rm314w6b", defaultMessage: "Save" })}
          </Button>
        </>
      }
    >
      <form id="complete-account-form" className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
        {nameOnly ? (
          <>
            <p className="install-note">
              {
                /* i18n: In the dialog that asks someone whose account has no name for one. "This editor" is the hosted app, not the Editor role; a version is what each publish saves (Version history). */
                intl.formatMessage({ id: "p22xag72", defaultMessage: "Your account has no name yet. Choose one: it’s what this editor shows, and what the versions you publish carry, so publishing waits until you have. A name someone else here already has can’t be used; add something that tells the two of you apart, such as a middle initial." })
              }
            </p>
            <Field label={nameLabel} error={problems.name}>
              <Input value={name ?? account.name} autoComplete="name" onChange={(event) => setName(event.target.value)} data-autofocus />
            </Field>
          </>
        ) : (
          <>
            <p className="install-note">
              {
                /* i18n: In the dialog that asks the owner of an editor set up before accounts for their name and e-mail. "This editor" is the hosted app, not the Editor role. */
                intl.formatMessage({ id: "am28vv2q", defaultMessage: "People now sign in to this editor with their own e-mail and password, and each version they publish carries their own name. Add yours: you’ll sign in with this e-mail from now on, and you can invite others. Your password stays the same." })
              }
            </p>
            <div className="app-form-row">
              <Field label={nameLabel} error={problems.name}>
                <Input value={name ?? account.name} autoComplete="name" onChange={(event) => setName(event.target.value)} data-autofocus />
              </Field>
              <Field label={/* i18n: Field label in the dialog that asks for a name and e-mail: the e-mail to sign in with. */ intl.formatMessage({ id: "gmro0ddc", defaultMessage: "E-mail" })} error={problems.email}>
                <Input type="email" value={email ?? account.email} autoComplete="email" spellCheck={false} onChange={(event) => setEmail(event.target.value)} />
              </Field>
            </div>
            <Field
              label={/* i18n: Field label in the dialog that asks for a name and e-mail: the password the person signs in with. */ intl.formatMessage({ id: "mbl9ikug", defaultMessage: "Current password" })}
              hint={/* i18n: Hint under Current password in the dialog that asks for a name and e-mail. */ intl.formatMessage({ id: "c14jp3da", defaultMessage: "The one you just signed in with" })}
              error={problems.password}
            >
              <Input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </Field>
          </>
        )}
        {problem ? <Problem>{problem}</Problem> : null}
      </form>
    </Dialog>
  );
}
