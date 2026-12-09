import { useEffect, useRef, useState, type DragEvent } from "react";
import { useIntl } from "react-intl";
import { bytes } from "@/lib/format";
import { IconButton, ProofMark, Spinner } from "@/ui";
import { mediaFiles, type UploadTask } from "./useUploads";

/** One line per file being added: what's happening, or the engine's reason it wasn't. */
export function UploadList({ tasks, onDismiss }: { tasks: UploadTask[]; onDismiss: (id: number) => void }) {
  const intl = useIntl();
  if (tasks.length === 0) return null;
  return (
    <ul className="app-uploads" aria-label={/* i18n: Screen reader name of the list of files being uploaded to media. */ intl.formatMessage({ id: "wuxnx24v", defaultMessage: "Uploads" })}>
      {tasks.map((task) => (
        <li key={task.id} className={`app-upload app-upload--${task.state}`}>
          {task.state === "done" ? <ProofMark kind="reg" className="app-upload__mark" /> : task.state === "error" ? <ProofMark kind="bang" className="app-upload__mark" /> : <Spinner label={/* i18n: Screen reader label of the spinner beside a file being uploaded to media. */ intl.formatMessage({ id: "lnpmy1q4", defaultMessage: "Uploading" })} />}
          <span className="app-upload__name">{task.name}</span>
          <span className="app-upload__state" role={task.state === "error" ? "alert" : "status"}>
            {task.state === "reading"
              ? /* i18n: Beside a file being uploaded to media, while the browser reads it. */ intl.formatMessage({ id: "k8ita9u9", defaultMessage: "Reading…" })
              : task.state === "uploading"
                ? task.progress !== undefined
                  ? /* i18n: Beside a file being uploaded to media. {size} is its size, such as “2.4 MB”; {percent} is how much has been sent, with its % sign (“42%”). */ intl.formatMessage({ id: "qick2mcx", defaultMessage: "Adding {size}… {percent}" }, { size: bytes(task.size), percent: intl.formatNumber(task.progress, { style: "percent" }) })
                  : /* i18n: Beside a file being uploaded to media. {size} is its size, such as “2.4 MB”. */ intl.formatMessage({ id: "unw8fdec", defaultMessage: "Adding {size}…" }, { size: bytes(task.size) })
                : task.state === "done"
                  ? /* i18n: Beside a file once it is uploaded to media. Short. */ intl.formatMessage({ id: "slumwnw2", defaultMessage: "Added" })
                  : task.error}
          </span>
          {task.state === "done" || task.state === "error" ? <IconButton icon="close" label={/* i18n: Screen reader name of the × beside an uploaded file. {name} is the file's name. */ intl.formatMessage({ id: "a3bys4mo", defaultMessage: "Dismiss {name}" }, { name: task.name })} onClick={() => onDismiss(task.id)} tooltip={false} /> : null}
          {task.state === "reading" || task.state === "uploading" ? (
            <span className="app-progress app-upload__bar" role="progressbar" aria-label={/* i18n: Screen reader name of the progress bar of a file being uploaded to media. {name} is the file's name. */ intl.formatMessage({ id: "mlkd8pol", defaultMessage: "Adding {name}" }, { name: task.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.progress !== undefined ? Math.round(task.progress * 100) : undefined}>
              {task.state === "uploading" && task.progress !== undefined ? (
                <span className="app-progress__bar" style={{ inlineSize: `${Math.max(2, Math.round(task.progress * 100))}%` }} />
              ) : (
                <span className="app-progress__bar app-progress__bar--indeterminate" />
              )}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Drop handlers for a region that accepts media files (plus paste anywhere), and whether a drag is over it. */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const latest = useRef(onFiles);
  latest.current = onFiles;
  // A drag that leaves the window never fires drop; reset when it ends anywhere.
  // Pasting an image anywhere on the screen adds it (text pastes are left alone).
  useEffect(() => {
    const reset = () => setOver(false);
    const paste = (event: globalThis.ClipboardEvent) => {
      const files = mediaFiles(event.clipboardData?.items);
      if (files.length === 0) return;
      event.preventDefault();
      latest.current(files);
    };
    window.addEventListener("dragend", reset);
    window.addEventListener("drop", reset);
    document.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("dragend", reset);
      window.removeEventListener("drop", reset);
      document.removeEventListener("paste", paste);
    };
  }, []);
  return {
    over,
    handlers: {
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        const files = mediaFiles(event.dataTransfer.files);
        if (files.length === 0) return;
        event.preventDefault();
        setOver(false);
        onFiles(files);
      },
    },
  };
}
