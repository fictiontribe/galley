import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { count } from "@/lib/format";
import { ProofMark, cx } from "@/ui";
import { FieldList } from "./fields/FieldList";
import { useEditCountIn, useFormState, useFormValue } from "./form/context";
import type { SharingSplit } from "./form/sharing";

const NO_TITLE = ["\u0000none"];

/**
 * Search and sharing on a page built from sections: the fields that only reach
 * search results and shared links, folded after the sections and named by the
 * page's title. Opens when the issue summary points inside it.
 */
export function SharingCard({ split, panel }: { split: SharingSplit; panel: ReactNode }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const title = useFormValue(split.titleKey ? [split.titleKey] : NO_TITLE);
  const paths = useMemo(() => split.keys.map((key) => [key]), [split.keys]);
  const edits = useEditCountIn(paths);
  const reveal = useFormState((state) => state.reveal);
  useEffect(() => {
    if (reveal && split.keys.includes(String(reveal.path[0]))) setOpen(true);
  }, [reveal, split.keys]);
  const summary = typeof title === "string" ? title.trim() : "";

  return (
    <section className={cx("g-block app-card app-sharing", open && "app-card--open")} aria-label="Search and sharing">
      <div className="g-block__head app-card__head">
        <button type="button" className="app-card__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          <ProofMark kind="chevron" className={cx("app-card__chevron", !open && "app-card__chevron--closed")} />
          <span className="app-card__titles">
            <span className="app-card__label">Search and sharing</span>
            <span className={cx("app-card__summary", !summary && "app-card__summary--empty")}>{summary || "No title yet"}</span>
          </span>
        </button>
        {edits > 0 ? (
          <span className="g-field__state app-card-mark">
            <ProofMark kind="caret" />
            {edits === 1 ? "Edited" : count(edits, "edit")}
          </span>
        ) : null}
      </div>
      {open ? (
        <div className="g-block__body app-card__body" id={bodyId}>
          {panel}
          <FieldList fields={split.fields} basePath={[]} showKeys others={false} />
        </div>
      ) : null}
    </section>
  );
}
