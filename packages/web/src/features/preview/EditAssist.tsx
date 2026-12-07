import { useRef, useState, type CSSProperties, type RefObject } from "react";
import { useIntl } from "react-intl";
import type { OverlayRect, SourceMatch } from "@galley/core/types";
import { MediaPicker } from "@/features/media/MediaPicker";
import { useSite } from "@/lib/stores/site";
import { Button, Popover, ProofMark, Textarea } from "@/ui";
import { matchLabel } from "./clickToEdit";
import { sheetScale } from "./fit";
import type { Assist, ImageSpot } from "./useClickToEdit";

export interface EditAssistProps {
  siteId: string;
  assist: Assist;
  /** The proposed frame, to place popovers over the element that was clicked. */
  frame: RefObject<HTMLIFrameElement | null>;
  onClose: () => void;
  onSaveStored: (value: string) => Promise<void>;
  onChoose: (match: SourceMatch) => void;
  onChooseSpot: (spot: ImageSpot) => void;
  onPickImage: (url: string) => Promise<void>;
  onAsk?: (text: string, kind?: "text" | "image") => void;
  onShowForm?: () => void;
}

/**
 * Where the clicked element sits on screen: the frame's box plus the rect the
 * overlay reported. Computed while rendering so the popover, which measures
 * its anchor in its own layout effect, finds it already in place.
 */
function anchorStyle(frame: HTMLIFrameElement | null, rect: OverlayRect | null): CSSProperties {
  const box = frame?.getBoundingClientRect();
  if (!frame || !box || !rect) return { display: "none" };
  // The page may be shrunk to fit the pane: its coordinates, scaled, are the screen's.
  const scale = sheetScale(frame);
  const left = Math.min(Math.max(box.left + rect.x * scale, box.left), box.right - 8);
  const top = Math.min(Math.max(box.top + rect.y * scale, box.top), box.bottom - 8);
  return {
    left,
    top,
    width: Math.max(1, Math.min(rect.width * scale, box.right - left)),
    height: Math.max(1, Math.min(rect.height * scale, box.bottom - top)),
  };
}

function StoredEditor({ match, label, error, onSave, onClose }: { match: SourceMatch; label: string; error?: string; onSave: (value: string) => Promise<void>; onClose: () => void }) {
  const intl = useIntl();
  const [value, setValue] = useState(match.value);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await onSave(value);
    setBusy(false);
  };
  return (
    <form
      className="preview-assist"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="g-eyebrow">{label}</p>
      <Textarea
        aria-label={label}
        value={value}
        maxRows={10}
        data-autofocus
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void save();
          }
        }}
      />
      <p className="preview-assist__note">
        <ProofMark kind="pilcrow" />
        <span>
          {/* i18n: Note in the click-to-edit popover over the page, when the clicked text is edited as stored (with its formatting marks, such as ** or links). */ intl.formatMessage({
            id: "w64fqy5w",
            defaultMessage: "This text carries formatting the page doesn’t show, like emphasis or a link, so you’re editing it as it’s stored. Keep the marks where you want them.",
          })}
        </span>
      </p>
      {error ? (
        <p className="g-error-text" role="alert">
          <ProofMark kind="bang" />
          <span>{error}</span>
        </p>
      ) : null}
      <div className="preview-assist__actions">
        <Button type="button" variant="quiet" size="sm" onClick={onClose}>
          {/* i18n: Button in the click-to-edit popover that closes it without saving. Short. */ intl.formatMessage({ id: "yftvb02x", defaultMessage: "Leave as is" })}
        </Button>
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          busy={busy}
          // i18n: The Save button of the click-to-edit popover while it saves. Short.
          busyLabel={intl.formatMessage({ id: "v645m39r", defaultMessage: "Saving…" })}
          disabled={value === match.value}
        >
          {/* i18n: Button in the click-to-edit popover that saves the edited text. Short. */ intl.formatMessage({ id: "cxifbo6g", defaultMessage: "Save" })}
        </Button>
      </div>
    </form>
  );
}

/** The popovers of click to edit: edit as stored, choose a place, design text, which image. */
export function EditAssist({ siteId, assist, frame, onClose, onSaveStored, onChoose, onChooseSpot, onPickImage, onAsk, onShowForm }: EditAssistProps) {
  const intl = useIntl();
  const collections = useSite((s) => s.detail?.model.collections);
  const rect = "rect" in assist ? assist.rect : null;
  const anchor = useRef<HTMLDivElement>(null);
  const label = (match: SourceMatch, places = false) => matchLabel(match, collections?.find((collection) => collection.id === match.collection)?.label, { places });
  // Closing by any way (Close, Escape, a click elsewhere on the page) hands focus back to the page that was clicked.
  const close = () => {
    onClose();
    frame.current?.focus();
  };
  // i18n: Button that closes a click-to-edit popover over the page. Short.
  const closeLabel = intl.formatMessage({ id: "hb7ao35u", defaultMessage: "Close" });
  const closeButton = (
    <div className="preview-assist__actions">
      <Button variant="quiet" size="sm" onClick={close}>
        {closeLabel}
      </Button>
    </div>
  );

  const surface = (() => {
    switch (assist.kind) {
      case "stored":
        return <StoredEditor key={`${assist.match.path}:${JSON.stringify(assist.match.location)}`} match={assist.match} label={label(assist.match)} error={assist.error} onSave={onSaveStored} onClose={onClose} />;
      case "choose":
        return (
          <div className="preview-assist">
            <p className="preview-assist__title">
              {/* i18n: Heading of the click-to-edit popover when the clicked text is stored in several places; a list of those places follows. */ intl.formatMessage({ id: "wfur52r2", defaultMessage: "Which one did you mean?" })}
            </p>
            <p className="preview-assist__text">{assist.reason}</p>
            <ul className="preview-assist__choices">
              {assist.matches.map((match) => (
                <li key={`${match.path}:${JSON.stringify(match.location)}`}>
                  <button type="button" className="preview-assist__choice" onClick={() => onChoose(match)}>
                    {/* With each section's place, so two buttons that say the same thing can be told apart. */}
                    <span>{label(match, true)}</span>
                    {!match.editable || match.location.kind === "source" ? <span className="g-faint"> · {/* i18n: After a place in the click-to-edit list of places, when that one is written into the site's code rather than its content. */ intl.formatMessage({ id: "o12kxg1o", defaultMessage: "part of the design" })}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
            {closeButton}
          </div>
        );
      case "design":
        return (
          <div className="preview-assist">
            <p className="preview-assist__title">
              {/* i18n: Heading of the click-to-edit popover when the clicked text is written into the site's code, not its content. */ intl.formatMessage({ id: "tjzns2jp", defaultMessage: "This text is part of the site’s design." })}
            </p>
            <p className="preview-assist__text">
              {intl.formatMessage(
                /* i18n: Under “This text is part of the site’s design.” in the click-to-edit popover. {reason} is a sentence of its own saying why it can't be edited here. The assistant is the AI chat. */
                { id: "dt3w4cnt", defaultMessage: "{reason} The assistant can change it for you." },
                { reason: assist.reason },
              )}
            </p>
            <div className="preview-assist__actions">
              <Button variant="quiet" size="sm" onClick={onClose}>
                {closeLabel}
              </Button>
              {onAsk ? (
                <Button
                  variant="secondary"
                  size="sm"
                  icon="chat"
                  data-autofocus
                  onClick={() => {
                    onAsk(assist.text);
                    onClose();
                  }}
                >
                  {/* i18n: Button in the click-to-edit popover that hands the clicked text to the AI chat to change. */ intl.formatMessage({ id: "ef45buiz", defaultMessage: "Ask the assistant to change it" })}
                </Button>
              ) : null}
            </div>
          </div>
        );
      case "image-unknown":
        return (
          <div className="preview-assist">
            <p className="preview-assist__title">
              {/* i18n: Heading of the click-to-edit popover when the clicked image isn't one of the page's image fields. */ intl.formatMessage({ id: "ejlsqw1k", defaultMessage: "This image can’t be swapped by clicking." })}
            </p>
            <p className="preview-assist__text">
              {/* i18n: Under “This image can’t be swapped by clicking.” The form is the page's form beside the preview; the assistant is the AI chat. */ intl.formatMessage({
                id: "a6fk0o5t",
                defaultMessage: "It isn’t one of this page’s own image fields. If it belongs to a section, change it in the form, in that section’s image field. Otherwise it’s part of the design, and the assistant can change it.",
              })}
            </p>
            <div className="preview-assist__actions">
              <Button variant="quiet" size="sm" onClick={onClose}>
                {closeLabel}
              </Button>
              {onShowForm ? (
                <Button
                  variant="secondary"
                  size="sm"
                  icon="page"
                  data-autofocus
                  onClick={() => {
                    onShowForm();
                    onClose();
                  }}
                >
                  {/* i18n: Button in the click-to-edit popover for an image: shows the page's form beside the preview. Short. */ intl.formatMessage({ id: "d69hs331", defaultMessage: "Show the form" })}
                </Button>
              ) : null}
              {onAsk ? (
                <Button
                  variant={onShowForm ? "quiet" : "secondary"}
                  size="sm"
                  icon="chat"
                  onClick={() => {
                    onAsk(assist.text, "image");
                    onClose();
                  }}
                >
                  {/* i18n: Button in the click-to-edit popover for an image: hands it to the AI chat to change. Short. */ intl.formatMessage({ id: "z22cg7us", defaultMessage: "Ask the assistant" })}
                </Button>
              ) : null}
            </div>
          </div>
        );
      case "image":
        if (assist.chosen) return null;
        return (
          <div className="preview-assist">
            <p className="preview-assist__title">
              {/* i18n: Heading of the click-to-edit popover when the clicked image fills several fields of the page; a list of them follows. */ intl.formatMessage({ id: "b0fzbc7n", defaultMessage: "This image is used in more than one place." })}
            </p>
            <ul className="preview-assist__choices">
              {assist.spots.map((spot) => (
                <li key={JSON.stringify(spot.path)}>
                  <button type="button" className="preview-assist__choice" onClick={() => onChooseSpot(spot)}>
                    {spot.label}
                  </button>
                </li>
              ))}
            </ul>
            {closeButton}
          </div>
        );
      default:
        return null;
    }
  })();

  return (
    <>
      <div ref={anchor} className="preview-anchor" style={anchorStyle(frame.current, rect)} aria-hidden="true" />
      <Popover open={surface !== null} onClose={close} anchor={anchor} placement="bottom-start" role="dialog" aria-label={/* i18n: Screen reader name of the click-to-edit popover over the preview. */ intl.formatMessage({ id: "yc80z4ds", defaultMessage: "Edit on the page" })} className="preview-assist-surface">
        {surface}
      </Popover>
      {assist.kind === "image" ? <MediaPicker siteId={siteId} open={assist.chosen !== null} onClose={onClose} onPick={(url) => void onPickImage(url)} /> : null}
    </>
  );
}
