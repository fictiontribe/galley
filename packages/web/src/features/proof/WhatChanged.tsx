import { useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { FieldChange, FileChange, FileDiff, JsonValue } from "@galley/core/types";
import { api, errorShape, isApiFailure, rawFileUrl } from "@/lib/api";
import { storeWrittenEntry } from "@/lib/entryWrites";
import { bytes } from "@/lib/format";
import { currentIntl } from "@/lib/intl";
import { useChanges } from "@/lib/stores/changes";
import { notify } from "@/lib/stores/toasts";
import { putBackOp } from "@/features/content/form/marks";
import { Button, ConfirmDialog, ErrorState, Skeleton } from "@/ui";
import { ProofText, foldUnchanged, hasChanges, hasInlineMarkdown, similarity, wordDiff, type ProofPart } from "@/ui/diff";
import { bodyOf, changeHeading, isText, movedText, valueWords, withPublishedBody } from "./changes";
import { useFileDiff } from "./useFileDiff";
import { useSectionLabels } from "./useNames";
import { useMay } from "@/lib/may";

/** Long values fold to this many words either side of each change. */
const CONTEXT_WORDS = 10;

function Line({ side, children, summary = false }: { side: "before" | "after"; children: ReactNode; summary?: boolean }) {
  const intl = useIntl();
  return (
    <div className={`g-change__line g-change__line--${side}${summary ? " proof-summary" : ""}`}>
      <span>
        <span className="g-sr">
          {side === "before"
            ? /* i18n: Read by screen readers before a field's published value on Proof. */ intl.formatMessage({ id: "pfqlm68w", defaultMessage: "Before:" })
            : /* i18n: Read by screen readers before a field's new value on Proof. */ intl.formatMessage({ id: "p7p46uiy", defaultMessage: "After:" })}{" "}
        </span>
        {children}
      </span>
    </div>
  );
}

/** Whether a stretch of text is long enough to fold. */
const isLong = (value: JsonValue | undefined) => typeof value === "string" && value.split(/\s+/).length > 60;

/** Whether a field's text carries inline Markdown, so "Show as stored" means something. */
const usesMarkdown = (change: FieldChange) => (isText(change.before) && hasInlineMarkdown(change.before)) || (isText(change.after) && hasInlineMarkdown(change.after));

/** A whole value: as it reads (Markdown rendered) or as stored. */
function Value({ value, rendered }: { value: JsonValue | undefined; rendered: boolean }) {
  const labels = useSectionLabels();
  if (rendered && isText(value) && value !== "" && hasInlineMarkdown(value)) return <ProofText parts={[{ kind: "same", text: value }]} markdown />;
  return <>{valueWords(value, labels).text}</>;
}

/** Whether a value shows as a summary ("7 details"), which is set plain rather than as inserted or deleted text. */
function useIsSummary(value: JsonValue | undefined): boolean {
  const labels = useSectionLabels();
  return valueWords(value, labels).summary;
}

/** The toggle between the text as it reads and its exact stored characters. */
function StoredToggle({ stored, onChange }: { stored: boolean; onChange: (stored: boolean) => void }) {
  const intl = useIntl();
  return (
    <Button
      variant="quiet"
      size="sm"
      onClick={() => onChange(!stored)}
      title={
        stored
          ? /* i18n: Tooltip of Show as it reads on Proof: shows text with its bold, italics and links rendered. */ intl.formatMessage({ id: "punzkhdl", defaultMessage: "Show emphasis and links as they appear on the page" })
          : /* i18n: Tooltip of Show as stored on Proof: shows the text's Markdown marks (*, _, [ ]) as saved. */ intl.formatMessage({ id: "mpdrv0v1", defaultMessage: "Show the exact characters that are saved, with their formatting marks" })
      }
    >
      {stored
        ? /* i18n: Toggle button on Proof that shows a changed text as it reads on the page. Short. */ intl.formatMessage({ id: "qhg3d5rw", defaultMessage: "Show as it reads" })
        : /* i18n: Toggle button on Proof that shows a changed text's exact saved characters, formatting marks included. Short. */ intl.formatMessage({ id: "toirkr6j", defaultMessage: "Show as stored" })}
    </Button>
  );
}

function FieldValue({ change, rendered }: { change: FieldChange; rendered: boolean }) {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(false);
  const { before, after } = change;
  const beforeSummary = useIsSummary(before);
  const afterSummary = useIsSummary(after);

  // A moved item's own edits are rows of their own.
  if (change.kind === "moved") return <div className="g-change__line g-muted">{movedText(change)}</div>;
  if (change.kind === "added") {
    return (
      <Line side="after" summary={afterSummary}>
        <Value value={after} rendered={rendered} />
      </Line>
    );
  }
  if (change.kind === "removed") {
    return (
      <Line side="before" summary={beforeSummary}>
        <Value value={before} rendered={rendered} />
      </Line>
    );
  }
  if (isText(before) && isText(after)) {
    const parts = wordDiff(before, after);
    if (similarity(parts) >= 0.45 && hasChanges(parts)) {
      const folded = expanded ? parts : foldUnchanged(parts, CONTEXT_WORDS);
      return (
        <div className="g-change__line g-change__line--words">
          <ProofText parts={folded} markdown={rendered} />
          {folded !== parts ? (
            <button type="button" className="app-link-button proof-more" onClick={() => setExpanded(true)}>
              {/* i18n: Link button on Proof that unfolds a long changed text shown in part. Short. */ intl.formatMessage({ id: "q8iwuw2m", defaultMessage: "Show all" })}
            </button>
          ) : null}
        </div>
      );
    }
  }
  const long = !expanded && (isLong(before) || isLong(after));
  return (
    <>
      <Line side="before" summary={beforeSummary}>
        <span className={long ? "proof-clamp" : undefined}>
          <Value value={before} rendered={rendered} />
        </span>
      </Line>
      <Line side="after" summary={afterSummary}>
        <span className={long ? "proof-clamp" : undefined}>
          <Value value={after} rendered={rendered} />
        </span>
      </Line>
      {long ? (
        <div className="g-change__line">
          <button type="button" className="app-link-button proof-more" onClick={() => setExpanded(true)}>
            {/* i18n: Link button on Proof that unfolds a long value shown in part. Short. */ intl.formatMessage({ id: "ehnadtqe", defaultMessage: "Show all" })}
          </button>
        </div>
      ) : null}
    </>
  );
}

/** Whether a change names a place in a list, which shifts as items come, go and move. */
const usesPositions = (change: FieldChange) => change.field.some((segment) => typeof segment === "number");

/**
 * Put one change back the way it was published (the op comes from the form's
 * marks: old value, field out, item out, item back in its place, item moved
 * back). A change that names a list position is first matched against the
 * changes as they are now, so an op is never built from a list that has
 * shifted since it was shown.
 */
async function putBack(siteId: string, path: string, change: FieldChange, rows: readonly FieldChange[]): Promise<void> {
  let current = change;
  let siblings = rows;
  if (usesPositions(change)) {
    const fresh = await api("GET /api/sites/:siteId/changes", { params: { siteId } });
    siblings = fresh.files.find((file) => file.path === path)?.fieldChanges ?? [];
    const same = siblings.find((other) => JSON.stringify(other) === JSON.stringify(change));
    if (!same) {
      void useChanges.getState().refresh();
      throw new Error(
        /* i18n: Toast body when Put back on Proof found the page changed since the list was shown. */ currentIntl().formatMessage({ id: "is9cbie7", defaultMessage: "The page changed since this list was shown. Check the list again, then put it back." }),
      );
    }
    current = same;
  }
  const op = putBackOp(current, siblings);
  if (!op) throw new Error(/* i18n: Toast body when one change on Proof can't be undone without others. */ currentIntl().formatMessage({ id: "n76s8qs4", defaultMessage: "This change can’t be put back on its own." }));
  const result = await api("PATCH /api/sites/:siteId/entry", { params: { siteId }, query: { path }, body: { ops: [op] } });
  const refusal = result.refused[0];
  if (refusal) throw new Error(refusal.reason);
  // The editor shares this copy, so its form updates without announcing anything.
  storeWrittenEntry(siteId, result.entry);
  // Positions of the other rows may have shifted; show them as they are now rather than after the next change event.
  void useChanges.getState().refresh();
}

function FieldChangeView({ siteId, path, change, rows }: { siteId: string; path: string; change: FieldChange; rows: readonly FieldChange[] }) {
  const intl = useIntl();
  const { lead, rest, badge } = changeHeading(change);
  const name = lead ? `${lead} › ${rest}` : rest;
  // No button where the result would be a guess (see putBackOp).
  const canPutBack = putBackOp(change, rows) !== null;
  const [busy, setBusy] = useState(false);
  const [stored, setStored] = useState(false);
  const markdown = usesMarkdown(change);
  const run = async () => {
    setBusy(true);
    try {
      await putBack(siteId, path, change, rows);
      notify({
        tone: "neutral",
        // i18n: Toast title after Put back on one change on Proof. {name} is the field or section's name as the form shows it (“Hero › Heading”).
        title: intl.formatMessage({ id: "pmtow2s3", defaultMessage: "Put back {name}" }, { name }),
        body:
          change.kind === "moved"
            ? /* i18n: Toast body after a moved section or card was put back in its place on Proof. */ intl.formatMessage({ id: "l2jz456c", defaultMessage: "It sits where it does on the live site again." })
            : /* i18n: Toast body after a field or section was put back on Proof. */ intl.formatMessage({ id: "kfl2o6kz", defaultMessage: "It reads as it does on the live site again." }),
      });
    } catch (error) {
      const shape = errorShape(error);
      const body = isApiFailure(error) || !(error instanceof Error) ? shape.message : error.message;
      notify({ tone: "danger", title: /* i18n: Toast title when Put back on one change on Proof failed. {name} is the field or section's name as the form shows it (“Hero › Heading”). */ intl.formatMessage({ id: "jn4q6cb4", defaultMessage: "Couldn’t put back {name}" }, { name }), body, detail: isApiFailure(error) ? shape.detail : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="g-change proof-change" aria-label={change.label}>
      <div className="g-change__head">
        <span className="g-change__path">
          {lead ? (
            <>
              <b>{lead}</b> ›{" "}
            </>
          ) : null}
          {rest}
        </span>
        {badge ? <span className="g-change__entry">{badge}</span> : null}
      </div>
      <div className="g-change__actions">
        {markdown ? <StoredToggle stored={stored} onChange={setStored} /> : null}
        {canPutBack ? (
          <Button
            variant="quiet"
            size="sm"
            busy={busy}
            // i18n: The Put back button on one change on Proof while it works. Short.
            busyLabel={intl.formatMessage({ id: "gr3ojowe", defaultMessage: "Putting back" })}
            onClick={() => void run()}
            title={
              change.kind === "moved"
                ? /* i18n: Tooltip of Put back on a moved section or card on Proof. */ intl.formatMessage({ id: "jm1wpi9c", defaultMessage: "Move it back to where it is on the live site" })
                : /* i18n: Tooltip of Put back on a changed field on Proof. */ intl.formatMessage({ id: "rr0hlzxz", defaultMessage: "Use the published version of this field" })
            }
          >
            {/* i18n: Button on one change on Proof that undoes it, back to the published version. Short. */ intl.formatMessage({ id: "h402rva5", defaultMessage: "Put back" })}
          </Button>
        ) : null}
      </div>
      <FieldValue change={change} rendered={markdown && !stored} />
    </article>
  );
}

/** Edits longer than this many changed words ask before the main text is put back. */
const CONFIRM_WORDS = 30;

const changedWords = (parts: ProofPart[]) =>
  parts.reduce((sum, part) => sum + (part.kind === "ins" || part.kind === "del" ? (part.text.match(/\S+/g) ?? []).length : 0), 0);

/**
 * Put the main text back exactly as published, keeping every field as it is
 * now. The whole file is written in one go against the copy just read, so a
 * change made meanwhile is never overwritten. Resolves with an undo.
 */
async function putBackBody(siteId: string, path: string, published: string): Promise<(() => Promise<void>) | null> {
  const current = await api("GET /api/sites/:siteId/entry", { params: { siteId }, query: { path } });
  const next = withPublishedBody(current.raw, published);
  if (next === null) return null;
  const result = await api("PATCH /api/sites/:siteId/entry", { params: { siteId }, query: { path }, body: { ops: [{ op: "raw", value: next }], baseHash: current.hash } });
  const refusal = result.refused[0];
  if (refusal) throw new Error(refusal.reason);
  storeWrittenEntry(siteId, result.entry);
  return async () => {
    const undone = await api("PATCH /api/sites/:siteId/entry", { params: { siteId }, query: { path }, body: { ops: [{ op: "raw", value: current.raw }], baseHash: result.entry.hash } });
    const refused = undone.refused[0];
    if (refused) throw new Error(refused.reason);
    storeWrittenEntry(siteId, undone.entry);
  };
}

function BodyChange({ siteId, path, diff }: { siteId: string; path: string; diff: FileDiff }) {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(false);
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const before = bodyOf(diff.before);
  const after = bodyOf(diff.after);
  const parts = wordDiff(before, after);
  const folded = expanded ? parts : foldUnchanged(parts, 14, 90);
  const markdown = hasInlineMarkdown(before) || hasInlineMarkdown(after);
  const words = changedWords(parts);
  const canPutBack = diff.status === "modified" && diff.before !== null && diff.after !== null && withPublishedBody(diff.after, diff.before) !== null;

  const run = async () => {
    if (diff.before === null) return;
    setBusy(true);
    try {
      const undo = await putBackBody(siteId, path, diff.before);
      if (!undo) {
        notify({
          tone: "neutral",
          // i18n: Toast title after Put back on a page's main text on Proof, when nothing differed.
          title: intl.formatMessage({ id: "egkqwn1f", defaultMessage: "Nothing to put back" }),
          // i18n: Toast body under “Nothing to put back”.
          body: intl.formatMessage({ id: "q4qz11v6", defaultMessage: "The text already matches the published version." }),
        });
        return;
      }
      notify({
        tone: "neutral",
        // i18n: Toast title after a page's main text was put back to the published one on Proof.
        title: intl.formatMessage({ id: "laqjgrm0", defaultMessage: "Put back the main text" }),
        // i18n: Toast body under “Put back the main text”. The fields are the page's other fields, which stay edited.
        body: intl.formatMessage({ id: "brtldhgt", defaultMessage: "It reads as it does on the live site again. The fields keep their edits." }),
        action: {
          // i18n: Toast button that brings back the main text as it was before Put back. Short.
          label: intl.formatMessage({ id: "u91y3k7t", defaultMessage: "Undo" }),
          onClick: () =>
            void undo().catch((error: unknown) =>
              notify({
                tone: "danger",
                // i18n: Toast title when undoing Put back on a page's main text failed.
                title: intl.formatMessage({ id: "fs0fszoc", defaultMessage: "Couldn’t undo" }),
                body: error instanceof Error && !isApiFailure(error) ? error.message : errorShape(error).message,
              }),
            ),
        },
      });
    } finally {
      setBusy(false);
    }
  };
  const runNow = () =>
    run().catch((error: unknown) => {
      const shape = errorShape(error);
      notify({
        tone: "danger",
        // i18n: Toast title when putting a page's main text back on Proof failed.
        title: intl.formatMessage({ id: "p2z432i3", defaultMessage: "Couldn’t put back the main text" }),
        body: error instanceof Error && !isApiFailure(error) ? error.message : shape.message,
        detail: isApiFailure(error) ? shape.detail : undefined,
      });
    });

  return (
    <section className="proof-body" aria-label={/* i18n: Screen reader name of the part of Proof showing a page's main text (its body) before and after. */ intl.formatMessage({ id: "ydwi9vu9", defaultMessage: "Main text" })}>
      <div className="proof-body__head">
        <p className="g-eyebrow">{/* i18n: Small label over a page's main text (its body) on Proof. Short. */ intl.formatMessage({ id: "lmz4rizd", defaultMessage: "Main text" })}</p>
        <div className="g-change__actions">
          {markdown ? <StoredToggle stored={stored} onChange={setStored} /> : null}
          {canPutBack ? (
            <Button
              variant="quiet"
              size="sm"
              busy={busy}
              // i18n: The Put back button on a page's main text while it works. Short.
              busyLabel={intl.formatMessage({ id: "x1fnpwfe", defaultMessage: "Putting back" })}
              // i18n: Tooltip of Put back on a page's main text on Proof.
              title={intl.formatMessage({ id: "mowlfcls", defaultMessage: "Use the published version of the main text" })}
              onClick={() => (words > CONFIRM_WORDS ? setConfirming(true) : void runNow())}
            >
              {/* i18n: Button on Proof that puts a page's main text back to the published one. Short. */ intl.formatMessage({ id: "q0ktfg4c", defaultMessage: "Put back" })}
            </Button>
          ) : null}
        </div>
      </div>
      {hasChanges(parts) ? (
        <div className="g-proof-text proof-body__text">
          <ProofText parts={folded} markdown={markdown && !stored} />
        </div>
      ) : (
        <p className="g-muted">{/* i18n: On Proof, in place of a page's main text when only its spacing or line breaks differ. */ intl.formatMessage({ id: "uq5f7xyy", defaultMessage: "Only spacing or line breaks changed." })}</p>
      )}
      {folded !== parts ? (
        <button type="button" className="app-link-button proof-more" onClick={() => setExpanded(true)}>
          {/* i18n: Link button on Proof that unfolds a page's main text shown in part. Short. */ intl.formatMessage({ id: "jfqsebp0", defaultMessage: "Show the whole text" })}
        </button>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        // i18n: Title of the dialog that asks before putting back a page's main text with many edits.
        title={intl.formatMessage({ id: "zs1qmqar", defaultMessage: "Put back the main text?" })}
        body={intl.formatMessage(
          // i18n: Body of the Put back the main text dialog. {count} is how many words were changed. The fields are the page's other fields.
          { id: "w6w6olzc", defaultMessage: "This throws away {count, plural, one {# changed word} other {# changed words}} in the main text and puts back the published text. The fields keep their edits." },
          { count: words },
        )}
        // i18n: Confirm button of the Put back the main text dialog. Short.
        confirmLabel={intl.formatMessage({ id: "l5yrvewl", defaultMessage: "Put back" })}
        // i18n: The same button while it works. Short.
        busyLabel={intl.formatMessage({ id: "oyf8lb5s", defaultMessage: "Putting back…" })}
        // i18n: Cancel button of the Put back the main text dialog: keeps the edits. Short.
        cancelLabel={intl.formatMessage({ id: "passticf", defaultMessage: "Keep editing" })}
        // i18n: Error heading in the Put back the main text dialog when it failed.
        errorTitle={intl.formatMessage({ id: "nw9n2ees", defaultMessage: "Couldn’t put back the main text" })}
        onConfirm={run}
      />
    </section>
  );
}

function Picture({ src, label, removed, size: fileSize }: { src: string; label: string; removed?: boolean; size?: number }) {
  const intl = useIntl();
  const [size, setSize] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <figure className={removed ? "proof-image proof-image--before" : "proof-image"}>
      <div className="proof-image__frame g-crop">
        {failed ? (
          <p className="g-hint">{/* i18n: On Proof, in place of an image that couldn't be loaded. */ intl.formatMessage({ id: "cf435kr2", defaultMessage: "This image can’t be shown here." })}</p>
        ) : (
          <img
            src={src}
            alt={label}
            onLoad={(event) => setSize(`${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`)}
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <figcaption className="proof-image__caption">
        <span className="g-eyebrow">{label}</span>
        {size || fileSize ? <span className="g-mono g-faint">{[size, fileSize ? bytes(fileSize) : null].filter(Boolean).join(" · ")}</span> : null}
      </figcaption>
    </figure>
  );
}

function ImageCompare({ siteId, change, diff }: { siteId: string; change: FileChange; diff: FileDiff | undefined }) {
  const intl = useIntl();
  const before = diff?.beforeMediaUrl ?? rawFileUrl(siteId, change.path, "base");
  const after = diff?.afterMediaUrl ?? rawFileUrl(siteId, change.path);
  return (
    <div className={change.status === "modified" ? "proof-images proof-images--pair" : "proof-images"}>
      {change.status !== "added" ? (
        <Picture
          src={before}
          label={
            change.status === "deleted"
              ? /* i18n: Label over (and alt text of) an image deleted since the last publish, on Proof. Short. */ intl.formatMessage({ id: "q3wjzkgx", defaultMessage: "Removed" })
              : /* i18n: Label over (and alt text of) the published image, beside the changed one, on Proof. Short. */ intl.formatMessage({ id: "lre857ph", defaultMessage: "Before" })
          }
          removed
        />
      ) : null}
      {change.status !== "deleted" ? (
        <Picture
          src={after}
          label={
            change.status === "added"
              ? /* i18n: Label over (and alt text of) an image added since the last publish, on Proof. Short. */ intl.formatMessage({ id: "zqi9kb41", defaultMessage: "New image" })
              : /* i18n: Label over (and alt text of) the changed image, beside the published one, on Proof. Short. */ intl.formatMessage({ id: "lenmc6yo", defaultMessage: "After" })
          }
          size={change.media?.size}
        />
      ) : null}
    </div>
  );
}

/** "What changed": the change in content terms — fields, body, images. */
export function WhatChanged({ siteId, change }: { siteId: string; change: FileChange }) {
  const intl = useIntl();
  const needsDiff = Boolean(change.bodyChanged) || change.binary;
  const diff = useFileDiff(siteId, change, needsDiff);
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");
  const publisher = mayPublish ? "you" : "other";

  if (change.binary) return <ImageCompare siteId={siteId} change={change} diff={diff.data} />;

  const fields = change.fieldChanges ?? [];
  return (
    <div className="proof-what">
      {change.status === "deleted" ? (
        <p className="proof-note">
          {intl.formatMessage(
            /* i18n: On Proof, about a page or file deleted since the last publish. {kind} is page for a page of the site, other for any
               other file. {publisher} is you when the person may publish, other when an editor or owner (roles) publishes for them. */
            {
              id: "yv7uinkt",
              defaultMessage:
                "{kind, select, page {This page will be removed from the site when {publisher, select, you {you publish} other {an editor or owner publishes}}.} other {This file will be removed from the site when {publisher, select, you {you publish} other {an editor or owner publishes}}.}}",
            },
            { kind: change.collection ? "page" : "other", publisher },
          )}
        </p>
      ) : null}
      {change.status === "added" && fields.length === 0 && !change.bodyChanged ? (
        <p className="proof-note">
          {intl.formatMessage(
            /* i18n: On Proof, about a page or file added since the last publish. {publisher} is you when the person may publish, other
               when an editor or owner (roles) publishes for them. */
            { id: "joxbp098", defaultMessage: "New — everything in it will go live when {publisher, select, you {you publish} other {an editor or owner publishes}}." },
            { publisher },
          )}
        </p>
      ) : null}
      {fields.length > 0 ? (
        <div className="app-card proof-fields">
          {fields.map((field) => (
            <FieldChangeView key={`${field.kind}:${JSON.stringify(field.field)}`} siteId={siteId} path={change.path} change={field} rows={fields} />
          ))}
        </div>
      ) : null}
      {needsDiff ? (
        diff.loading ? (
          <div className="proof-body" aria-busy="true">
            <Skeleton lines={4} />
          </div>
        ) : diff.data ? (
          <BodyChange siteId={siteId} path={change.path} diff={diff.data} />
        ) : (
          <ErrorState
            compact
            // i18n: Error on Proof when a page's main text (before and after) can't be loaded.
            title={intl.formatMessage({ id: "g54880y6", defaultMessage: "Couldn’t show the main text" })}
            error={diff.error}
            onRetry={() => void diff.refetch()}
          />
        )
      ) : null}
      {fields.length === 0 && !needsDiff && change.status === "modified" ? (
        <p className="proof-note">
          {change.summary
            ? intl.formatMessage(
                /* i18n: On Proof, about a changed file with nothing to show in words. {summary} is what changed, in the server's words (a
                   sentence). Source is the tab beside it. */
                { id: "ojzro3jf", defaultMessage: "{summary} The Source view shows each line." },
                { summary: change.summary },
              )
            : /* i18n: On Proof, about a changed file with nothing to show in words. Source is the tab beside it. */ intl.formatMessage({ id: "t6unxdug", defaultMessage: "The file changed. The Source view shows each line." })}
        </p>
      ) : null}
    </div>
  );
}
