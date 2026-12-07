import { useEffect, useState } from "react";
import type { Field } from "@galley/core/types";
import { useIntl } from "react-intl";
import { message, type Descriptor } from "@/lib/intl";
import { Button, ErrorState, ProofMark } from "@/ui";
import { useForm, useFormState } from "./context";
import { describeStructureLoss, labelForPath, previewValue } from "./labels";
import type { OutsideKind } from "./outside";

/**
 * The file changed under an edit: say so, show what was typed, offer to put it back. `noun` names the file
 * as forms' fileNoun does ("page", "form", "scripts setup"); the title has a whole sentence for each.
 */
export function ConflictNotice({ fields, noun = "page" }: { fields: readonly Field[]; noun?: string }) {
  const intl = useIntl();
  const { store } = useForm();
  const conflict = useFormState((state) => state.conflict);
  // Read, not subscribed: labels only need the section types, and typing shouldn't re-render this.
  const data = store.getState().data;
  if (!conflict) return null;
  const edits = conflict.edits.length + (conflict.body !== null ? 1 : 0);
  const lost = edits + conflict.structure.length;
  return (
    <div className="app-notice app-notice--warning" role="alert">
      <ProofMark kind="bang" className="app-notice__mark" />
      <div className="app-notice__main">
        <p className="app-notice__title">
          {intl.formatMessage(
            /* i18n: Title of the notice in the form when the file changed while the person was editing it. {file} says which file:
               form (a form's file, on Forms), scripts (the site's scripts setup, on Scripts), other (a page or entry). */
            { id: "yk39ebl3", defaultMessage: "{file, select, form {This form changed while you were editing} scripts {This scripts setup changed while you were editing} other {This page changed while you were editing}}" },
            { file: noun === "scripts setup" ? "scripts" : noun },
          )}
        </p>
        <p className="app-notice__body">
          {intl.formatMessage(
            /* i18n: Under “This page changed while you were editing”. {count} is how many of the person's edits weren't saved. The form is
               where the entry is edited, field by field. */
            {
              id: "nt9a7dfo",
              defaultMessage:
                "{count, plural, =1 {A newer version was saved, so your last edit wasn’t saved. The form now shows the newer version.} other {A newer version was saved, so your last # edits weren’t saved. The form now shows the newer version.}}",
            },
            { count: lost },
          )}
        </p>
        {edits > 0 ? (
          <ul className="app-notice__list">
            {conflict.edits.map((edit) => (
              <li key={edit.path.join(".")}>
                <b>{labelForPath(fields, data, edit.path)}</b> <span className="g-muted">{previewValue(edit.value)}</span>
              </li>
            ))}
            {conflict.body !== null ? (
              <li>
                <b>{/* i18n: In the list of edits that weren't saved: the entry's main text (its body). Same words as the Main text heading. */ intl.formatMessage({ id: "umxpswsw", defaultMessage: "Main text" })}</b>{" "}
                <span className="g-muted">{/* i18n: Beside Main text in the list of edits that weren't saved, in place of what was typed. */ intl.formatMessage({ id: "nnmrad0r", defaultMessage: "your changes" })}</span>
              </li>
            ) : null}
          </ul>
        ) : null}
        {conflict.structure.length > 0 ? (
          <>
            <p className="app-notice__body">
              {/* i18n: Over the list of moved, added or removed sections and list items that weren't saved. */ intl.formatMessage({ id: "flgdaeta", defaultMessage: "These can’t be put back, because the sections and items have changed since. Make them again if you still want them:" })}
            </p>
            <ul className="app-notice__list">
              {conflict.structure.map((loss, index) => (
                <li key={index}>{describeStructureLoss(fields, loss)}</li>
              ))}
            </ul>
          </>
        ) : null}
        <div className="app-notice__actions">
          {edits > 0 ? (
            <Button size="sm" variant="secondary" onClick={() => store.actions.reapply()}>
              {/* i18n: Button in the notice about a file that changed while editing: apply the edits that weren't saved to the newer version. Short. */ intl.formatMessage({ id: "v00fl0jh", defaultMessage: "Put my edits back" })}
            </Button>
          ) : null}
          <Button size="sm" variant="quiet" onClick={() => store.actions.dismissConflict()}>
            {edits > 0
              ? /* i18n: Button in the notice about a file that changed while editing: drop the edits that weren't saved. Short. */ intl.formatMessage({ id: "jzyamftz", defaultMessage: "Keep the newer version" })
              : /* i18n: Button that closes the notice about a file that changed while editing. Short. */ intl.formatMessage({ id: "rdgek9zw", defaultMessage: "Dismiss" })}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A save didn't reach the engine (offline, server stopped): the edit is still here; try again. */
export function SaveErrorNotice() {
  const intl = useIntl();
  const { store } = useForm();
  const error = useFormState((state) => state.saveError);
  if (!error) return null;
  return (
    <ErrorState
      compact
      // i18n: Error title in the form when an edit couldn't reach the app's server.
      title={intl.formatMessage({ id: "w2ni2uah", defaultMessage: "Couldn’t save your last edit" })}
      error={error}
      // i18n: Under “Couldn’t save your last edit”. Try again is the button below.
      message={intl.formatMessage({ id: "t02v12e1", defaultMessage: "Your edit is still in the form. Check that the app’s server is running, then try again." })}
      onRetry={() => store.actions.retry()}
      className="app-notice-error"
    />
  );
}

const ORIGIN_WORDS: Record<OutsideKind, Descriptor> = {
  // i18n: Brief note above the form after the assistant changed the page being edited.
  agent: message({ id: "wfx63tk9", defaultMessage: "The assistant changed this page. The form shows its edits." }),
  // i18n: Brief note above the form after the page's file changed outside Galley (in a code editor, say).
  external: message({ id: "rl45ngs8", defaultMessage: "This page changed outside the app. The form shows the latest version." }),
};

const SHOW_MS = 9000;

/** A quiet note when a fresh copy from somewhere else was folded into the form. */
export function OutsideNotice() {
  const intl = useIntl();
  const outside = useFormState((state) => state.outside);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!outside) return;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), SHOW_MS);
    return () => clearTimeout(timer);
  }, [outside]);
  if (!outside || !visible) return null;
  return (
    <p className="g-margin-note app-outside" role="status">
      <ProofMark kind="transpose" />
      <span>{intl.formatMessage(outside.origin === "agent" ? ORIGIN_WORDS.agent : ORIGIN_WORDS.external)}</span>
    </p>
  );
}
