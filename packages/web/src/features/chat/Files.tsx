import { useRef, useState } from "react";
import { useIntl } from "react-intl";
import type { ChatAttachment } from "@galley/core/types";
import { DEFAULT_FILE_MB, MAX_BYTES_WITH_VIEWS, MAX_TEXT_CHARS, MAX_VIEWS } from "@galley/core/ai/attachment-limits";
import { IconButton } from "@/ui";
import { ACCEPTED_TYPES, checkAttachments, mimeFor } from "./attachments";
import { AttachmentLimitError, renderAttachment } from "./renderAttachment";
import "./chat.css";

export type PendingAttachment = ChatAttachment & { id: string; chars: number; size: number; dataUrl: string };

// Hand off once in memory. Neither the file data nor the accompanying text belongs in browser history.
let pending: { siteId: string; token: string; text: string; files: PendingAttachment[] } | undefined;
export function offerFiles(siteId: string, text: string, files: PendingAttachment[]) {
  const token = crypto.randomUUID();
  pending = { siteId, token, text, files };
  return token;
}
export function offeredFiles(siteId: string, token: unknown) {
  return pending?.siteId === siteId && pending.token === token ? pending : undefined;
}
export function clearOffer(token: unknown) {
  if (pending?.token === token) pending = undefined;
}

export function useFiles(limit = DEFAULT_FILE_MB, initial: PendingAttachment[] = []) {
  const intl = useIntl();
  const [files, setFiles] = useState(initial);
  const [problems, setProblems] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const lock = useRef(false);

  async function add(input: File[]) {
    if (lock.current) return;
    lock.current = true;
    setReading(true);
    const { accepted, problems } = checkAttachments(input, files.length, limit, files.reduce((sum, f) => sum + f.size, 0));
    setProblems(problems);
    const batch = [...files];
    try {
      for (const file of accepted) {
        const mime = mimeFor(file);
        try {
          const preview = await renderAttachment(file, mime);
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file.slice(0, file.size, mime));
          });
          const next = { ...preview, id: crypto.randomUUID(), size: file.size, name: file.name, mime, dataUrl, referenceOnly: !mime.startsWith("image/") };
          const all = [...batch, next];
          const views = all.flatMap((f) => f.views ?? []);
          const total = all.reduce((sum, f) => sum + f.size, 0) + views.reduce((sum, url) => sum + url.length * 0.75, 0);
          if (total > MAX_BYTES_WITH_VIEWS || views.length + all.filter((f) => f.mime.startsWith("image/") && !f.views?.length).length > MAX_VIEWS ||
              all.reduce((sum, f) => sum + f.chars, 0) > MAX_TEXT_CHARS) {
            // i18n: File previews exceed the per-message limit.
            throw new AttachmentLimitError(intl.formatMessage({ id: "odr8s1k9", defaultMessage: "Try fewer files or shorter documents." }));
          }
          batch.push(next);
        } catch (error) {
          // i18n: File preparation failed in the chat composer.
          const problem = intl.formatMessage({ id: "c9ooeul2", defaultMessage: "Couldn’t read “{name}”. Check that it opens without a password or try a smaller file." }, { name: file.name });
          setProblems((prev) => [...prev, error instanceof AttachmentLimitError ? problem + " " + error.message : problem]);
        }
      }
      setFiles(batch);
    } finally {
      lock.current = false;
      setReading(false);
    }
  }
  return { files, setFiles, problems, setProblems, reading, add, limit };
}

export type FileState = ReturnType<typeof useFiles>;

export function FileList({ state, disabled }: { state: FileState; disabled?: boolean }) {
  const intl = useIntl();
  const { files, setFiles, reading } = state;
  return <>
    {state.problems.map((problem, i) => <p className="chat-composer__files g-error-text" role="alert" key={i}>{problem}</p>)}
    {reading && <span role="status" className="chat-composer__files">{/* i18n: Processing chat attachments. */ intl.formatMessage({ id: "gkpmx9y2", defaultMessage: "Preparing files…" })}</span>}
    {files.length > 0 && <ul className="chat-composer__files">
      {files.map((file) => (
        <li key={file.id} className="chat-file">
          {file.mime.startsWith("image/") && <img src={file.dataUrl} alt="" className="chat-file__thumb" />}
          <span className="chat-file__name" title={file.name}>{file.name}</span>
          {file.mime.startsWith("image/") && <label className="chat-file__save">
            <input type="checkbox" disabled={reading || disabled} checked={!file.referenceOnly}
              onChange={() => setFiles(files.map((f) => f === file ? { ...f, referenceOnly: !f.referenceOnly } : f))} />
            {/* i18n: Save this attached image to the site's Media library when sending. */ intl.formatMessage({ id: "eeve7og0", defaultMessage: "Save to Media" })}
          </label>}
          <IconButton icon="close" disabled={reading || disabled}
            // i18n: Remove a chat attachment.
            label={intl.formatMessage({ id: "y5d5u3ks", defaultMessage: "Remove {name}" }, { name: file.name })}
            onClick={() => setFiles(files.filter((f) => f !== file))} />
        </li>
      ))}
    </ul>}
  </>;
}

export function AttachButton({ state, disabled }: { state: FileState; disabled?: boolean }) {
  const intl = useIntl();
  const input = useRef<HTMLInputElement>(null);
  return <>
    <IconButton icon="paperclip" disabled={disabled || state.reading}
      // i18n: Chat attachment picker tooltip. {limit} is a size in megabytes.
      label={intl.formatMessage({ id: "o07wkukl", defaultMessage: "Attach files (up to {limit} MB each, 25 MB total)" }, { limit: state.limit })}
      onClick={() => input.current?.click()} />
    <input ref={input} type="file" accept={ACCEPTED_TYPES.join(",")} multiple hidden onChange={(event) => {
      void state.add(Array.from(event.target.files ?? []));
      event.target.value = "";
    }} />
  </>;
}
