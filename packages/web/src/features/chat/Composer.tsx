import { useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { useIntl } from "react-intl";
import { Kbd, ProofMark } from "@/ui";
import { AttachButton, FileList, type FileState } from "./Files";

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
  files: FileState;
  /** Context chips, the mode switch: shown above the text. */
  top?: ReactNode;
  foot?: ReactNode;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}

const MAX_HEIGHT = 220;

/** Enter sends, Shift-Enter makes a new line, ↑ on an empty box brings back the last request. */
export function Composer({ value, onChange, onSend, onStop, busy, disabled, placeholder, history, files, top, foot, textareaRef }: ComposerProps) {
  const intl = useIntl();
  const [recall, setRecall] = useState<number | null>(null);

  // Grow with the text, up to a limit, then scroll.
  useLayoutEffect(() => {
    const area = textareaRef.current;
    if (!area) return;
    area.style.blockSize = "auto";
    area.style.blockSize = `${Math.min(MAX_HEIGHT, area.scrollHeight)}px`;
    area.style.overflowY = area.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [value, textareaRef]);

  const canSend = !disabled && !busy && (value.trim().length > 0 || files.files.length > 0);

  return (
    <div className="g-composer chat-composer">
      {top ? <div className="chat-composer__top">{top}</div> : null}
      <FileList state={files} disabled={disabled} />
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
          const pasted = [...event.clipboardData.files];
          if (pasted.length > 0) {
            event.preventDefault();
            if (!disabled) void files.add(pasted);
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
        <AttachButton state={files} disabled={disabled} />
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
