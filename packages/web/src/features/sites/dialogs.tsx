import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { SiteGroup, SiteGroupColor, SiteSummary, SiteUsageTotals } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { money, relativeTime } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { notify } from "@/lib/stores/toasts";
import { Button, Dialog, Field, Input, Select, Textarea, cx } from "@/ui";
import { fileSite, movedTitle, siteTarget } from "./actions";
import { AttentionChips, GroupDot, SiteThumb, hostOf } from "./parts";
import { useGroups } from "./store";

export const COLORS: Array<{ value: SiteGroupColor; label: Descriptor }> = [
  { value: "ink", label: /* i18n: A group's colour (screen reader label and tooltip of its swatch): a near-black ink. */ message({ id: "h03y0xgl", defaultMessage: "Ink" }) },
  { value: "pencil", label: /* i18n: A group's colour (screen reader label and tooltip of its swatch): the blue of a copy editor's pencil. */ message({ id: "ohzv6md3", defaultMessage: "Blue pencil" }) },
  { value: "green", label: /* i18n: A group's colour (screen reader label and tooltip of its swatch). */ message({ id: "ld2qhm3x", defaultMessage: "Green" }) },
  { value: "ochre", label: /* i18n: A group's colour (screen reader label and tooltip of its swatch): a yellow-brown earth colour. */ message({ id: "ggmh56hu", defaultMessage: "Ochre" }) },
  { value: "rose", label: /* i18n: A group's colour (screen reader label and tooltip of its swatch): a soft pink-red. */ message({ id: "gq0qzag3", defaultMessage: "Rose" }) },
  { value: "sky", label: /* i18n: A group's colour (screen reader label and tooltip of its swatch): a light sky blue. */ message({ id: "vxm8dlv7", defaultMessage: "Sky" }) },
  { value: "plum", label: /* i18n: A group's colour (screen reader label and tooltip of its swatch): a dark purple. */ message({ id: "fadcyaxc", defaultMessage: "Plum" }) },
];

/** New group, or rename/recolour one. */
export function GroupDialog({ open, group, onClose, onSaved }: { open: boolean; group: SiteGroup | null; onClose: () => void; onSaved?: (group: SiteGroup) => void }) {
  const intl = useIntl();
  const [name, setName] = useState("");
  const [color, setColor] = useState<SiteGroupColor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(group?.name ?? "");
    setColor(group?.color ?? null);
    setError(null);
  }, [open, group]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const saved = group
        ? await api("PATCH /api/groups/:groupId", { params: { groupId: group.id }, body: { name, ...(color ? { color } : {}) } })
        : await api("POST /api/groups", { body: { name, ...(color ? { color } : {}) } });
      useGroups.getState().put(saved);
      onSaved?.(saved);
      onClose();
    } catch (caught) {
      setError(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        group
          ? intl.formatMessage(
              // i18n: Title of the dialog that renames a group of sites or changes its colour. {name} is the group's name. Group is a glossary term (a set of sites, often one client's).
              { id: "ns4622sv", defaultMessage: "Rename {name}" },
              { name: group.name },
            )
          : /* i18n: Title of the dialog that makes a group of sites. Group is a glossary term (a set of sites, often one client's). */ intl.formatMessage({ id: "ds9n30o8", defaultMessage: "New group" })
      }
      description={
        group ? undefined : /* i18n: Under the title “New group”. A client is whom a site is for (glossary term). */ intl.formatMessage({ id: "j46eboid", defaultMessage: "A group keeps one client’s sites together. Sites can move between groups at any time." })
      }
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {/* Nothing exists yet when making a group, so there is nothing to keep: the house "Not now". */}
            {group
              ? /* i18n: Button in the Rename group dialog: closes it without changing the group. Keep it short. */ intl.formatMessage({ id: "c8ooyypz", defaultMessage: "Keep as it is" })
              : /* i18n: Button in the New group dialog: closes it without making a group. Keep it short. */ intl.formatMessage({ id: "je1y5bnn", defaultMessage: "Not now" })}
          </Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            busy={busy}
            busyLabel={/* i18n: Shown on the Save group or Create group button, in place of its label, while the group is saved. Keep it short. */ intl.formatMessage({ id: "fvhlw623", defaultMessage: "Saving" })}
            onClick={() => void save()}
          >
            {group
              ? /* i18n: Button in the Rename group dialog: saves the new name and colour. Keep it short. */ intl.formatMessage({ id: "s32646b7", defaultMessage: "Save group" })
              : /* i18n: Button in the New group dialog: makes the group. Keep it short. */ intl.formatMessage({ id: "zed0hk5i", defaultMessage: "Create group" })}
          </Button>
        </>
      }
    >
      <form
        className="sites-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void save();
        }}
      >
        <Field label={/* i18n: Field label in the group dialog: the group's name. Keep it short. */ intl.formatMessage({ id: "l4lsgcv9", defaultMessage: "Name" })} error={error ?? undefined}>
          <Input
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            // i18n: Placeholder of the group's name in the group dialog: a group is usually named after a client (whom its sites are for).
            placeholder={intl.formatMessage({ id: "lr016n7i", defaultMessage: "The client’s name" })}
            data-autofocus
          />
        </Field>
        <Field label={/* i18n: Label over the colour swatches in the group dialog. Keep it short. */ intl.formatMessage({ id: "xevladli", defaultMessage: "Colour" })} group>
          <div className="sites-swatches" role="radiogroup" aria-label={/* i18n: Screen reader name of the row of colour swatches in the group dialog. */ intl.formatMessage({ id: "qoacjjo2", defaultMessage: "Colour" })}>
            {COLORS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={color === option.value}
                aria-label={intl.formatMessage(option.label)}
                title={intl.formatMessage(option.label)}
                className={cx("sites-swatch", `sites-tone--${option.value}`)}
                onClick={() => setColor(option.value)}
              />
            ))}
          </div>
        </Field>
      </form>
    </Dialog>
  );
}

/** A short note kept with the site ("Dana is the contact; launch 12 March"). */
export function NoteDialog({ site, onClose }: { site: SiteSummary | null; onClose: () => void }) {
  const intl = useIntl();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setNote(site?.note ?? ""), [site]);
  const save = async () => {
    if (!site) return;
    setBusy(true);
    const saved = await fileSite(site, { note: note.trim() || null });
    setBusy(false);
    if (saved) onClose();
  };
  return (
    <Dialog
      open={Boolean(site)}
      onClose={onClose}
      title={
        site?.note
          ? intl.formatMessage(
              // i18n: Title of the dialog that changes a site's note (a short text kept with the site on the Sites screen). {name} is the site's name. Note is a glossary term.
              { id: "gu3sqzll", defaultMessage: "Note on {name}" },
              { name: site.name },
            )
          : site
            ? intl.formatMessage(
                // i18n: Title of the dialog that adds a note (a short text kept with the site on the Sites screen) to a site that has none. {name} is the site's name. Note is a glossary term.
                { id: "u45zroxc", defaultMessage: "Add a note to {name}" },
                { name: site.name },
              )
            : /* i18n: Title of the note dialog for a site whose name isn't known (as it closes). Note is a glossary term. */ intl.formatMessage({ id: "rtjahqdn", defaultMessage: "Add a note to this site" })
      }
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {site?.note
              ? /* i18n: Button in the note dialog of a site that has a note: closes it without changing the note. Keep it short. */ intl.formatMessage({ id: "j4kkcjn6", defaultMessage: "Keep as it is" })
              : /* i18n: Button in the note dialog of a site with no note yet: closes it without adding one. Keep it short. */ intl.formatMessage({ id: "hi0woxw2", defaultMessage: "Not now" })}
          </Button>
          <Button variant="primary" busy={busy} busyLabel={/* i18n: Shown on the Save note button, in place of its label, while the note is saved. Keep it short. */ intl.formatMessage({ id: "bsry3ym4", defaultMessage: "Saving" })} onClick={() => void save()}>
            {/* i18n: Button in the note dialog: saves the site's note. Keep it short. */ intl.formatMessage({ id: "swy9lgo9", defaultMessage: "Save note" })}
          </Button>
        </>
      }
    >
      <Field
        // i18n: Field label in the note dialog: the site's note. Note is a glossary term. Keep it short.
        label={intl.formatMessage({ id: "qdrgkcqg", defaultMessage: "Note" })}
        // i18n: Hint under the Note field: where the note shows, and that it stays on this computer (it isn't shared). Sites is the screen listing every site (glossary term).
        hint={intl.formatMessage({ id: "l3zbnu7h", defaultMessage: "Shown on the Sites screen. Only on this computer." })}
      >
        <Textarea
          value={note}
          maxLength={500}
          maxRows={6}
          onChange={(event) => setNote(event.target.value)}
          // i18n: Placeholder of the Note field: the kind of thing people note about a site.
          placeholder={intl.formatMessage({ id: "jmjdgt4l", defaultMessage: "Who the contact is, what’s due when…" })}
          data-autofocus
        />
      </Field>
    </Dialog>
  );
}

/** Move a site to another group (or out of every group). */
export function MoveDialog({ site, groups, onClose, onNewGroup }: { site: SiteSummary | null; groups: SiteGroup[]; onClose: () => void; onNewGroup: () => void }) {
  const intl = useIntl();
  const [group, setGroup] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setGroup(site?.group ?? ""), [site]);
  const move = async () => {
    if (!site) return;
    setBusy(true);
    const saved = await fileSite(site, { group: group || null });
    setBusy(false);
    if (saved) {
      const name = groups.find((entry) => entry.id === group)?.name;
      notify({ tone: "neutral", title: movedTitle(site.name, name || undefined) });
      onClose();
    }
  };
  return (
    <Dialog
      open={Boolean(site)}
      onClose={onClose}
      title={
        site
          ? intl.formatMessage(
              // i18n: Title of the dialog that moves a site to another group (or out of every group). {name} is the site's name.
              { id: "i04xoocm", defaultMessage: "Move {name}" },
              { name: site.name },
            )
          : /* i18n: Title of the dialog that moves a site to another group, for a site whose name isn't known (as it closes). */ intl.formatMessage({ id: "bb3fs8d6", defaultMessage: "Move this site" })
      }
      size="sm"
      footer={
        <>
          <Button variant="quiet" onClick={onNewGroup}>
            {/* i18n: Button in the Move dialog: opens the dialog that makes a group. Keep it short. */ intl.formatMessage({ id: "v5adpga6", defaultMessage: "New group…" })}
          </Button>
          <span className="g-toolbar__spacer" />
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Button in the Move dialog: closes it, leaving the site in its group. Keep it short. */ intl.formatMessage({ id: "o48kvpwz", defaultMessage: "Keep it here" })}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            busyLabel={/* i18n: Shown on the Move site button, in place of its label, while the site is moved. Keep it short. */ intl.formatMessage({ id: "tcdqx113", defaultMessage: "Moving" })}
            disabled={group === (site?.group ?? "")}
            onClick={() => void move()}
          >
            {/* i18n: Button in the Move dialog: puts the site in the chosen group. Keep it short. */ intl.formatMessage({ id: "bqehg97q", defaultMessage: "Move site" })}
          </Button>
        </>
      }
    >
      <Field label={/* i18n: Field label in the Move dialog: the group to put the site in. Group is a glossary term. Keep it short. */ intl.formatMessage({ id: "nxk9t8no", defaultMessage: "Group" })}>
        <Select
          value={group}
          onChange={setGroup}
          options={[
            { value: "", label: /* i18n: Choice in the Move dialog's group menu: take the site out of every group. Keep it short. */ intl.formatMessage({ id: "dvxfz7gq", defaultMessage: "No group" }) },
            ...groups.map((entry) => ({ value: entry.id, label: entry.name })),
          ]}
        />
      </Field>
    </Dialog>
  );
}

/** Everything the list knows about one site, with what the assistant has cost on it. */
export function DetailsDialog({ site, group, usage, onClose }: { site: SiteSummary | null; group: SiteGroup | undefined; usage: SiteUsageTotals | undefined; onClose: () => void }) {
  const intl = useIntl();
  if (!site) return <Dialog open={false} onClose={onClose} title="" />;
  const live = site.facts?.liveUrl;
  const framework = site.framework.version ? `${site.framework.name} ${site.framework.version}` : site.framework.name;
  return (
    <Dialog
      open
      onClose={onClose}
      title={site.name}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Button that closes a site's Details dialog. Keep it short. */ intl.formatMessage({ id: "experiez", defaultMessage: "Close" })}
          </Button>
          {!site.missing ? (
            <Link className="g-btn g-btn--primary" to={siteTarget(site.id)} onClick={onClose}>
              {/* i18n: Button in a site's Details dialog: opens the site in this app. Keep it short. */ intl.formatMessage({ id: "bkoz7fpv", defaultMessage: "Open site" })}
            </Link>
          ) : null}
        </>
      }
    >
      <div className="sites-details">
        <SiteThumb site={site} group={group} size="card" />
        <dl className="sites-details__facts">
          <dt>{/* i18n: Label in a site's Details dialog: the group the site is in. Group is a glossary term. Keep it short. */ intl.formatMessage({ id: "rmumr62h", defaultMessage: "Group" })}</dt>
          <dd>
            {group ? (
              <>
                <GroupDot group={group} /> {group.name}
              </>
            ) : (
              /* i18n: In a site's Details dialog, beside Group: the site is in no group. */ intl.formatMessage({ id: "e0k3ijot", defaultMessage: "No group" })
            )}
          </dd>
          <dt>{/* i18n: Label in a site's Details dialog, beside the chips saying what the site is waiting on (versions not sent, unread form submissions, changes). Keep it short. */ intl.formatMessage({ id: "tdhrwus6", defaultMessage: "Waiting" })}</dt>
          <dd>
            <AttentionChips site={site} />
          </dd>
          <dt>{/* i18n: Label in a site's Details dialog, beside the site's live address. Keep it short. */ intl.formatMessage({ id: "dr903nlm", defaultMessage: "Live at" })}</dt>
          <dd>
            {live ? (
              <a className="g-link" href={live} target="_blank" rel="noreferrer">
                {hostOf(live)}
              </a>
            ) : (
              /* i18n: In a site's Details dialog, beside Live at: the site's live address isn't known. */ intl.formatMessage({ id: "jgar3hpg", defaultMessage: "Not known yet" })
            )}
            {site.facts && site.facts.notLive === 0 ? (
              <span className="g-hint"> · {/* i18n: After the live address in a site's Details dialog: the live site shows the latest published version. Keep it short. */ intl.formatMessage({ id: "ytqadgcm", defaultMessage: "Current" })}</span>
            ) : null}
          </dd>
          <dt>{/* i18n: Label in a site's Details dialog: what the assistant (glossary term) has cost on this site. Keep it short. */ intl.formatMessage({ id: "sf3radbg", defaultMessage: "Assistant use" })}</dt>
          <dd>
            {usage
              ? intl.formatMessage(
                  /* i18n: Beside Assistant use in a site's Details dialog. {cost} is the amount spent in the last 30
                     days and {total} the amount spent in all, as money (such as $1.20); {count} is how many
                     requests to the assistant there were in the last 30 days. The part in <hint> shows fainter. */
                  { id: "oab01450", defaultMessage: "{cost} in the last 30 days <hint>· {count, plural, one {# request} other {# requests}} · {total} in all</hint>" },
                  {
                    cost: money(usage.last30.cost),
                    count: usage.last30.turns,
                    total: money(usage.allTime.cost),
                    hint: (chunks) => <span className="g-hint">{chunks}</span>,
                  },
                )
              : /* i18n: Beside Assistant use in a site's Details dialog: the assistant hasn't been used on this site. */ intl.formatMessage({ id: "pkm4kt42", defaultMessage: "None yet" })}
          </dd>
          <dt>{/* i18n: Label in a site's Details dialog, beside the path of the site's folder. Keep it short. */ intl.formatMessage({ id: "ww15u8v3", defaultMessage: "Folder" })}</dt>
          <dd className="g-mono sites-details__path">{site.root}</dd>
          <dt>{/* i18n: Label in a site's Details dialog, beside the site's framework and its version (such as Astro 5.2). Keep it short. */ intl.formatMessage({ id: "t2dl22i0", defaultMessage: "Kind" })}</dt>
          <dd>{framework}</dd>
          <dt>{/* i18n: Label in a site's Details dialog, beside when the site was last opened in this app. Keep it short. */ intl.formatMessage({ id: "xr3zxi0n", defaultMessage: "Opened" })}</dt>
          <dd>
            {site.lastOpenedAt > 0
              ? relativeTime(site.lastOpenedAt)
              : /* i18n: Beside Opened in a site's Details dialog: the site hasn't been opened in this app. */ intl.formatMessage({ id: "h7qe1f7q", defaultMessage: "Not opened yet" })}
          </dd>
          {site.facts ? (
            <>
              <dt>{/* i18n: Label in a site's Details dialog, beside when the app last checked what the site is waiting on. Keep it short. */ intl.formatMessage({ id: "abb8l33d", defaultMessage: "Checked" })}</dt>
              <dd>{relativeTime(site.facts.checkedAt)}</dd>
            </>
          ) : null}
          {site.note ? (
            <>
              <dt>{/* i18n: Label in a site's Details dialog, beside the site's note. Note is a glossary term. Keep it short. */ intl.formatMessage({ id: "lwpe79s3", defaultMessage: "Note" })}</dt>
              <dd className="sites-details__note">{site.note}</dd>
            </>
          ) : null}
        </dl>
      </div>
    </Dialog>
  );
}
