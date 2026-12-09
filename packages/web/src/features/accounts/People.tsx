/**
 * People, on the Install page (owners): who can sign in and as what, open
 * invitations, custom roles, and what an owner does about each person —
 * change their role, switch them off or on, make a new-password link, sign
 * them out, remove them. One-time links are shown once, at the moment they
 * are made. The server is the judge of what is allowed (the last owner, your
 * own account); its refusals are shown in its own words.
 */
import { useEffect, useId, useState, type FormEvent } from "react";
import { useIntl, type IntlShape } from "react-intl";
import { Link, useNavigate } from "react-router-dom";
import { ACCOUNT_ROLES, customRoleOf, type Account, type AccountRole, type CustomRole, type Invitation, type OneTimeLink, type PeopleAccount, type RemovedPerson } from "@galley/core/install/accounts";
import { hostedInstall } from "@/lib/hosted";
import { api, errorShape } from "@/lib/api";
import { disconnectEvents } from "@/lib/events";
import { relativeTime, saidAsDate } from "@/lib/format";
import { message } from "@/lib/intl";
import { ROLE_LINES, roleName, useAccount } from "@/lib/may";
import { clearQueries, useQuery } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, ConfirmDialog, Dialog, ErrorState, Field, IconButton, Input, Menu, Select, Skeleton, buttonClass, cx, type SelectOption } from "@/ui";
import { Problem } from "@/features/install/parts";
import { CustomRoles, shownLine } from "./CustomRoles";
import { emailProblem, personLabel, roleLabel, timeLeft } from "./logic";
import { LinkOnce, Section } from "./parts";
import "./accounts.css";

export const peopleKey = () => ["people"] as const;

/** People.emailAvailable is false: the server can't e-mail links (it needs outgoing e-mail and its own public address, which is what the guide covers). True for either one missing. */
/* i18n: In People, when the server can't e-mail one-time links (invitations, new-password links). "This editor" is the hosted
   app, not the Editor role; the guide is its documentation for whoever runs the server. */
export const NO_EMAIL_LINE = message({ id: "hzc6job0", defaultMessage: "This server doesn’t e-mail links, so copy each one and send it yourself. Whoever runs the server can have it e-mail them — the guide to running this editor says how." });

const CUSTOM = "custom:";

/** The roles to choose from: `builtIn`, then each custom role on one of them, as “Marketing (Editor)”. */
function roleOptions(builtIn: readonly AccountRole[], roles: readonly CustomRole[]): SelectOption[] {
  return [...builtIn.map((role) => ({ value: role, label: roleName(role) })), ...roles.filter((role) => builtIn.includes(role.base)).map((role) => ({ value: CUSTOM + role.id, label: roleLabel(role.base, role) }))];
}

/** The choice that is someone's (or an invitation's) now: their custom role while it holds, else their role. */
function roleValue(holder: { role: AccountRole; customRoleId?: string }, roles: readonly CustomRole[]): string {
  const custom = customRoleOf(holder, roles);
  return custom ? CUSTOM + custom.id : holder.role;
}

/** What a choice sends: a role, or a custom role (whose base becomes the role). */
function chosen(value: string): { role: AccountRole } | { customRoleId: string } {
  return value.startsWith(CUSTOM) ? { customRoleId: value.slice(CUSTOM.length) } : { role: value as AccountRole };
}

/** A one-time link that has just been made, to show once. */
interface Shown {
  title: string;
  who: string;
  link: OneTimeLink;
  kind: "invitation" | "password";
}

function LinkDialog({ shown, onClose }: { shown: Shown | null; onClose: () => void }) {
  const intl = useIntl();
  return (
    <Dialog
      open={shown !== null}
      onClose={onClose}
      title={shown?.title ?? ""}
      footer={
        <Button variant="primary" onClick={onClose} data-autofocus>
          {/* i18n: Button that closes the dialog showing a one-time link just made, in People. Keep it short. */ intl.formatMessage({ id: "mdsek0ey", defaultMessage: "Done" })}
        </Button>
      }
    >
      {shown ? <LinkOnce link={shown.link} who={shown.who} kind={shown.kind} /> : null}
    </Dialog>
  );
}

/** "Change e-mail…" for someone else: the address they sign in with and new-password links go to. The server's refusals are shown as it words them. */
function EmailDialog({ person, onClose, onChanged }: { person: Account | null; onClose: () => void; onChanged: () => void }) {
  const intl = useIntl();
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setEmail(person?.email ?? "");
    setProblem(null);
  }, [person?.id]);
  const name = person ? personLabel(person) : "";
  const title = intl.formatMessage(
    // i18n: Title (and screen-reader name of the form) of the People dialog that changes someone else's e-mail. {name} is their name or e-mail.
    { id: "t1f7xrsi", defaultMessage: "Change {name}’s e-mail" },
    { name },
  );

  const save = async () => {
    if (!person) return;
    const issue = emailProblem(email);
    if (issue) {
      setProblem(issue);
      return;
    }
    const next = email.trim().toLowerCase();
    if (next === person.email) {
      onClose();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await api("PATCH /api/people/:accountId", { params: { accountId: person.id }, body: { email: next } });
      notify({
        tone: "success",
        title: intl.formatMessage(
          // i18n: Toast title after changing someone's e-mail in People. {name} is their name (or their old e-mail); {email} is the new e-mail.
          { id: "mfn7mkgw", defaultMessage: "{name}’s e-mail is {email} now" },
          { name, email: next },
        ),
        body: /* i18n: Toast body after changing someone's e-mail in People. Links are one-time links (invitations, new-password links). */ intl.formatMessage({ id: "dw687toy", defaultMessage: "They sign in with it from now on. Links made for them before don’t work any more." }),
      });
      onChanged();
      onClose();
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={person !== null}
      onClose={onClose}
      size="sm"
      title={title}
      description={/* i18n: Under the title of the People dialog that changes someone else's e-mail. */ intl.formatMessage({ id: "nnijxjhk", defaultMessage: "The address they sign in with, and where a new-password link is sent." })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Button in the dialog that changes someone's e-mail: closes it without changing anything. Keep it short. */ intl.formatMessage({ id: "dayzjtr3", defaultMessage: "Keep it" })}
          </Button>
          <Button variant="primary" busy={busy} busyLabel={/* i18n: On the Change e-mail button while it saves. Keep it short. */ intl.formatMessage({ id: "obahn7jv", defaultMessage: "Saving…" })} onClick={() => void save()}>
            {/* i18n: Button that saves someone's new e-mail, in People. Keep it short. */ intl.formatMessage({ id: "vzw9peac", defaultMessage: "Change e-mail" })}
          </Button>
        </>
      }
    >
      <form
        className="app-form-stack"
        noValidate
        aria-label={title}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field label={/* i18n: Field label in the dialog that changes someone's e-mail: their new e-mail. */ intl.formatMessage({ id: "qs3vgfhh", defaultMessage: "E-mail" })} error={problem ?? undefined}>
          <Input type="email" autoComplete="off" spellCheck={false} value={email} /* i18n-ignore: a sample address. */ placeholder="name@example.com" onChange={(event) => setEmail(event.target.value)} data-autofocus />
        </Field>
      </form>
    </Dialog>
  );
}

function InviteForm({ roles, onInvited }: { roles: CustomRole[]; onInvited: (invitation: Invitation, link: OneTimeLink) => void }) {
  const intl = useIntl();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("editor");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      const made = await api("POST /api/people/invitations", { body: { email: email.trim().toLowerCase(), ...chosen(role) } });
      setEmail("");
      onInvited(made.invitation, made.link);
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="app-form-stack accounts-invite" onSubmit={(event) => void submit(event)} noValidate aria-label={/* i18n: Screen-reader name of the invite form in People. */ intl.formatMessage({ id: "cyfd1kr4", defaultMessage: "Invite someone" })}>
      <Field label={/* i18n: Field label in People's invite form. */ intl.formatMessage({ id: "dyoltbo4", defaultMessage: "E-mail of the person to invite" })}>
        <Input type="email" autoComplete="off" spellCheck={false} value={email} /* i18n-ignore: a sample address. */ placeholder="name@example.com" onChange={(event) => setEmail(event.target.value)} />
      </Field>
      <fieldset className="app-fieldset">
        <legend className="g-label">{/* i18n: Label over the roles to choose from in People's invite form. */ intl.formatMessage({ id: "mnu02bc0", defaultMessage: "Role" })}</legend>
        <div className="accounts-roles">
          {roleOptions(ACCOUNT_ROLES, roles).map((option) => {
            const custom = roles.find((candidate) => CUSTOM + candidate.id === option.value);
            return (
              <label key={option.value} className={cx("app-model", role === option.value && "app-model--checked")}>
                <input type="radio" name="invite-role" value={option.value} className="app-model__radio" checked={role === option.value} onChange={() => setRole(option.value)} />
                <span className="app-model__text">
                  <span className="app-model__name">{option.label}</span>
                  <span className="app-model__blurb">{custom ? shownLine(intl, custom) : intl.formatMessage(ROLE_LINES[option.value as AccountRole])}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {problem ? <Problem>{problem}</Problem> : null}
      <div>
        <Button type="submit" variant="secondary" size="sm" icon="plus" busy={busy} busyLabel={/* i18n: On the Invite button while the invitation is made. Keep it short. */ intl.formatMessage({ id: "zxvtiyc4", defaultMessage: "Inviting…" })}>
          {/* i18n: Button in People's invite form that makes the invitation. Keep it short. */ intl.formatMessage({ id: "cpx8elp9", defaultMessage: "Invite" })}
        </Button>
      </div>
    </form>
  );
}

/** What People can offer on this install: the identity provider's name, if one is set up, and whether passwords are off. */
interface Ways {
  provider: string | null;
  passwordsOff: boolean;
}

interface RowProps {
  person: PeopleAccount;
  roles: CustomRole[];
  ways: Ways;
  me: boolean;
  onChanged: () => void;
  onProblem: (message: string | null) => void;
  onLink: (shown: Shown) => void;
  onRemove: (person: PeopleAccount) => void;
  onEmail: (person: Account) => void;
}

function PersonRow({ person, roles, ways, me, onChanged, onProblem, onLink, onRemove, onEmail }: RowProps) {
  const intl = useIntl();
  const hintId = useId();
  const [busy, setBusy] = useState(false);
  const name = personLabel(person);
  // Someone who signs in through the provider: their role and e-mail come from it, and they never get a password here.
  const viaProvider = Boolean(ways.provider && person.subject);
  // The provider sets their role: only the custom roles built on it are theirs to be given here.
  const options = roleOptions(viaProvider ? [person.role] : ACCOUNT_ROLES, roles);
  const custom = customRoleOf(person, roles);
  const current = roleLabel(person.role, custom);
  const actions = intl.formatMessage(
    // i18n: Screen-reader name (and menu label) of the button beside someone in People's list that opens what an owner can do about them. {name} is their name or e-mail. Keep it short.
    { id: "i6a1tgtx", defaultMessage: "What to do about {name}" },
    { name },
  );

  /** Run an action; the server's refusal is shown in its words, and the list is read again either way. */
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    onProblem(null);
    try {
      await action();
    } catch (caught) {
      onProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const changeRole = (value: string) =>
    run(async () => {
      const choice = chosen(value);
      // Their own role, for someone the provider sets it for: the custom role comes off and the role stays as the provider gave it.
      await api("PATCH /api/people/:accountId", { params: { accountId: person.id }, body: viaProvider && "role" in choice ? { customRoleId: null } : choice });
      const given = "customRoleId" in choice ? roles.find((role) => role.id === choice.customRoleId) : undefined;
      notify({
        tone: "success",
        title:
          "role" in choice
            ? intl.formatMessage(
                // i18n: Toast title after changing someone's role in People. {name} is their name or e-mail. Owner, Editor and Contributor are role names.
                { id: "qj60mf13", defaultMessage: "{name}’s role is {role, select, owner {Owner} editor {Editor} other {Contributor}} now" },
                { name, role: choice.role },
              )
            : intl.formatMessage(
                // i18n: Toast title after giving someone a custom role in People. {name} is their name or e-mail; {role} is the custom role, as “Marketing (Editor)”.
                { id: "fn0d31oj", defaultMessage: "{name}’s role is {role} now" },
                { name, role: given ? roleLabel(given.base, given) : "" },
              ),
      });
    });

  return (
    <tr className={cx(person.disabled && "accounts-row--off")}>
      <th scope="row">
        <span className="accounts-person">
          <span className="accounts-person__name">
            {person.name || <span className="g-faint">{/* i18n: In People's list, in place of the name of someone whose account has none yet. */ intl.formatMessage({ id: "ascdklb5", defaultMessage: "No name yet" })}</span>}
            {me ? <Badge mark={null}>{/* i18n: Badge beside your own name in People's list. Keep it very short. */ intl.formatMessage({ id: "vfulm1a7", defaultMessage: "You" })}</Badge> : null}
            {person.disabled ? <Badge tone="warning" mark={null}>{/* i18n: Badge beside someone in People's list whose account an owner switched off. Keep it short. */ intl.formatMessage({ id: "efw5aul7", defaultMessage: "Switched off" })}</Badge> : null}
          </span>
          <span className="accounts-person__email">
            {viaProvider
              ? person.email
                ? intl.formatMessage(
                    // i18n: Under the name of someone in People's list who signs in through the identity provider. {provider} is its name (“Acme ID”); {subject} is its id for them (keep it as it is); {email} is their e-mail.
                    { id: "hoq97970", defaultMessage: "Signs in with {provider} ({subject}) · {email}" },
                    { provider: ways.provider ?? "", subject: person.subject ?? "", email: person.email },
                  )
                : intl.formatMessage(
                    // i18n: Under the name of someone in People's list who signs in through the identity provider, with no e-mail. {provider} is its name (“Acme ID”); {subject} is its id for them (keep it as it is).
                    { id: "qsuv90tt", defaultMessage: "Signs in with {provider} ({subject})" },
                    { provider: ways.provider ?? "", subject: person.subject ?? "" },
                  )
              : person.email || /* i18n: In People's list, in place of the e-mail of someone whose account has none yet. */ intl.formatMessage({ id: "z83gatx9", defaultMessage: "No e-mail yet" })}
          </span>
        </span>
      </th>
      <td>
        {me ? (
          // Your own role, switching yourself off and removing yourself are another owner's to do: the server refuses them from you.
          <span
            className="accounts-own-role"
            title={
              viaProvider
                ? intl.formatMessage(
                    // i18n: Tooltip on your own role in People's list when the identity provider sets it. {provider} is its name (“Acme ID”).
                    { id: "g6wt1goo", defaultMessage: "Set at {provider}" },
                    { provider: ways.provider ?? "" },
                  )
                : /* i18n: Tooltip on your own role in People's list: you can't change it yourself. An owner is a person with the Owner role. */ intl.formatMessage({ id: "as2cixmn", defaultMessage: "Another owner can change your role" })
            }
          >
            {current}
          </span>
        ) : viaProvider && options.length < 2 ? (
          <span
            className="accounts-own-role"
            title={intl.formatMessage(
              // i18n: Tooltip on the role of someone in People's list whose role the identity provider sets. {provider} is its name (“Acme ID”).
              { id: "e4pgedry", defaultMessage: "{provider} sets it with each sign-in" },
              { provider: ways.provider ?? "" },
            )}
          >
            {custom
              ? intl.formatMessage(
                  // i18n: The role of someone in People's list whose role the identity provider sets. {role} is their custom role, as “Marketing (Editor)”; {provider} is the provider's name (“Acme ID”).
                  { id: "vf57r8n5", defaultMessage: "{role}, set at {provider}" },
                  { role: current, provider: ways.provider ?? "" },
                )
              : intl.formatMessage(
                  // i18n: The role of someone in People's list whose role the identity provider sets. {provider} is its name (“Acme ID”). Owner, Editor and Contributor are role names.
                  { id: "oiscccrk", defaultMessage: "{role, select, owner {Owner} editor {Editor} other {Contributor}}, set at {provider}" },
                  { role: person.role, provider: ways.provider ?? "" },
                )}
          </span>
        ) : (
          <span className="accounts-person">
            <Select
              aria-label={intl.formatMessage(
                // i18n: Screen-reader name of the role choice beside someone in People's list. {name} is their name or e-mail.
                { id: "wtc3x6b1", defaultMessage: "Role of {name}" },
                { name },
              )} aria-describedby={viaProvider ? hintId : undefined} value={roleValue(person, roles)} options={options} disabled={busy} onChange={(value) => void changeRole(value)} />
            {viaProvider ? (
              <span className="accounts-person__email" id={hintId}>
                {intl.formatMessage(
                  // i18n: Under the role choice of someone who signs in through the identity provider: only custom roles with the access it gave them are offered. {provider} is its name, “Acme ID”.
                  { id: "e4mppcx5", defaultMessage: "Access set at {provider}" },
                  { provider: ways.provider ?? "" },
                )}
              </span>
            ) : null}
          </span>
        )}
      </td>
      <td className="accounts-when">{person.lastSeenAt ? relativeTime(person.lastSeenAt) : /* i18n: In People's Last signed in column, for someone who never signed in. */ intl.formatMessage({ id: "fyvfesmw", defaultMessage: "Not yet" })}</td>
      <td className="accounts-actions">
        {me ? (
          <Link className={buttonClass("quiet", "sm")} to="/account">
            {/* i18n: Link beside your own row in People's list: opens the Your account screen (a screen name). Keep it short. */ intl.formatMessage({ id: "u4qo3jnr", defaultMessage: "Your account" })}
          </Link>
        ) : (
          <Menu
            label={actions}
            placement="bottom-end"
            items={[
              ...(viaProvider || ways.passwordsOff
                ? []
                : [
              {
                id: "password-link",
                label: /* i18n: Item in the menu beside someone in People: makes a one-time link for them to choose a new password. Keep it short. */ intl.formatMessage({ id: "csxt52rl", defaultMessage: "New-password link" }),
                icon: "key" as const,
                onSelect: () =>
                  void run(async () => {
                    const link = await api("POST /api/people/:accountId/password-link", { params: { accountId: person.id } });
                    onLink({
                      title: intl.formatMessage(
                        // i18n: Title of the People dialog that shows a new-password link just made. {name} is the person's name or e-mail.
                        { id: "jbzipz2o", defaultMessage: "A new-password link for {name}" },
                        { name },
                      ),
                      who: name,
                      link,
                      kind: "password",
                    });
                  }),
              },
              ]),
              ...(viaProvider ? [] : [{ id: "email", label: /* i18n: Item in the menu beside someone in People: opens the dialog that changes their e-mail. Keep it short. */ intl.formatMessage({ id: "rjt41oac", defaultMessage: "Change e-mail…" }), icon: "person" as const, onSelect: () => onEmail(person) }]),
              {
                id: "sign-out",
                label: /* i18n: Item in the menu beside someone in People: signs them out of every browser. Keep it short. */ intl.formatMessage({ id: "xgejugbk", defaultMessage: "Sign out" }),
                icon: "undo",
                onSelect: () =>
                  void run(async () => {
                    await api("POST /api/people/:accountId/sign-out", { params: { accountId: person.id } });
                    notify({
                      tone: "neutral",
                      title: intl.formatMessage(
                        // i18n: Toast title after signing someone out in People. {name} is their name or e-mail.
                        { id: "xmr54g2n", defaultMessage: "{name} is signed out" },
                        { name },
                      ),
                      body: /* i18n: Toast body after signing someone out in People. */ intl.formatMessage({ id: "nxsf4mcs", defaultMessage: "Every browser signed in as them is signed out. They can sign in again." }),
                    });
                  }),
              },
              {
                id: "switch",
                // For someone who signs in through the provider, switching off is how they are removed.
                label: person.disabled
                  ? /* i18n: Item in the menu beside someone switched off in People: lets them sign in again. Keep it short. */ intl.formatMessage({ id: "fbm9svaa", defaultMessage: "Switch on" })
                  : viaProvider
                    ? /* i18n: Item in the menu beside someone who signs in through the identity provider: switching them off is how they are removed. Keep it short. */ intl.formatMessage({ id: "aaz29ndd", defaultMessage: "Remove (switch off)" })
                    : /* i18n: Item in the menu beside someone in People: stops them signing in, keeping their account. Keep it short. */ intl.formatMessage({ id: "vaq8ocp8", defaultMessage: "Switch off" }),
                icon: person.disabled ? "check" : "stop",
                onSelect: () =>
                  void run(async () => {
                    await api("PATCH /api/people/:accountId", { params: { accountId: person.id }, body: { disabled: !person.disabled } });
                    notify({
                      tone: "neutral",
                      title: person.disabled
                        ? intl.formatMessage(
                            // i18n: Toast title after switching someone back on in People. {name} is their name or e-mail.
                            { id: "o6topmxi", defaultMessage: "{name} can sign in again" },
                            { name },
                          )
                        : intl.formatMessage(
                            // i18n: Toast title after switching someone off in People. {name} is their name or e-mail.
                            { id: "t375ots0", defaultMessage: "{name} is switched off" },
                            { name },
                          ),
                      body: person.disabled
                        ? undefined
                        : /* i18n: Toast body after switching someone off in People. An owner is a person with the Owner role. */ intl.formatMessage({ id: "z8safy4w", defaultMessage: "They can’t sign in until an owner switches them on. What they published keeps their name." }),
                    });
                  }),
              },
              // Deleting someone who signs in through the provider is the second step, once they are switched off.
              ...(viaProvider && !person.disabled
                ? []
                : [
                    { kind: "separator" as const, id: "sep" },
                    {
                      id: "remove",
                      label: viaProvider
                        ? /* i18n: Item in the menu beside someone switched off who signed in through the identity provider: asks before deleting their account. Keep it short. */ intl.formatMessage({ id: "s171y5jt", defaultMessage: "Delete…" })
                        : /* i18n: Item in the menu beside someone in People: asks before removing them. Keep it short. */ intl.formatMessage({ id: "rwb5ia9b", defaultMessage: "Remove…" }),
                      icon: "trash" as const,
                      tone: "danger" as const,
                      onSelect: () => onRemove(person),
                    },
                  ]),
            ]}
            trigger={(props) => <IconButton {...props} icon="more" label={actions} size="sm" variant="quiet" disabled={busy} />}
          />
        )}
      </td>
    </tr>
  );
}

/** An open invitation's line under its address: its role, who invited and when, how it was sent, and when it stops working. */
function invitationLine(intl: IntlShape, invitation: Invitation, roles: readonly CustomRole[]): string {
  const values = {
    role: roleLabel(invitation.role, customRoleOf(invitation, roles)),
    inviter: invitation.invitedBy,
    when: relativeTime(invitation.createdAt),
    sent: invitation.emailed ? "emailed" : "other",
    left: timeLeft(invitation.expiresAt),
  };
  return saidAsDate(invitation.createdAt)
    ? intl.formatMessage(
        /* i18n: Under an open invitation's e-mail in People. {role} is the role it gives (“Editor”, or a custom role as “Marketing
           (Editor)”); {inviter} is the name of who invited; {when} is the date and time they did (“12 Mar, 14:05”); then whether the
           link was e-mailed or sent by hand; {left} is how long until it stops working, as Intl says it (“in 7 days”). */
        { id: "hgivicld", defaultMessage: "{role} · invited by {inviter} {when} · {sent, select, emailed {e-mailed} other {sent by hand}} · stops working {left}" },
        values,
      )
    : intl.formatMessage(
        /* i18n: Under an open invitation's e-mail in People. {role} is the role it gives (“Editor”, or a custom role as “Marketing
           (Editor)”); {inviter} is the name of who invited; {when} is how long ago they did (“3 min ago”, “yesterday”); then whether
           the link was e-mailed or sent by hand; {left} is how long until it stops working, as Intl says it (“in 7 days”). */
        { id: "kk0kbp9s", defaultMessage: "{role} · invited by {inviter} {when} · {sent, select, emailed {e-mailed} other {sent by hand}} · stops working {left}" },
        values,
      );
}

function InvitationRow({ invitation, roles, onChanged, onProblem }: { invitation: Invitation; roles: CustomRole[]; onChanged: () => void; onProblem: (message: string | null) => void }) {
  const intl = useIntl();
  const [busy, setBusy] = useState(false);
  return (
    <li className="accounts-invitation">
      <span className="accounts-person">
        <span className="accounts-person__name">{invitation.email}</span>
        <span className="accounts-person__email">{invitationLine(intl, invitation, roles)}</span>
      </span>
      <Button
        size="sm"
        variant="secondary"
        busy={busy}
        busyLabel={/* i18n: On the Take back button while the invitation is taken back. Keep it short. */ intl.formatMessage({ id: "hxrcwcm0", defaultMessage: "Taking back…" })}
        onClick={() => {
          setBusy(true);
          onProblem(null);
          api("DELETE /api/people/invitations/:invitationId", { params: { invitationId: invitation.id } })
            .then(() =>
              notify({
                tone: "neutral",
                title: /* i18n: Toast title after taking an open invitation back in People. */ intl.formatMessage({ id: "koazj9f9", defaultMessage: "Invitation taken back" }),
                body: intl.formatMessage(
                  // i18n: Toast body after taking an open invitation back in People. {email} is the address it was for.
                  { id: "aiubylsf", defaultMessage: "The link sent to {email} doesn’t work any more." },
                  { email: invitation.email },
                ),
              }),
            )
            .catch((caught: unknown) => onProblem(errorShape(caught).message))
            .finally(() => {
              setBusy(false);
              onChanged();
            });
        }}
      >
        {/* i18n: Button beside an open invitation in People: takes it back, so its link stops working. Keep it short. */ intl.formatMessage({ id: "o09b205z", defaultMessage: "Take back" })}
      </Button>
    </li>
  );
}

/** When someone was removed and by whom, after their subject in People's list of the removed. */
function removedLine(intl: IntlShape, removed: RemovedPerson): string {
  const when = relativeTime(removed.removedAt);
  if (saidAsDate(removed.removedAt)) {
    return removed.removedBy
      ? intl.formatMessage(
          // i18n: In People's list of the removed, after someone's id at the identity provider. {when} is the date and time they were removed (“12 Mar, 14:05”); {who} is the name of the owner who removed them.
          { id: "kkq3fstq", defaultMessage: "removed {when} by {who}" },
          { when, who: removed.removedBy },
        )
      : intl.formatMessage(
          // i18n: In People's list of the removed, after someone's id at the identity provider. {when} is the date and time they were removed (“12 Mar, 14:05”).
          { id: "oyq0egad", defaultMessage: "removed {when}" },
          { when },
        );
  }
  return removed.removedBy
    ? intl.formatMessage(
        // i18n: In People's list of the removed, after someone's id at the identity provider. {when} is how long ago they were removed (“3 min ago”, “yesterday”); {who} is the name of the owner who removed them.
        { id: "kcpkzh4r", defaultMessage: "removed {when} by {who}" },
        { when, who: removed.removedBy },
      )
    : intl.formatMessage(
        // i18n: In People's list of the removed, after someone's id at the identity provider. {when} is how long ago they were removed (“3 min ago”, “yesterday”).
        { id: "xnu3wvn1", defaultMessage: "removed {when}" },
        { when },
      );
}

/** Someone removed who signed in through the provider: they can't sign in again until an owner lets them back. */
function RemovedRow({ removed, provider, onChanged, onProblem }: { removed: RemovedPerson; provider: string | null; onChanged: () => void; onProblem: (message: string | null) => void }) {
  const intl = useIntl();
  const [busy, setBusy] = useState(false);

  return (
    <li className="accounts-invitation">
      <span>
        <strong>{removed.subject}</strong>
        <span className="g-hint">
          {" · "}
          {removedLine(intl, removed)}
        </span>
      </span>
      <Button
        size="sm"
        variant="secondary"
        busy={busy}
        busyLabel={/* i18n: On the Let them back button while it works. Keep it short. */ intl.formatMessage({ id: "mq29vipl", defaultMessage: "Letting them back…" })}
        onClick={() => {
          setBusy(true);
          onProblem(null);
          api("DELETE /api/people/tombstones/:removedId", { params: { removedId: removed.id } })
            .then(() =>
              notify({
                tone: "neutral",
                title: intl.formatMessage(
                  // i18n: Toast title after letting a removed person back, in People. {subject} is their id at the identity provider.
                  { id: "wl6ros0y", defaultMessage: "{subject} can come back" },
                  { subject: removed.subject },
                ),
                body: provider
                  ? intl.formatMessage(
                      // i18n: Toast body after letting a removed person back, in People. {provider} is the identity provider's name (“Acme ID”).
                      { id: "pm97acj5", defaultMessage: "Their next sign-in through {provider} makes a new account." },
                      { provider },
                    )
                  : /* i18n: Toast body after letting a removed person back, in People, when the identity provider's name isn't known. */ intl.formatMessage({ id: "t1jcnwgg", defaultMessage: "Their next sign-in through the identity provider makes a new account." }),
              }),
            )
            .catch((caught: unknown) => onProblem(errorShape(caught).message))
            .finally(() => {
              setBusy(false);
              onChanged();
            });
        }}
      >
        {/* i18n: Button beside someone in People's list of the removed: lets them sign in through the identity provider again. Keep it short. */ intl.formatMessage({ id: "in825zmu", defaultMessage: "Let them back" })}
      </Button>
    </li>
  );
}

function SignEveryoneOut() {
  const intl = useIntl();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <div>
        <Button variant="secondary" onClick={() => setConfirming(true)}>
          {/* i18n: Button in People that asks before signing everyone out of this editor. Keep it short. */ intl.formatMessage({ id: "cjkpczds", defaultMessage: "Sign everyone out…" })}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={/* i18n: Title of the confirmation before signing everyone out, in People. */ intl.formatMessage({ id: "fkmzzqkq", defaultMessage: "Sign everyone out?" })}
        body={/* i18n: Body of the confirmation before signing everyone out, in People. "This editor" is the hosted app, not the Editor role. */ intl.formatMessage({ id: "rf7d777m", defaultMessage: "Every browser signed in to this editor is signed out, yours included. Everyone can sign in again with their own e-mail and password. Unpublished changes stay as they are." })}
        confirmLabel={/* i18n: Confirm button that signs everyone out. Keep it short. */ intl.formatMessage({ id: "mftvafje", defaultMessage: "Sign everyone out" })}
        cancelLabel={/* i18n: The safe button in the confirmation before signing everyone out. Keep it short. */ intl.formatMessage({ id: "ym962mfl", defaultMessage: "Keep everyone signed in" })}
        busyLabel={/* i18n: On the Sign everyone out button while it signs everyone out. Keep it short. */ intl.formatMessage({ id: "kap04esy", defaultMessage: "Signing out…" })}
        errorTitle={/* i18n: Above the server's reason when signing everyone out failed. */ intl.formatMessage({ id: "i0rlbqqy", defaultMessage: "Couldn’t sign everyone out" })}
        onConfirm={async () => {
          await api("POST /api/people/sign-out");
          disconnectEvents();
          clearQueries();
          await useMeta.getState().load();
          navigate("/login", { replace: true });
        }}
      />
    </>
  );
}

export function PeopleSection() {
  const intl = useIntl();
  const me = useAccount();
  const people = useQuery(peopleKey(), () => api("GET /api/people"));
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [removing, setRemoving] = useState<PeopleAccount | null>(null);
  const [emailing, setEmailing] = useState<Account | null>(null);
  const install = hostedInstall(useMeta((s) => s.meta));
  const ways: Ways = { provider: install?.provider?.name ?? null, passwordsOff: install?.signInWith === "provider" };
  const refresh = () => void people.refetch();
  const data = people.data;
  const removingViaProvider = Boolean(ways.provider && removing?.subject);
  const removingName = removing ? personLabel(removing) : "";
  const description = ways.passwordsOff
    ? intl.formatMessage(
        // i18n: Under the People heading, when everyone signs in through the identity provider (passwords are off). {provider} is its name (“Acme ID”). "This editor" is the hosted app, not the Editor role.
        { id: "zc7eboh0", defaultMessage: "Everyone who can sign in to this editor. Each person signs in through {provider}, and what they publish carries their name." },
        { provider: ways.provider ?? "" },
      )
    : ways.provider
      ? intl.formatMessage(
          // i18n: Under the People heading, when people sign in through the identity provider or with a password. {provider} is its name (“Acme ID”). "This editor" is the hosted app, not the Editor role.
          { id: "c2hybxz9", defaultMessage: "Everyone who can sign in to this editor. Each person signs in through {provider}, or with their own e-mail and password, and what they publish carries their name." },
          { provider: ways.provider },
        )
      : /* i18n: Under the People heading, when people sign in with their e-mail and password. "This editor" is the hosted app, not the Editor role. */ intl.formatMessage({ id: "rmasic18", defaultMessage: "Everyone who can sign in to this editor. Each person signs in with their own e-mail and password, and what they publish carries their name." });

  return (
    <Section id="people" title={/* i18n: Heading of the People section of the People and server page (a glossary term). */ intl.formatMessage({ id: "akdkfeyq", defaultMessage: "People" })} description={description}>
      {people.loading ? (
        <Skeleton lines={4} height={14} />
      ) : people.status === "error" && !data ? (
        <ErrorState compact title={/* i18n: Above the reason when People's list couldn't be loaded. */ intl.formatMessage({ id: "msjawq8v", defaultMessage: "Couldn’t load the people" })} error={people.error} onRetry={refresh} />
      ) : data ? (
        <>
          {data.emailAvailable ? null : <p className="install-note">{intl.formatMessage(NO_EMAIL_LINE)}</p>}
          <table className="app-table accounts-table">
            <caption className="g-sr">{/* i18n: Screen-reader caption of People's table. */ intl.formatMessage({ id: "jldq8xje", defaultMessage: "People who can sign in" })}</caption>
            <thead>
              <tr>
                <th scope="col">{/* i18n: Column heading in People's table: the person. Keep it short. */ intl.formatMessage({ id: "dkwfwdlr", defaultMessage: "Person" })}</th>
                <th scope="col">{/* i18n: Column heading in People's table: their role. Keep it short. */ intl.formatMessage({ id: "kd3rqo3g", defaultMessage: "Role" })}</th>
                <th scope="col">{/* i18n: Column heading in People's table: when each person last signed in. Keep it short. */ intl.formatMessage({ id: "g8f04d72", defaultMessage: "Last signed in" })}</th>
                <th scope="col">
                  <span className="g-sr">{/* i18n: Screen-reader heading of People's column of menus (what to do about each person). */ intl.formatMessage({ id: "ujyq3kfh", defaultMessage: "Actions" })}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.accounts.map((person) => (
                <PersonRow key={person.id} person={person} roles={data.roles} ways={ways} me={person.id === me?.id} onChanged={refresh} onProblem={setProblem} onLink={setShown} onRemove={setRemoving} onEmail={setEmailing} />
              ))}
            </tbody>
          </table>
          {problem ? <Problem>{problem}</Problem> : null}

          {data.removed.length > 0 ? (
            <>
              <h3 className="accounts-subtitle">{/* i18n: Heading in People over the people removed who signed in through the identity provider. */ intl.formatMessage({ id: "pxjlz285", defaultMessage: "Removed" })}</h3>
              <p className="install-note">
                {ways.provider
                  ? intl.formatMessage(
                      // i18n: Under the Removed heading in People. {provider} is the identity provider's name (“Acme ID”).
                      { id: "hnkg6umo", defaultMessage: "They can’t sign in through {provider} until you let them back. Then their next sign-in there makes a new account." },
                      { provider: ways.provider },
                    )
                  : /* i18n: Under the Removed heading in People, when the identity provider's name isn't known. */ intl.formatMessage({ id: "appobgkm", defaultMessage: "They can’t sign in through the identity provider until you let them back. Then their next sign-in there makes a new account." })}
              </p>
              <ul className="accounts-invitations">
                {data.removed.map((removed) => (
                  <RemovedRow key={removed.id} removed={removed} provider={ways.provider} onChanged={refresh} onProblem={setProblem} />
                ))}
              </ul>
            </>
          ) : null}

          {ways.passwordsOff ? (
            <p className="install-note">
              {intl.formatMessage(
                // i18n: In People when everyone signs in through the identity provider (passwords are off). {provider} is its name (“Acme ID”). "This editor" is the hosted app, not the Editor role.
                { id: "e2mai6ha", defaultMessage: "Passwords are off: nobody is invited here. Whoever {provider} lets sign in to this editor gets an account at their first sign-in, with the role it gives them." },
                { provider: ways.provider ?? "" },
              )}
            </p>
          ) : (
            <>
              <h3 className="accounts-subtitle">{/* i18n: Heading in People over the invite form. */ intl.formatMessage({ id: "b28zvhou", defaultMessage: "Invite someone" })}</h3>
              <InviteForm
                roles={data.roles}
                onInvited={(invitation, link) => {
                  refresh();
                  setShown({
                    title: intl.formatMessage(
                      // i18n: Title of the People dialog that shows an invitation link just made. {email} is the invited address.
                      { id: "zr0fvq67", defaultMessage: "An invitation for {email}" },
                      { email: invitation.email },
                    ),
                    who: invitation.email,
                    link,
                    kind: "invitation",
                  });
                }}
              />
            </>
          )}

          {data.invitations.length > 0 && !ways.passwordsOff ? (
            <>
              <h3 className="accounts-subtitle">{/* i18n: Heading in People over the invitations not yet accepted. */ intl.formatMessage({ id: "k5ug94m4", defaultMessage: "Open invitations" })}</h3>
              <ul className="accounts-invitations">
                {data.invitations.map((invitation) => (
                  <InvitationRow key={invitation.id} invitation={invitation} roles={data.roles} onChanged={refresh} onProblem={setProblem} />
                ))}
              </ul>
            </>
          ) : null}

          <CustomRoles roles={data.roles} onChanged={refresh} />

          <h3 className="accounts-subtitle">{/* i18n: Heading in People over the button that signs everyone out. */ intl.formatMessage({ id: "jni3e4za", defaultMessage: "Sign everyone out" })}</h3>
          <p className="install-note">
            {ways.passwordsOff
              ? /* i18n: Under the Sign everyone out heading in People, when everyone signs in through the identity provider: when to use it. */ intl.formatMessage({ id: "li9mpvdc", defaultMessage: "For a lost laptop. Everyone signs in again, as they usually do." })
              : /* i18n: Under the Sign everyone out heading in People: when to use it. */ intl.formatMessage({ id: "ctam437n", defaultMessage: "For a lost laptop or a password that was shared too widely. Everyone signs in again with their own e-mail and password." })}
          </p>
          <SignEveryoneOut />
        </>
      ) : null}
      <LinkDialog shown={shown} onClose={() => setShown(null)} />
      <EmailDialog person={emailing} onClose={() => setEmailing(null)} onChanged={refresh} />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={
          removingViaProvider
            ? intl.formatMessage(
                // i18n: Title of the confirmation before deleting the account of someone switched off who signed in through the identity provider. {name} is their name or e-mail.
                { id: "rljwmfm2", defaultMessage: "Delete {name}?" },
                { name: removingName },
              )
            : intl.formatMessage(
                // i18n: Title of the confirmation before removing someone in People. {name} is their name or e-mail.
                { id: "tdsdg3b3", defaultMessage: "Remove {name}?" },
                { name: removingName },
              )
        }
        body={
          removingViaProvider
            ? intl.formatMessage(
                // i18n: Body of the confirmation before deleting the account of someone who signed in through the identity provider. {provider} is its name (“Acme ID”). An owner is a person with the Owner role.
                { id: "oh6c6kd5", defaultMessage: "Their account here is deleted, and they are kept on the list of removed people, so signing in through {provider} won’t make it again until an owner lets them back. What they published keeps their name." },
                { provider: ways.provider ?? "" },
              )
            : /* i18n: Body of the confirmation before removing someone in People. Version history is a screen name; the repository is where the site's files are kept. */ intl.formatMessage({ id: "t5s57y9f", defaultMessage: "They can’t sign in any more, and any browser signed in as them is signed out. What they published keeps their name, in Version history and in the repository." })
        }
        confirmLabel={
          removingViaProvider
            ? intl.formatMessage(
                // i18n: Confirm button that deletes the account of someone who signed in through the identity provider. {name} is their name or e-mail. Keep it short.
                { id: "aiove6m9", defaultMessage: "Delete {name}" },
                { name: removingName },
              )
            : intl.formatMessage(
                // i18n: Confirm button that removes someone in People. {name} is their name or e-mail. Keep it short.
                { id: "c98o9idz", defaultMessage: "Remove {name}" },
                { name: removingName },
              )
        }
        cancelLabel={/* i18n: The safe button in the confirmation before removing someone in People. Keep it short. */ intl.formatMessage({ id: "nalfo801", defaultMessage: "Keep them" })}
        busyLabel={/* i18n: On the Remove button while the person is removed. Keep it short. */ intl.formatMessage({ id: "lcq8m2dt", defaultMessage: "Removing…" })}
        errorTitle={/* i18n: Above the server's reason when someone couldn't be removed in People. */ intl.formatMessage({ id: "zj4sp8z2", defaultMessage: "Couldn’t remove them" })}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await api("DELETE /api/people/:accountId", { params: { accountId: removing.id } });
            notify({
              tone: "neutral",
              title: intl.formatMessage(
                // i18n: Toast title after removing someone in People. {name} is their name or e-mail.
                { id: "qhfoqns5", defaultMessage: "{name} is removed" },
                { name: personLabel(removing) },
              ),
            });
          } finally {
            refresh();
          }
        }}
      />
    </Section>
  );
}
