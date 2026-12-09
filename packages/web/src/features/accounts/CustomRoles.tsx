/**
 * Custom roles, in People (owners): each one an Editor's or a Contributor's
 * access and the site's screens it shows. A role changes what its people
 * see, never what they may do: that is its base role's, chosen when the
 * role is made and fixed from then on. The server judges names and limits;
 * its refusals are shown in its words.
 */
import { useEffect, useId, useState } from "react";
import { useIntl, type IntlShape } from "react-intl";
import { CUSTOM_ROLE_BASES, type CustomRole, type CustomRoleBase } from "@galley/core/install/accounts";
import { roleMayCall } from "@galley/core/install/route-access";
import { SITE_SCREENS, siteScreens, type SitePlace, type SiteScreen } from "@/app/nav";
import { api, errorShape } from "@/lib/api";
import { message, type Descriptor } from "@/lib/intl";
import { ROLE_LINES } from "@/lib/may";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, Checkbox, ConfirmDialog, Dialog, Field, Input, cx } from "@/ui";
import { Problem } from "@/features/install/parts";

const ACCESS: Record<CustomRoleBase, Descriptor> = {
  editor: /* i18n: What a custom role lets its people do: an Editor's rights. Editor is a role name (not the app). Also a choice in the role dialog. */ message({ id: "iu74ruab", defaultMessage: "Editor access" }),
  contributor: /* i18n: What a custom role lets its people do: a Contributor's rights. Contributor is a role name. Also a choice in the role dialog. */ message({ id: "t9i3zqi2", defaultMessage: "Contributor access" }),
};

/** The checklist's groups, as the sidebar groups the screens: Version history first, beside Proof, then the labelled groups. */
const GROUPS: Array<{ place: SitePlace; label?: Descriptor }> = [
  { place: "top" },
  { place: "content", label: /* i18n: Heading over the screens in the sidebar's Content group, in the role dialog's checklist. Same word as the sidebar's label. */ message({ id: "ns9892sx", defaultMessage: "Content" }) },
  { place: "site", label: /* i18n: Heading over the screens in the sidebar's Site group, in the role dialog's checklist. Same word as the sidebar's label. */ message({ id: "lt5jt6t7", defaultMessage: "Site" }) },
  { place: "settings", label: /* i18n: Heading over the screens in the sidebar's Site settings group, in the role dialog's checklist. Glossary term. */ message({ id: "slxfrpu9", defaultMessage: "Site settings" }) },
  { place: "palette" },
];

/** The screens a role built on `base` can show: those its base may open, less those that come with another (the inbox comes with Forms). */
function screensFor(base: CustomRoleBase, shows?: (id: string) => boolean): SiteScreen[] {
  return siteScreens((route) => roleMayCall(base, route), true, shows).filter((screen) => !screen.partOf);
}

/** What a custom role shows, besides what is always shown: People's list and the invite form. */
export function shownLine(intl: IntlShape, role: CustomRole): string {
  const names = screensFor(role.base, (id) => role.screens.includes(id)).map((screen) => screen.fullName ?? screen.label);
  return names.length > 0
    ? intl.formatMessage(
        // i18n: Under a custom role in People and in the invite form: the screens it shows, besides those always shown. {screens} is a list of screen names joined by commas alone (“Media, Forms, Search & AI”), since a name can hold its own “and”.
        { id: "kpvtyju3", defaultMessage: "Shows {screens}" },
        { screens: intl.formatList(names, { style: "narrow" }) },
      )
    : /* i18n: Under a custom role in People and in the invite form, when it shows no screen beyond those always shown. Site home and Proof are glossary terms. */ intl.formatMessage({ id: "pc8j5cl2", defaultMessage: "Shows only Site home, Proof, and the collections" });
}

/** New role, or change one's name and screens: its access is chosen only when it is made. */
function RoleDialog({ open, role, onClose, onSaved }: { open: boolean; role: CustomRole | null; onClose: () => void; onSaved: () => void }) {
  const intl = useIntl();
  const [name, setName] = useState("");
  const [base, setBase] = useState<CustomRoleBase>("editor");
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const available = screensFor(role?.base ?? base);

  useEffect(() => {
    if (!open) return;
    setName(role?.name ?? "");
    setBase(role?.base ?? "editor");
    setShown(new Set(role ? role.screens : screensFor("editor").map((screen) => screen.id)));
    setProblem(null);
  }, [open, role]);

  const toggle = (id: string, on: boolean) =>
    setShown((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const save = async () => {
    // Ids this app doesn't know (a newer one's screens) stay as they are.
    const screens = [...available.filter((screen) => shown.has(screen.id)).map((screen) => screen.id), ...(role?.screens.filter((id) => !SITE_SCREENS.some((screen) => screen.id === id)) ?? [])];
    setBusy(true);
    setProblem(null);
    try {
      const saved = role
        ? await api("PATCH /api/people/roles/:roleId", { params: { roleId: role.id }, body: { name, screens } })
        : await api("POST /api/people/roles", { body: { name, base, screens } });
      notify({
        tone: "success",
        title: intl.formatMessage(
          // i18n: Toast title after making or changing a custom role in People. {name} is the role's name.
          { id: "ptxqk1en", defaultMessage: "“{name}” is saved" },
          { name: saved.name },
        ),
      });
      onSaved();
      onClose();
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        role
          ? intl.formatMessage(
              // i18n: Title of the dialog that changes a custom role's name and screens. {name} is the role's name.
              { id: "uwnuiviz", defaultMessage: "Edit “{name}”" },
              { name: role.name },
            )
          : /* i18n: Title of the dialog that makes a custom role, in People. */ intl.formatMessage({ id: "fdqcbzqi", defaultMessage: "New role" })
      }
      description={
        /* i18n: Under the title of the role dialog: the honest limit of a custom role. Its screens narrow the sidebar, the command palette and which screens open; the server still allows whatever its access allows. */
        intl.formatMessage({ id: "ibip5gio", defaultMessage: "A role changes which screens its people see, not what they may do. What they may do is its access, whatever it shows." })
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {role
              ? /* i18n: Button in the dialog that changes a custom role: closes it without saving. Keep it short. */ intl.formatMessage({ id: "nj2al0ug", defaultMessage: "Keep as it is" })
              : /* i18n: Button in the New role dialog: closes it without making a role. Keep it short. */ intl.formatMessage({ id: "v1luhb6m", defaultMessage: "Not now" })}
          </Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            busy={busy}
            busyLabel={/* i18n: On the role dialog's save button while the role is saved. Keep it short. */ intl.formatMessage({ id: "a296ez66", defaultMessage: "Saving…" })}
            onClick={() => void save()}
          >
            {role
              ? /* i18n: Button that saves a custom role's new name and screens. Keep it short. */ intl.formatMessage({ id: "ba3kap51", defaultMessage: "Save role" })
              : /* i18n: Button that makes the custom role. Keep it short. */ intl.formatMessage({ id: "fvd042n6", defaultMessage: "Make role" })}
          </Button>
        </>
      }
    >
      <form
        className="app-form-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void save();
        }}
      >
        <Field label={/* i18n: Field label in the role dialog: the custom role's name. */ intl.formatMessage({ id: "g2g6uvsy", defaultMessage: "Name" })}>
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={/* i18n: Placeholder of a custom role's name: an example of a team's role. */ intl.formatMessage({ id: "czzb8sx5", defaultMessage: "Marketing" })} data-autofocus />
        </Field>
        <fieldset className="app-fieldset">
          <legend className="g-label">{/* i18n: Label over a custom role's access (Editor or Contributor) in the role dialog. */ intl.formatMessage({ id: "ousak6z3", defaultMessage: "Access" })}</legend>
          {role ? (
            <p className="accounts-role">
              <Badge mark={null}>{intl.formatMessage(ACCESS[role.base])}</Badge>
              <span>{/* i18n: In the dialog that changes a custom role, beside its access, which can't change. Give someone another role in People's list. */ intl.formatMessage({ id: "up0hen6q", defaultMessage: "A role keeps the access it was made with. To change what someone may do, give them another role." })}</span>
            </p>
          ) : (
            <div className="accounts-roles">
              {CUSTOM_ROLE_BASES.map((candidate) => (
                <label key={candidate} className={cx("app-model", base === candidate && "app-model--checked")}>
                  <input type="radio" name="role-base" value={candidate} className="app-model__radio" checked={base === candidate} onChange={() => setBase(candidate)} />
                  <span className="app-model__text">
                    <span className="app-model__name">{intl.formatMessage(ACCESS[candidate])}</span>
                    <span className="app-model__blurb">{intl.formatMessage(ROLE_LINES[candidate])}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <fieldset className="app-fieldset">
          <legend className="g-label">{/* i18n: Label over the checklist of screens a custom role shows, in the role dialog. */ intl.formatMessage({ id: "utuswbg8", defaultMessage: "Shows" })}</legend>
          <div className="accounts-role-screens">
            <p className="g-hint">{/* i18n: Above the checklist of screens in the role dialog. Site home and Proof are glossary terms; the collections are the site's own (Posts, Pages…). */ intl.formatMessage({ id: "klhenv67", defaultMessage: "Site home, Proof, and the site’s collections are always shown." })}</p>
            {GROUPS.map(({ place, label }) => {
              const screens = available.filter((screen) => screen.place === place);
              if (screens.length === 0) return null;
              const boxes = screens.map((screen) => <Checkbox key={screen.id} label={screen.label} checked={shown.has(screen.id)} onChange={(on) => toggle(screen.id, on)} />);
              return label ? (
                <fieldset key={place} className="app-fieldset accounts-role-screens__group">
                  <legend className="g-hint">{intl.formatMessage(label)}</legend>
                  {boxes}
                </fieldset>
              ) : (
                <div key={place} className="accounts-role-screens__group">
                  {boxes}
                </div>
              );
            })}
          </div>
        </fieldset>
        {problem ? <Problem>{problem}</Problem> : null}
      </form>
    </Dialog>
  );
}

function RoleRow({ role, onEdit, onDelete }: { role: CustomRole; onEdit: () => void; onDelete: () => void }) {
  const intl = useIntl();
  const nameId = useId();
  return (
    <li className="accounts-invitation">
      <span className="accounts-person">
        <span className="accounts-person__name" id={nameId}>
          {role.name}
        </span>
        <span className="accounts-person__email">{intl.formatMessage(
          // i18n: Under a custom role's name in People: its access (“Editor access”), then which screens it shows (“Shows Media and Forms”).
          { id: "ostj9m8a", defaultMessage: "{access} · {shows}" },
          { access: intl.formatMessage(ACCESS[role.base]), shows: shownLine(intl, role) },
        )}</span>
      </span>
      <span className="accounts-custom-role__actions">
        <Button size="sm" variant="secondary" aria-describedby={nameId} onClick={onEdit}>
          {/* i18n: Button beside a custom role in People: opens the dialog that changes its name and screens. Keep it short. */ intl.formatMessage({ id: "yejg4w2h", defaultMessage: "Edit…" })}
        </Button>
        <Button size="sm" variant="secondary" aria-describedby={nameId} onClick={onDelete}>
          {/* i18n: Button beside a custom role in People: asks before deleting it. Keep it short. */ intl.formatMessage({ id: "x4su2nd4", defaultMessage: "Delete…" })}
        </Button>
      </span>
    </li>
  );
}

/** People's “Custom roles”: the list, New role, Edit… and Delete…. `onChanged` reads People again. */
export function CustomRoles({ roles, onChanged }: { roles: CustomRole[]; onChanged: () => void }) {
  const intl = useIntl();
  const [editing, setEditing] = useState<{ role: CustomRole | null } | null>(null);
  const [deleting, setDeleting] = useState<CustomRole | null>(null);

  return (
    <>
      <h3 className="accounts-subtitle">{/* i18n: Heading in People over the roles an owner made. */ intl.formatMessage({ id: "yihf5tvt", defaultMessage: "Custom roles" })}</h3>
      <p className="install-note">
        {/* i18n: Under the Custom roles heading in People. Editor and Contributor are role names. */ intl.formatMessage({ id: "np7xbx6l", defaultMessage: "A custom role has an Editor’s or a Contributor’s access, and shows its people only the screens you choose." })}
      </p>
      {roles.length > 0 ? (
        <ul className="accounts-invitations">
          {roles.map((role) => (
            <RoleRow key={role.id} role={role} onEdit={() => setEditing({ role })} onDelete={() => setDeleting(role)} />
          ))}
        </ul>
      ) : null}
      <div>
        <Button size="sm" variant="secondary" icon="plus" onClick={() => setEditing({ role: null })}>
          {/* i18n: Button in People that opens the dialog to make a custom role. Keep it short. */ intl.formatMessage({ id: "x8akmk5u", defaultMessage: "New role" })}
        </Button>
      </div>
      <RoleDialog open={editing !== null} role={editing?.role ?? null} onClose={() => setEditing(null)} onSaved={onChanged} />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={intl.formatMessage(
          // i18n: Title of the confirmation before deleting a custom role. {name} is the role's name.
          { id: "pal0adze", defaultMessage: "Delete “{name}”?" },
          { name: deleting?.name ?? "" },
        )}
        body={intl.formatMessage(
          // i18n: Body of the confirmation before deleting a custom role: what happens to the people who have it, and to open invitations with it. {base} is the role it was built on; Editor and Contributor are role names.
          { id: "n5ybknmw", defaultMessage: "{base, select, editor {Everyone who has it stays an Editor and sees every screen an Editor may use. Open invitations with it invite an Editor.} other {Everyone who has it stays a Contributor and sees every screen a Contributor may use. Open invitations with it invite a Contributor.}}" },
          { base: deleting?.base ?? "editor" },
        )}
        confirmLabel={/* i18n: Confirm button that deletes the custom role. Keep it short. */ intl.formatMessage({ id: "s1jckadt", defaultMessage: "Delete role" })}
        cancelLabel={/* i18n: The safe button in the confirmation before deleting a custom role. Keep it short. */ intl.formatMessage({ id: "ym0yjyt2", defaultMessage: "Keep it" })}
        busyLabel={/* i18n: On the Delete role button while the role is deleted. Keep it short. */ intl.formatMessage({ id: "f45y26z3", defaultMessage: "Deleting…" })}
        errorTitle={/* i18n: Above the server's reason when a custom role couldn't be deleted. */ intl.formatMessage({ id: "ijul6upc", defaultMessage: "Couldn’t delete the role" })}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await api("DELETE /api/people/roles/:roleId", { params: { roleId: deleting.id } });
          } finally {
            onChanged();
          }
        }}
      />
    </>
  );
}
