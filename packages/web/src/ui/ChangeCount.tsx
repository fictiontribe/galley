import { useIntl } from "react-intl";
import { ProofMark } from "./ProofMark";

export interface ChangeCountProps {
  /** Lines added — caret. */
  additions?: number;
  /** Lines removed — dele. */
  deletions?: number;
  /** Lines changed or moved — transpose. */
  changes?: number;
  className?: string;
}

/**
 * The proof tally: "‸4 ꝺ2" — counts that carry their marks, as in the
 * specimen's file rows. Screen readers hear each count as a whole phrase
 * ("4 lines added") in place of the bare number.
 */
export function ChangeCount({ additions = 0, deletions = 0, changes = 0, className }: ChangeCountProps) {
  const intl = useIntl();
  return (
    <span className={className ? `g-tally ${className}` : "g-tally"}>
      {additions > 0 ? (
        <span className="g-tally__ins">
          <ProofMark kind="caret" />
          <span aria-hidden="true">{additions}</span>
          <span className="g-sr">
            {intl.formatMessage(
              // i18n: Screen reader text of the tally beside a changed file (in Proof and on Site home): lines added to its code.
              { id: "oa36rium", defaultMessage: "{count, plural, one {# line added} other {# lines added}}" },
              { count: additions },
            )}
          </span>
        </span>
      ) : null}
      {deletions > 0 ? (
        <span className="g-tally__del">
          <ProofMark kind="dele" />
          <span aria-hidden="true">{deletions}</span>
          <span className="g-sr">
            {intl.formatMessage(
              // i18n: Screen reader text of the tally beside a changed file (in Proof and on Site home): lines removed from its code.
              { id: "wehutrz9", defaultMessage: "{count, plural, one {# line removed} other {# lines removed}}" },
              { count: deletions },
            )}
          </span>
        </span>
      ) : null}
      {changes > 0 ? (
        <span className="g-tally__chg">
          <ProofMark kind="transpose" />
          <span aria-hidden="true">{changes}</span>
          <span className="g-sr">
            {intl.formatMessage(
              // i18n: Screen reader text of the tally beside a changed file: lines changed or moved in its code.
              { id: "uybvbdpo", defaultMessage: "{count, plural, one {# line changed} other {# lines changed}}" },
              { count: changes },
            )}
          </span>
        </span>
      ) : null}
    </span>
  );
}
