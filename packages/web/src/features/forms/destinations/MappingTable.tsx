import { useId } from "react";
import { useIntl } from "react-intl";
import type { FormDestination, FormField } from "@galley/core/kit";
import { Button, ProofMark } from "@/ui";
import { joinWords } from "@/lib/format";
import { hasUsualNames, mappedName, requiredNames, sendableFields, unmappedRequired, usualMappingChanges, usualName, usualNames } from "../logic/mapping";
import { sentName } from "../logic/names";
import { useEdits } from "../file/hooks";

export interface MappingTableProps {
  index: number;
  destination: FormDestination;
  fields: readonly FormField[];
  providerName: string;
}

/** Your fields on the left, the name each is sent under on the right — pre-filled, with the provider's usual names offered. */
export function MappingTable({ index, destination, fields, providerName }: MappingTableProps) {
  const intl = useIntl();
  const edits = useEdits();
  const listId = useId();
  const sendable = sendableFields(fields);
  const missing = unmappedRequired(destination, fields);
  const changes = usualMappingChanges(destination, fields);
  const required = new Set(requiredNames(destination.provider));
  const path = (fieldId: string) => ["destinations", index, "mapping", fieldId];

  const setName = (field: FormField, typed: string) => {
    const name = typed.trim();
    edits.type(path(field.id), name && name !== sentName(field) ? name : undefined);
  };

  if (sendable.length === 0) {
    return <p className="g-hint">{/* i18n: Forms, a destination's Field names: in place of the table while the form has no fields. */ intl.formatMessage({ id: "fn9f8pbi", defaultMessage: "Add fields to the form to choose what they’re sent as." })}</p>;
  }
  return (
    <div className="kit-mapping">
      <table className="app-table kit-mapping__table">
        <colgroup>
          <col className="kit-mapping__col" />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{/* i18n: Forms, a destination's Field names: column heading over the form's fields. */ intl.formatMessage({ id: "yvd1x7fd", defaultMessage: "Your field" })}</th>
            <th scope="col">{/* i18n: Forms, a destination's Field names: column heading over the name each field is sent under. {provider} is the destination, such as HubSpot or Inbox. */ intl.formatMessage({ id: "a8gw6ylb", defaultMessage: "Name in {provider}" }, { provider: providerName })}</th>
          </tr>
        </thead>
        <tbody>
          {sendable.map((field) => {
            const name = mappedName(destination, field);
            const usual = usualName(destination.provider, field);
            return (
              <tr key={field.id}>
                <th scope="row">
                  <span className="kit-mapping__label">{field.label?.trim() || field.id}</span>
                  {field.type === "hidden" ? <span className="g-faint"> · {/* i18n: Forms, a destination's Field names: after a hidden field's label (one visitors don't see, filled in by the page). Short. */ intl.formatMessage({ id: "uyzrwbed", defaultMessage: "hidden" })}</span> : null}
                </th>
                <td>
                  <input
                    className="g-input g-input--sm g-input--mono"
                    // i18n: Forms, a destination's Field names: screen reader label of the box for the name a field is sent under. {provider} is the destination, such as HubSpot; {field} is the field's label.
                    aria-label={intl.formatMessage({ id: "oqhlhfyo", defaultMessage: "Name in {provider} for {field}" }, { provider: providerName, field: field.label?.trim() || field.id })}
                    list={hasUsualNames(destination.provider) ? listId : undefined}
                    value={name}
                    spellCheck={false}
                    onChange={(event) => setName(field, event.target.value)}
                    onBlur={() => edits.commit(path(field.id))}
                  />
                  {usual && usual !== name ? (
                    <button type="button" className="app-link-button kit-mapping__usual" onClick={() => edits.choose(path(field.id), usual === sentName(field) ? undefined : usual)}>
                      {/* i18n: Forms, a destination's Field names: button that sends the field under the destination's usual name for it. {name} is that name, such as firstname. */ intl.formatMessage({ id: "q1twy0kr", defaultMessage: "Use {name}" }, { name: usual })}
                    </button>
                  ) : required.has(name) ? (
                    <span className="kit-required">{/* i18n: Forms, a destination's Field names: beside a name the destination requires. {provider} is the destination, such as HubSpot. */ intl.formatMessage({ id: "r75vcpvn", defaultMessage: "Needed by {provider}" }, { provider: providerName })}</span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {hasUsualNames(destination.provider) ? (
        <datalist id={listId}>
          {usualNames(destination.provider).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      ) : null}
      {changes.length > 1 ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => edits.apply(...changes.map((change) => {
            const field = sendable.find((candidate) => candidate.id === change.fieldId);
            return change.name === (field ? sentName(field) : "") ? { op: "unset" as const, path: path(change.fieldId) } : { op: "set" as const, path: path(change.fieldId), value: change.name };
          }))}
        >
          {/* i18n: Forms, a destination's Field names: button that sends every field it can under the destination's usual names. {provider} is the destination, such as HubSpot; {count} is always more than 1. */ intl.formatMessage(
            { id: "q3bjepxv", defaultMessage: "{count, plural, one {Use {provider}’s usual names for # field} other {Use {provider}’s usual names for # fields}}" },
            { count: changes.length, provider: providerName },
          )}
        </Button>
      ) : null}
      {missing.length > 0 ? (
        <p className="g-error-text kit-mapping__missing" role="status">
          <ProofMark kind="bang" />
          <span>
            {/* i18n: Forms, a destination's Field names: an error when the destination requires names no field is sent under. {provider} is the destination, such as HubSpot; {names} lists those names, each in quotes (“email” and “lastname”); {count} is how many (=1 is exactly one). A fixed value is one of the destination's Fixed values, further down. */ intl.formatMessage(
              {
                id: "uymf2tn2",
                defaultMessage:
                  "{count, plural, =1 {{provider} needs a field sent as {names}, and none is. Rename one above, or add it as a fixed value below — otherwise {provider} turns the submission away.} other {{provider} needs fields sent as {names}, and none is. Rename one above, or add it as a fixed value below — otherwise {provider} turns the submission away.}}",
              },
              { count: missing.length, provider: providerName, names: joinWords(missing.map((name) => `“${name}”`)) },
            )}
          </span>
        </p>
      ) : null}
    </div>
  );
}
