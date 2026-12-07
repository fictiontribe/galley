import { useIntl, type IntlShape } from "react-intl";
import type { DiffHunk } from "@galley/core/types";
import { ProofMark } from "../ProofMark";
import { cx } from "../cx";
import { ProofText } from "./ProofText";
import { proofHunk } from "./wordDiff";
import "./diff.css";

export interface SourceDiffProps {
  hunks: DiffHunk[];
  /** The file's name, e.g. "index.md": each hunk's caption says "Lines 4–9 of index.md" to screen readers. */
  label: string;
  className?: string;
}

function range(intl: IntlShape, start: number, lines: number): string {
  if (lines <= 1) {
    // i18n: Heading over one changed line of a file's code, with its line number.
    return intl.formatMessage({ id: "kqiadb5g", defaultMessage: "Line {line}" }, { line: start });
  }
  // i18n: Heading over a run of changed lines of a file's code: the first and last line numbers.
  return intl.formatMessage({ id: "m2k5lro5", defaultMessage: "Lines {first}–{last}" }, { first: start, last: start + lines - 1 });
}

/** A file's changed lines with numbers, proof-marked: carets on what was added, strikes on what was removed. */
export function SourceDiff({ hunks, label, className }: SourceDiffProps) {
  const intl = useIntl();
  return (
    <div className={cx("ui-source", className)}>
      {hunks.map((hunk, index) => (
        <table key={index} className="ui-source__hunk">
          <caption className="ui-source__head">
            <span className="g-eyebrow" aria-hidden="true">
              {range(intl, hunk.newStart || hunk.oldStart, Math.max(hunk.newLines, 1))}
            </span>
            <span className="g-sr">
              {intl.formatMessage(
                // i18n: What a screen reader hears for the heading over changed lines of a file's code. {lines} is that heading (“Line 4” or “Lines 4–9”); {file} is the file's name, such as index.md.
                { id: "tpsxz2xk", defaultMessage: "{lines} of {file}" },
                { lines: range(intl, hunk.newStart || hunk.oldStart, Math.max(hunk.newLines, 1)), file: label },
              )}
            </span>
          </caption>
          <colgroup>
            <col className="ui-source__col-num" />
            <col className="ui-source__col-num" />
            <col className="ui-source__col-mark" />
            <col />
          </colgroup>
          <thead className="g-sr">
            <tr>
              <th scope="col">{/* i18n: Screen reader column header in a table of a file's changed lines: the line's number before the change. */ intl.formatMessage({ id: "bsiuww38", defaultMessage: "Before" })}</th>
              <th scope="col">{/* i18n: Screen reader column header in a table of a file's changed lines: the line's number after the change. */ intl.formatMessage({ id: "wdr84m4f", defaultMessage: "After" })}</th>
              <th scope="col">{/* i18n: Screen reader column header in a table of a file's changed lines: whether the line was added or removed. */ intl.formatMessage({ id: "yejjbw8d", defaultMessage: "Change" })}</th>
              <th scope="col">{/* i18n: Screen reader column header in a table of a file's changed lines: the line's text. */ intl.formatMessage({ id: "bg5lmau3", defaultMessage: "Text" })}</th>
            </tr>
          </thead>
          <tbody>
            {proofHunk(hunk).map(({ line, parts }, row) => (
              <tr key={row} className={cx("ui-source__row", line.type !== "context" && `ui-source__row--${line.type}`)}>
                <td className="ui-source__num">{line.oldNumber ?? ""}</td>
                <td className="ui-source__num">{line.newNumber ?? ""}</td>
                <td className="ui-source__mark">
                  {line.type === "add" ? <ProofMark kind="caret" tone="insert" label={/* i18n: Screen reader label of the mark beside a line added to a file's code. */ intl.formatMessage({ id: "mi1cp8l9", defaultMessage: "Added line" })} /> : null}
                  {line.type === "del" ? <ProofMark kind="dele" tone="delete" label={/* i18n: Screen reader label of the mark beside a line removed from a file's code. */ intl.formatMessage({ id: "q4bq4o8q", defaultMessage: "Removed line" })} /> : null}
                </td>
                <td className="ui-source__text">
                  {parts ? (
                    <ProofText parts={parts} plain />
                  ) : line.type === "context" ? (
                    line.text || " "
                  ) : (
                    <ProofText parts={[{ kind: line.type === "add" ? "ins" : "del", text: line.text || " " }]} plain />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}
