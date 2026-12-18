import { useEffect, useRef, useState, type RefObject } from "react";
import type { EntryFormat } from "@galley/core/types";
import { useIntl } from "react-intl";
import { errorShape } from "@/lib/api";
import { ErrorState, ProofMark } from "@/ui";
import { CodeEditor } from "@/ui/form/CodeEditor";
import type { CodeLanguage } from "@/ui/form/codemirror";
import { useForm } from "../form/context";

const IDLE_MS = 800;

function languageFor(format: EntryFormat): CodeLanguage {
  if (format === "json") return "json";
  if (format === "yaml" || format === "toml") return "yaml";
  return "frontmatter";
}

export interface SourceViewProps {
  raw: string;
  format: EntryFormat;
  /**
   * Set while the view is open, for going back to the form: it saves what's
   * typed and not yet saved at once, and resolves when the last save is done,
   * so the form never shows the old copy while the new file is on its way.
   */
  leave?: RefObject<(() => Promise<void>) | null>;
}

type Status = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "unreadable"; detail: string } | { kind: "failed"; error: unknown };

/**
 * The whole file as text, for people who want it. Saved 0.8 s after typing
 * stops, as one replacement of the file; text the engine can't read is not
 * saved and the reason is shown.
 */
export function SourceView({ raw, format, leave }: SourceViewProps) {
  const intl = useIntl();
  const { store, entryPath } = useForm();
  const [text, setText] = useState(raw);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(text);
  latest.current = text;
  /** The last save started, done or not. */
  const saving = useRef<Promise<void> | null>(null);

  const send = async (value: string) => {
    setStatus({ kind: "saving" });
    try {
      const result = await store.actions.saveRaw(value);
      const refused = result.refused[0];
      if (refused) setStatus({ kind: "unreadable", detail: refused.reason });
      else setStatus({ kind: "saved" });
    } catch (error) {
      setStatus({ kind: "failed", error });
    }
  };
  const save = (value: string) => (saving.current = send(value));

  useEffect(() => {
    if (!leave) return;
    leave.current = async () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        void save(latest.current);
      }
      await saving.current;
    };
    return () => {
      leave.current = null;
    };
  });

  // Leaving source view sends what's typed, so nothing is lost on the way back to the form.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void store.actions.saveRaw(latest.current);
      }
    },
    [store],
  );

  return (
    <div className="app-source">
      <p className="g-margin-note app-source__note">
        <ProofMark kind="stet" />
        <span>
          {intl.formatMessage(
            /* i18n: Note above the Source view, where an entry's file is edited as raw text. {path} is the file's path in the site, such as
               src/content/posts/hello.md. Source is the view; the form is the Form view. */
            { id: "x4dxguc9", defaultMessage: "The whole file, {path}, as text. Changes save as you type; the form picks them up when you go back." },
            { path: <span className="g-mono">{entryPath}</span> },
          )}
        </span>
      </p>
      {status.kind === "unreadable" ? (
        <ErrorState
          compact
          // i18n: Error title in the Source view when the typed file can't be read (a syntax error); the reason follows.
          title={intl.formatMessage({ id: "erobc77m", defaultMessage: "This can’t be read yet, so the last change isn’t saved" })}
          // i18n: Under “This can’t be read yet…” in the Source view. The line it points to is the line named in the reason below.
          message={intl.formatMessage({ id: "ztyvraf4", defaultMessage: "Check the line it points to — often a missing quote, colon or indent. The form keeps the last version that could be read." })}
          detail={status.detail}
        />
      ) : null}
      {status.kind === "failed" ? (
        <ErrorState
          compact
          // i18n: Error title in the Source view when the file couldn't be saved.
          title={intl.formatMessage({ id: "engvl1sf", defaultMessage: "Couldn’t save the file" })}
          error={status.error}
          // i18n: Error text in the Source view when the file couldn't be saved. {reason} is why, a sentence of its own from the server.
          message={intl.formatMessage({ id: "re8381u6", defaultMessage: "{reason} What you typed is still here." }, { reason: errorShape(status.error).message })}
          onRetry={() => void save(latest.current)}
        />
      ) : null}
      <CodeEditor
        value={text}
        language={languageFor(format)}
        // i18n: Screen reader name of the Source view's text editor, which holds an entry's whole file.
        label={intl.formatMessage({ id: "paf76pce", defaultMessage: "File source" })}
        className="app-source__editor"
        onChange={(next) => {
          setText(next);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            timer.current = null;
            void save(next);
          }, IDLE_MS);
        }}
      />
      <p className="app-source__status g-hint" role="status">
        {status.kind === "saving"
          ? /* i18n: Under the Source view's editor while the file is being saved. Short. */ intl.formatMessage({ id: "gu2p378v", defaultMessage: "Saving…" })
          : status.kind === "saved"
            ? /* i18n: Under the Source view's editor once the file is saved. Short. */ intl.formatMessage({ id: "i3ca8epx", defaultMessage: "Saved" })
            : ""}
      </p>
    </div>
  );
}
