import { useEffect, useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import type { AddSitesResult, ScanSitesResult, SiteGroup } from "@galley/core/types";
import { api } from "@/lib/api";
import { currentIntl } from "@/lib/intl";
import { Badge, Button, Checkbox, Dialog, ErrorState, Select, Spinner, Tag } from "@/ui";

export interface AddFromFolderDialogProps {
  /** The folder to look in; null keeps the dialog closed. */
  path: string | null;
  groups: SiteGroup[];
  onClose: () => void;
  onAdded: (result: AddSitesResult) => void;
  /** Look somewhere else (opens the folder chooser again). */
  onChooseAnother: () => void;
}

function lastSegment(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/**
 * "Add sites from a folder": what was found in the folder (one or two levels
 * down), every new one ticked, added in one go. Nothing is opened or detected
 * in depth; that happens when each site is opened for the first time.
 */
export function AddFromFolderDialog({ path, groups, onClose, onAdded, onChooseAnother }: AddFromFolderDialogProps) {
  const intl = useIntl();
  const [result, setResult] = useState<ScanSitesResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [scanning, setScanning] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [group, setGroup] = useState("");
  const [adding, setAdding] = useState(false);
  const scan = useRef<{ id: string; controller: AbortController } | null>(null);

  const stop = () => {
    const running = scan.current;
    if (!running) return;
    scan.current = null;
    running.controller.abort();
    void api("POST /api/sites/scan/cancel", { body: { id: running.id } }).catch(() => undefined);
    setScanning(false);
  };

  useEffect(() => {
    if (!path) return;
    setResult(null);
    setError(null);
    setGroup("");
    const id = `scan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    scan.current = { id, controller };
    setScanning(true);
    api("POST /api/sites/scan", { body: { path, id, depth: 2 }, signal: controller.signal })
      .then((found) => {
        if (scan.current?.id !== id) return;
        setResult(found);
        setTicked(new Set(found.sites.filter((site) => !site.known).map((site) => site.path)));
      })
      .catch((caught: unknown) => {
        if (scan.current?.id === id) setError(caught);
      })
      .finally(() => {
        if (scan.current?.id === id) {
          scan.current = null;
          setScanning(false);
        }
      });
    return stop;
  }, [path]);

  const fresh = useMemo(() => result?.sites.filter((site) => !site.known) ?? [], [result]);
  const known = (result?.sites.length ?? 0) - fresh.length;
  const allTicked = fresh.length > 0 && fresh.every((site) => ticked.has(site.path));
  const folderName = path ? lastSegment(path) : "";

  const add = async () => {
    if (ticked.size === 0) return;
    setAdding(true);
    setError(null);
    try {
      const added = await api("POST /api/sites/add", { body: { paths: [...ticked], ...(group ? { group } : {}) } });
      onAdded(added);
    } catch (caught) {
      setError(caught);
    } finally {
      setAdding(false);
    }
  };

  const toggle = (sitePath: string, on: boolean) => {
    const next = new Set(ticked);
    if (on) next.add(sitePath);
    else next.delete(sitePath);
    setTicked(next);
  };

  let body;
  if (scanning) {
    body = (
      <div className="sites-scan__state" role="status">
        <Spinner label={/* i18n: Screen reader label of the spinner in Add sites from a folder while the app looks through the folder. */ intl.formatMessage({ id: "agm49zl6", defaultMessage: "Looking for sites" })} />
        <span>
          {intl.formatMessage(
            // i18n: Add sites from a folder, while the app looks through the chosen folder and the folders in it. {folder} is the folder's name, shown in bold.
            { id: "ki0nuund", defaultMessage: "Looking for sites in <strong>{folder}</strong>, two levels down…" },
            { folder: folderName, strong: (chunks) => <strong>{chunks}</strong> },
          )}
        </span>
        <Button size="sm" variant="secondary" onClick={stop}>
          {/* i18n: Button in Add sites from a folder: stops looking through the folder, keeping what was found so far. Keep it short. */ intl.formatMessage({ id: "scy0vfq7", defaultMessage: "Stop looking" })}
        </Button>
      </div>
    );
  } else if (error && !result) {
    body = (
      <ErrorState
        compact
        // i18n: Error title in Add sites from a folder when the folder couldn't be looked through; the error below says why.
        title={intl.formatMessage({ id: "b9hyof6k", defaultMessage: "Couldn’t look in that folder" })}
        error={error}
        actions={
          <Button size="sm" variant="secondary" onClick={onChooseAnother}>
            {/* i18n: Button under “Couldn’t look in that folder”: opens the folder browser again. */ intl.formatMessage({ id: "pvpb04jm", defaultMessage: "Choose another folder" })}
          </Button>
        }
      />
    );
  } else if (result && result.sites.length === 0) {
    body = (
      <div className="sites-scan__state">
        <p className="sites-scan__lead">
          {result.cancelled
            ? /* i18n: Add sites from a folder, after Stop looking, when nothing had been found yet. */ intl.formatMessage({ id: "offc7yjc", defaultMessage: "Stopped before any sites were found." })
            : intl.formatMessage(
                // i18n: Add sites from a folder, when the folder has no sites in it. {folder} is the folder's name.
                { id: "xeuoqxdr", defaultMessage: "No sites in “{folder}”." },
                { folder: folderName },
              )}
        </p>
        <p className="g-hint">
          {
            /* i18n: Under “No sites in …” in Add sites from a folder: what counts as a site. astro.config,
               eleventy.config, hugo.toml, package.json and node_modules are file and folder names: keep
               them as they are. A framework is the tool a site is built with, such as Astro or Hugo. */
            intl.formatMessage({
              id: "x0tcsl9e",
              defaultMessage:
                "A site is a folder with its framework’s settings file (astro.config, eleventy.config, hugo.toml…) or a package.json that names one. Folders inside sites, hidden folders and node_modules aren’t looked in.",
            })
          }
        </p>
      </div>
    );
  } else if (result) {
    body = (
      <>
        <div className="sites-scan__head">
          <Checkbox
            checked={allTicked}
            disabled={fresh.length === 0}
            onChange={(on) => setTicked(on ? new Set(fresh.map((site) => site.path)) : new Set())}
            label={
              fresh.length
                ? intl.formatMessage(
                    /* i18n: Checkbox over the sites found in a folder (Add sites from a folder):
                       ticks or unticks them all. */
                    { id: "x3exne51", defaultMessage: "{count, plural, one {# new site found} other {# new sites found}}" },
                    { count: fresh.length },
                  )
                : /* i18n: Label of the checkbox over the sites found in a folder, when every one of them is in the Sites list already (the checkbox is then off). */ intl.formatMessage({ id: "g5cszxag", defaultMessage: "Every site here is already in your list" })
            }
          />
          {known > 0 ? (
            <span className="g-hint">
              {intl.formatMessage(
                /* i18n: Beside the sites found in a folder: how many of them the Sites list already
                   has. */
                { id: "e2wehzk0", defaultMessage: "{count, plural, one {# site already in your list} other {# sites already in your list}}" },
                { count: known },
              )}
            </span>
          ) : null}
        </div>
        <ul className="sites-scan__list" aria-label={/* i18n: Screen reader name of the list of sites found in a folder, in Add sites from a folder. */ intl.formatMessage({ id: "t4hrrrbg", defaultMessage: "Sites found" })}>
          {result.sites.map((site) => (
            <li key={site.path} className="sites-scan__row">
              <Checkbox
                checked={!site.known && ticked.has(site.path)}
                disabled={site.known}
                onChange={(on) => toggle(site.path, on)}
                label={<span className="sites-scan__name">{site.name}</span>}
                description={<span className="g-mono sites-scan__path">{site.path}</span>}
              />
              <span className="sites-scan__meta">
                <Tag variant="mono">{site.framework.version ? `${site.framework.name} ${site.framework.version}` : site.framework.name}</Tag>
                {site.known ? <Badge tone="neutral">{/* i18n: Badge on a site found in a folder that the Sites list already has. Keep it short. */ intl.formatMessage({ id: "ohh6f5ie", defaultMessage: "In your list" })}</Badge> : null}
              </span>
            </li>
          ))}
        </ul>
        {result.truncated ? (
          <p className="g-hint">
            {/* i18n: Under the sites found in a folder, when the search reached the most folders it looks through. */ intl.formatMessage({ id: "kj7hhvb0", defaultMessage: "The search stopped at its limit, so there may be more sites further in. Choose a folder closer to them to see the rest." })}
          </p>
        ) : null}
        {result.cancelled ? (
          <p className="g-hint">{/* i18n: Under the sites found in a folder, after Stop looking. */ intl.formatMessage({ id: "jdulons6", defaultMessage: "The search was stopped, so this list may be incomplete." })}</p>
        ) : null}
        {result.skippedLinks > 0 ? (
          <p className="g-hint">
            {intl.formatMessage(
              /* i18n: Under the sites found in a folder: shortcuts (symbolic links) to other
                 folders the search left alone. */
              { id: "gdaatomy", defaultMessage: "{count, plural, one {# link to a folder wasn’t followed.} other {# links to folders weren’t followed.}}" },
              { count: result.skippedLinks },
            )}
          </p>
        ) : null}
        {groups.length > 0 ? (
          <label className="sites-scan__group">
            <span className="g-label">{/* i18n: Label of the menu of groups in Add sites from a folder: the group the added sites go in. Group is a glossary term (a set of sites, often one client's). */ intl.formatMessage({ id: "j2s1jn52", defaultMessage: "File them under" })}</span>
            <Select
              value={group}
              onChange={setGroup}
              options={[
                { value: "", label: /* i18n: First choice in the File them under menu: add the sites without a group. Keep it short. */ intl.formatMessage({ id: "eu7q4gfn", defaultMessage: "No group" }) },
                ...groups.map((entry) => ({ value: entry.id, label: entry.name })),
              ]}
            />
          </label>
        ) : null}
        {error ? <ErrorState compact title={/* i18n: Error title in Add sites from a folder when adding the ticked sites failed; the error below says why. */ intl.formatMessage({ id: "r0u325pf", defaultMessage: "Couldn’t add the sites" })} error={error} /> : null}
      </>
    );
  }

  return (
    <Dialog
      open={path !== null}
      onClose={() => {
        stop();
        onClose();
      }}
      // i18n: Title of the dialog listing the sites found in a folder, to add them to the Sites list.
      title={intl.formatMessage({ id: "li2z057f", defaultMessage: "Add sites from a folder" })}
      description={path ? <span className="g-mono sites-scan__where">{path}</span> : undefined}
      size="lg"
      dismissible={!adding}
      footer={
        <>
          <Button variant="quiet" onClick={onChooseAnother} disabled={adding || scanning}>
            {/* i18n: Button in Add sites from a folder: opens the folder browser to choose another folder. */ intl.formatMessage({ id: "glc9e8d2", defaultMessage: "Look somewhere else" })}
          </Button>
          <span className="g-toolbar__spacer" />
          <Button variant="secondary" onClick={() => (stop(), onClose())} disabled={adding}>
            {/* i18n: Button in Add sites from a folder: closes it without adding anything. Keep it short. */ intl.formatMessage({ id: "kwshtq0q", defaultMessage: "Not now" })}
          </Button>
          <Button
            variant="primary"
            disabled={ticked.size === 0 || scanning}
            busy={adding}
            busyLabel={/* i18n: Shown on the Add sites button, in place of its label, while the sites are being added. Keep it short. */ intl.formatMessage({ id: "wjix5ykx", defaultMessage: "Adding…" })}
            onClick={() => void add()}
          >
            {ticked.size > 0
              ? /* i18n: Button that adds the ticked sites to the Sites list. */ intl.formatMessage({ id: "naex1vkq", defaultMessage: "{count, plural, one {Add # site} other {Add # sites}}" }, { count: ticked.size })
              : /* i18n: Button in Add sites from a folder, disabled while no site is ticked. Keep it short. */ intl.formatMessage({ id: "c8godavx", defaultMessage: "Add sites" })}
          </Button>
        </>
      }
    >
      <div className="sites-scan">{body}</div>
      <p className="g-hint sites-scan__note">
        {/* i18n: Note at the foot of Add sites from a folder. “This list” is the Sites list. */ intl.formatMessage({ id: "wojqc4oa", defaultMessage: "Adding a site only puts it in this list. Nothing in its folder changes, and it opens the first time you choose it." })}
      </p>
    </Dialog>
  );
}

export function addedMessage(result: AddSitesResult): { title: string; body: string } {
  const intl = currentIntl();
  const title = result.added.length
    ? /* i18n: Toast title after adding sites from a folder to the Sites list. */ intl.formatMessage({ id: "z9aoswfb", defaultMessage: "{count, plural, one {Added # site} other {Added # sites}}" }, { count: result.added.length })
    : /* i18n: Toast title after Add sites from a folder when none of the ticked sites could be added; the body lists why. */ intl.formatMessage({ id: "m10cxiv7", defaultMessage: "No sites were added" });
  const body = result.skipped.length
    ? intl.formatMessage(
        /* i18n: Toast body after adding sites from a folder. {reasons} is up to two “folder — why”
           notes from the server, as written. */
        {
          id: "m1ktouic",
          defaultMessage: "{count, plural, one {# folder skipped:} other {# folders skipped:}} {reasons}",
        },
        {
          count: result.skipped.length,
          reasons: result.skipped
            .slice(0, 2)
            .map((entry) => `${lastSegment(entry.path)} — ${entry.reason}`)
            .join(" "),
        },
      )
    : /* i18n: Toast body after adding sites from a folder, when every one was added. */ intl.formatMessage({ id: "rr5uz47h", defaultMessage: "Each one opens the first time you choose it. Nothing in their folders changed." });
  return { title, body };
}

