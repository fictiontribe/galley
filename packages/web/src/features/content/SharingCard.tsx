import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { EditMark, ProofMark, cx } from "@/ui";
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
  const intl = useIntl();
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
    <section className={cx("g-block app-card app-sharing", open && "app-card--open")} aria-label={/* i18n: Screen reader name of the folding card, on a page built from sections, with the fields for search results and shared links. */ intl.formatMessage({ id: "yp880kx6", defaultMessage: "Search and sharing" })}>
      <div className="g-block__head app-card__head">
        <button type="button" className="app-card__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          <ProofMark kind="chevron" className={cx("app-card__chevron", !open && "app-card__chevron--closed")} />
          <span className="app-card__titles">
            <span className="app-card__label">{/* i18n: Heading of the folding card, on a page built from sections, with the fields for search results and shared links. */ intl.formatMessage({ id: "xj7yri8g", defaultMessage: "Search and sharing" })}</span>
            {split.titleKey ? (
              <span className={cx("app-card__summary", !summary && "app-card__summary--empty")}>
                {summary || /* i18n: Beside “Search and sharing” in place of the page's title while it has none. */ intl.formatMessage({ id: "jbzkgk86", defaultMessage: "No title yet" })}
              </span>
            ) : null}
          </span>
        </button>
        {edits > 0 ? (
          <EditMark className="app-card-mark">
            {/* i18n: Badge on the Search and sharing card: how many of its fields were edited since the last publish. Short. */ intl.formatMessage({ id: "b61easjz", defaultMessage: "{count, plural, one {Edited} other {# edits}}" }, { count: edits })}
          </EditMark>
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
