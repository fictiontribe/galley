import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useIntl } from "react-intl";
import { api } from "@/lib/api";
import { useQuery } from "@/lib/query";
import { keys } from "@/lib/sync";
import { Badge, Button, Dialog, ErrorState, Icon, IconButton, Input, Kbd, Skeleton, cx } from "@/ui";

export interface FolderBrowserDialogProps {
  open: boolean;
  onClose: () => void;
  /** Called with the absolute path to open. May throw; the error is shown in the dialog. */
  onOpen: (path: string) => Promise<void>;
  /** "parent": choosing the folder that holds several sites (Add sites from a folder) — the folder being shown is the choice. */
  purpose?: "site" | "parent";
}

interface Row {
  name: string;
  path: string;
  isSite: boolean;
  up?: boolean;
}

/** "/Users/you/Sites" → [["/", "/"], ["Users", "/Users"], …]. Handles Windows drive roots too. */
function segments(path: string): Array<{ label: string; path: string }> {
  const windows = /^[A-Za-z]:[\\/]/.test(path);
  const sep = windows ? "\\" : "/";
  const parts = path.split(/[\\/]/).filter(Boolean);
  const out: Array<{ label: string; path: string }> = [];
  let acc = "";
  parts.forEach((part, index) => {
    acc = windows ? (index === 0 ? `${part}${sep}` : `${acc.replace(/[\\/]$/, "")}${sep}${part}`) : `${acc}/${part}`;
    out.push({ label: part, path: acc });
  });
  return windows ? out : [{ label: "/", path: "/" }, ...out];
}

/** The server's disk, folder by folder (the browser can't see it). Folders that look like sites are flagged. */
export function FolderBrowserDialog({ open, onClose, onOpen, purpose = "site" }: FolderBrowserDialogProps) {
  const intl = useIntl();
  const [path, setPath] = useState<string | undefined>(undefined);
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<unknown>(null);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setOpenError(null);
      setActive(0);
    }
  }, [open]);

  const listing = useQuery(keys.fsList(path ?? ""), () => api("GET /api/fs/list", { query: path ? { path } : {} }), { enabled: open });
  const data = listing.data;

  useEffect(() => {
    if (data) setTyped(data.path);
  }, [data]);

  const rows: Row[] = data
    ? [
        ...(data.parent
          ? [
              {
                // i18n: First row of the folder list in the folder browser: goes to the folder that holds this one.
                name: intl.formatMessage({ id: "t8prn7pg", defaultMessage: "Up one folder" }),
                path: data.parent,
                isSite: false,
                up: true,
              },
            ]
          : []),
        ...data.entries,
      ]
    : [];
  const selected = rows[active];
  const target = purpose === "site" && selected && !selected.up && selected.isSite ? selected : null;
  const openPath = target?.path ?? data?.path;
  const openName = target?.name ?? (data ? (segments(data.path).at(-1)?.label ?? data.path) : "");

  const go = (next: string) => {
    setPath(next);
    setActive(0);
    setOpenError(null);
    list.current?.focus();
  };

  const submit = async (pathToOpen: string | undefined) => {
    if (!pathToOpen) return;
    setOpening(true);
    setOpenError(null);
    try {
      await onOpen(pathToOpen);
    } catch (error) {
      setOpenError(error);
    } finally {
      setOpening(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) return;
    if (event.key === "ArrowDown") setActive((index) => Math.min(rows.length - 1, index + 1));
    else if (event.key === "ArrowUp") setActive((index) => Math.max(0, index - 1));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(rows.length - 1);
    else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit(openPath);
    else if (event.key === "Enter" || event.key === "ArrowRight") {
      if (selected) go(selected.path);
    } else if ((event.key === "Backspace" || event.key === "ArrowLeft") && data?.parent) go(data.parent);
    else return;
    event.preventDefault();
  };

  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        purpose === "parent"
          ? /* i18n: Title of the folder browser when choosing a folder that holds several sites, to add them all to the Sites list. */ intl.formatMessage({ id: "brku048n", defaultMessage: "Add sites from a folder" })
          : /* i18n: Title of the folder browser when choosing one site's folder to open it in this app. */ intl.formatMessage({ id: "hmzutetn", defaultMessage: "Open a site" })
      }
      description={
        purpose === "parent"
          ? /* i18n: Under the title “Add sites from a folder” in the folder browser. */ intl.formatMessage({ id: "tmpz8wcw", defaultMessage: "Go to the folder that holds the sites you look after. The sites in it are listed before anything is added." })
          : /* i18n: Under the title “Open a site” in the folder browser. Publish is a glossary term. */ intl.formatMessage({ id: "qttntfgz", defaultMessage: "Choose the folder your site lives in. Nothing changes until you publish." })
      }
      size="lg"
      dismissible={!opening}
      footer={
        <>
          <span className="app-dialog__hint">
            {purpose === "parent"
              ? intl.formatMessage(
                  /* i18n: Keyboard hint in the folder browser of Add sites from a folder. {enter} is the Enter key
                     and {modEnter} is ⌘ Enter (Ctrl Enter on Windows and Linux), each shown as keys. “This one” is
                     the folder being shown, where the app then looks for sites. */
                  { id: "iduwi7uo", defaultMessage: "{enter} opens a folder · {modEnter} looks in this one" },
                  { enter: <Kbd keys={["enter"]} />, modEnter: <Kbd keys={["mod", "enter"]} /> },
                )
              : intl.formatMessage(
                  /* i18n: Keyboard hint in the folder browser of Open a site. {enter} is the Enter key and
                     {modEnter} is ⌘ Enter (Ctrl Enter on Windows and Linux), each shown as keys. */
                  { id: "e1qglzqd", defaultMessage: "{enter} opens a folder · {modEnter} opens the site" },
                  { enter: <Kbd keys={["enter"]} />, modEnter: <Kbd keys={["mod", "enter"]} /> },
                )}
          </span>
          <Button variant="secondary" onClick={onClose} disabled={opening}>
            {/* i18n: Button in the folder browser: closes it without opening anything. Keep it short. */ intl.formatMessage({ id: "ifdsm7ka", defaultMessage: "Cancel" })}
          </Button>
          <Button
            variant="primary"
            disabled={!openPath}
            busy={opening}
            busyLabel={
              purpose === "parent"
                ? /* i18n: Shown on the folder browser's main button, in place of its label, while the app looks for sites in the chosen folder. Keep it short. */ intl.formatMessage({ id: "f7cf0rtt", defaultMessage: "Looking" })
                : /* i18n: Shown on the folder browser's main button, in place of its label, while the chosen site opens. Keep it short. */ intl.formatMessage({ id: "i0lu2019", defaultMessage: "Opening" })
            }
            onClick={() => void submit(openPath)}
          >
            {purpose === "parent"
              ? openName
                ? intl.formatMessage(
                    // i18n: Main button of the folder browser in Add sites from a folder: looks for sites in the folder. {folder} is the folder's name. Keep it short.
                    { id: "l0ml0etc", defaultMessage: "Look in “{folder}”" },
                    { folder: openName },
                  )
                : /* i18n: Main button of the folder browser in Add sites from a folder, before the folder has loaded: looks for sites in it. Keep it short. */ intl.formatMessage({ id: "ygrzllqw", defaultMessage: "Look here" })
              : openName
                ? intl.formatMessage(
                    // i18n: Main button of the folder browser in Open a site: opens the chosen folder as a site. {folder} is the folder's name. Keep it short.
                    { id: "xuqm2fzb", defaultMessage: "Open “{folder}”" },
                    { folder: openName },
                  )
                : /* i18n: Main button of the folder browser in Open a site, before the folder has loaded: opens it as a site. Keep it short. */ intl.formatMessage({ id: "dwjszapq", defaultMessage: "Open" })}
          </Button>
        </>
      }
    >
      <form
        className="app-folder__path"
        onSubmit={(event) => {
          event.preventDefault();
          if (typed.trim()) go(typed.trim());
        }}
      >
        <Input
          // i18n: Screen reader label of the text field at the top of the folder browser, where a folder's full path can be typed.
          aria-label={intl.formatMessage({ id: "amkjlgdr", defaultMessage: "Folder path" })}
          mono
          size="sm"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          spellCheck={false}
        />
        <IconButton
          icon="arrow-up"
          className="app-rotate-90"
          // i18n: Screen reader label and tooltip of the arrow button beside the Folder path field: goes to the typed path.
          label={intl.formatMessage({ id: "a4qhcc0r", defaultMessage: "Go to this path" })}
          type="submit"
          variant="secondary"
        />
      </form>

      {data ? (
        <nav className="app-folder__crumbs" aria-label={/* i18n: Screen reader name of the row of folder names above the folder list, each a step of the path. */ intl.formatMessage({ id: "aujfqxs6", defaultMessage: "Folder path" })}>
          {segments(data.path).map((segment, index, all) => (
            <span key={segment.path} className="app-folder__crumb">
              {index > 0 ? <span className="g-crumbs__sep" aria-hidden="true">›</span> : null}
              {index === all.length - 1 ? (
                <span aria-current="location">{segment.label}</span>
              ) : (
                <button type="button" className="app-link-button" onClick={() => go(segment.path)}>
                  {segment.label}
                </button>
              )}
            </span>
          ))}
        </nav>
      ) : null}

      <div
        ref={list}
        className="app-folder__list"
        role="listbox"
        // i18n: Screen reader name of the list of folders in the folder browser.
        aria-label={intl.formatMessage({ id: "h9xf32u1", defaultMessage: "Folders" })}
        tabIndex={0}
        aria-activedescendant={selected ? `${listId}-${active}` : undefined}
        aria-busy={listing.loading}
        onKeyDown={onKeyDown}
      >
        {listing.loading ? (
          Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="app-folder__row" aria-hidden="true">
              <Skeleton width={16} height={16} />
              <Skeleton width={120 + ((index * 37) % 90)} height={12} />
            </div>
          ))
        ) : listing.status === "error" && !data ? (
          <ErrorState
            compact
            // i18n: Error title in the folder browser when the folder's contents couldn't be listed; the error below says why.
            title={intl.formatMessage({ id: "dbwhxcdc", defaultMessage: "Couldn’t read this folder" })}
            error={listing.error}
            onRetry={() => void listing.refetch()}
          />
        ) : rows.length === 0 ? (
          <p className="app-folder__empty">{/* i18n: Folder browser, in place of the list, when the folder shown has no folders in it. */ intl.formatMessage({ id: "kf3lo4rw", defaultMessage: "No folders inside this one." })}</p>
        ) : (
          rows.map((row, index) => (
            <div
              key={row.path + (row.up ? "-up" : "")}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={cx("app-folder__row", row.isSite && "app-folder__row--site")}
              onClick={() => setActive(index)}
              onDoubleClick={() => go(row.path)}
            >
              <Icon name={row.up ? "arrow-up" : row.isSite ? "folder-site" : "folder"} />
              <span className="app-folder__name">{row.name}</span>
              {row.isSite ? (
                <Badge tone="accent" mark="reg">
                  {/* i18n: Badge on a folder in the folder browser that has a site's settings files in it. Keep it short. */ intl.formatMessage({ id: "art6n5ji", defaultMessage: "Looks like a site" })}
                </Badge>
              ) : null}
              {!row.up ? <Icon name="chevron-right" className="app-folder__enter" /> : null}
            </div>
          ))
        )}
      </div>
      {openError ? (
        <ErrorState
          compact
          // i18n: Error title in the folder browser when the chosen folder couldn't be opened (as a site, or to look in it); the error below says why.
          title={intl.formatMessage({ id: "vrayu4mu", defaultMessage: "Couldn’t open this folder" })}
          error={openError}
        />
      ) : null}
    </Dialog>
  );
}
