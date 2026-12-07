import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useIntl } from "react-intl";
import { bytes } from "@/lib/format";
import { IconButton, Kbd, ProofMark } from "@/ui";
import { ACCEPTED_TYPES, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from "./attachments";

export interface PendingAttachment {
  id: string;
  name: string;
  mime: string;
  dataUrl: string;
}

export interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  /** A turn is running: Send becomes Stop. */
  busy: boolean;
  /** Sending isn't possible (a send in flight). The box itself stays enabled, so focus stays put. */
  disabled: boolean;
  placeholder: string;
  /** Earlier requests, newest last, for ↑ on an empty box. */
  history: string[];
  attachments: PendingAttachment[];
  onAttach: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  /** Context chips, the mode switch: shown above the text. */
  top?: ReactNode;
  foot?: ReactNode;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}

const MAX_HEIGHT = 220;

/** Enter sends, Shift-Enter makes a new line, ↑ on an empty box brings back the last request. */
export function Composer({ value, onChange, onSend, onStop, busy, disabled, placeholder, history, attachments, onAttach, onRemoveAttachment, top, foot, textareaRef }: ComposerProps) {
  const intl = useIntl();
  const fileInput = useRef<HTMLInputElement>(null);
  const [recall, setRecall] = useState<number | null>(null);

  // Grow with the text, up to a limit, then scroll.
  useLayoutEffect(() => {
    const area = textareaRef.current;
    if (!area) return;
    area.style.blockSize = "auto";
    area.style.blockSize = `${Math.min(MAX_HEIGHT, area.scrollHeight)}px`;
    area.style.overflowY = area.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [value, textareaRef]);

  const canSend = !disabled && !busy && (value.trim().length > 0 || attachments.length > 0);

  return (
    <div className="g-composer chat-composer">
      {top ? <div className="chat-composer__top">{top}</div> : null}
      {attachments.length > 0 ? (
        <ul className="chat-composer__files" aria-label={/* i18n: Screen reader name of the list of images attached to the chat message being written. */ intl.formatMessage({ id: "ezbx6fc1", defaultMessage: "Attached images" })}>
          {attachments.map((file) => (
            <li key={file.id} className="chat-file">
              <img src={file.dataUrl} alt="" className="chat-file__thumb" />
              <span className="chat-file__name" title={file.name}>
                {file.name}
              </span>
              <IconButton
                icon="close"
                // i18n: Button (an ×) that takes an attached image off the chat message being written. {name} is its file name.
                label={intl.formatMessage({ id: "y5d5u3ks", defaultMessage: "Remove {name}" }, { name: file.name })}
                size="sm"
                onClick={() => onRemoveAttachment(file.id)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <label className="g-sr" htmlFor="chat-composer">
        {/* i18n: Screen reader label of the chat's text box, where people write a request to the assistant. */ intl.formatMessage({ id: "fi8jihu2", defaultMessage: "Ask for a change" })}
      </label>
      <textarea
        id="chat-composer"
        ref={textareaRef}
        rows={2}
        value={value}
        placeholder={placeholder}
        onChange={(event) => {
          setRecall(null);
          onChange(event.target.value);
        }}
        onPaste={(event) => {
          const files = [...event.clipboardData.files];
          if (files.length > 0) {
            event.preventDefault();
            onAttach(files);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (canSend) onSend();
            return;
          }
          if (event.key === "ArrowUp" && history.length > 0 && (value === "" || recall !== null) && event.currentTarget.selectionStart === 0) {
            event.preventDefault();
            const next = recall === null ? history.length - 1 : Math.max(0, recall - 1);
            setRecall(next);
            onChange(history[next] ?? "");
            return;
          }
          if (event.key === "ArrowDown" && recall !== null) {
            event.preventDefault();
            const next = recall + 1;
            if (next >= history.length) {
              setRecall(null);
              onChange("");
            } else {
              setRecall(next);
              onChange(history[next] ?? "");
            }
          }
        }}
      />
      {busy ? (
        <button className="g-btn g-btn--secondary g-btn--sm chat-stop" type="button" onClick={onStop}>
          <span className="chat-stop__square" aria-hidden="true" />
          {/* i18n: Button in chat that stops the assistant while it works. Keep it short. */ intl.formatMessage({ id: "t5zqii1v", defaultMessage: "Stop" })}
        </button>
      ) : (
        <button className="g-btn g-btn--secondary g-btn--icon g-btn--sm" type="button" aria-label={/* i18n: Screen reader name of the chat's send button (an arrow). */ intl.formatMessage({ id: "y4qwqj2l", defaultMessage: "Send" })} disabled={!canSend} onClick={onSend}>
          <ProofMark kind="send" />
        </button>
      )}
      <div className="g-composer__foot chat-composer__foot">
        <IconButton
          icon="image"
          // i18n: Tooltip and screen reader name of the chat's attach button. {count} is how many images one message takes; {size} a size such as “10 MB”.
          label={intl.formatMessage({ id: "t4f32rux", defaultMessage: "Attach images (images only — up to {count} at a time, {size} each)" }, { count: MAX_ATTACHMENTS, size: bytes(MAX_ATTACHMENT_BYTES) })}
          onClick={() => fileInput.current?.click()}
        />
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          multiple
          hidden
          onChange={(event) => {
            onAttach([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
        {foot}
        <span className="chat-composer__keys">
          {intl.formatMessage(
            // i18n: Hint under the chat's text box. {send} and {newLine} show keys (Enter; Shift and Enter).
            { id: "udll9tvp", defaultMessage: "{send} to send · {newLine} new line" },
            { send: <Kbd keys={["enter"]} />, newLine: <Kbd keys={["shift", "enter"]} /> },
          )}
        </span>
      </div>
    </div>
  );
}
