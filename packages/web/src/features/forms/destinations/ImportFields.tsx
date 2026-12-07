import { useState } from "react";
import { useIntl } from "react-intl";
import type { FormIntrospectField } from "@galley/core/api";
import type { FormDestination, FormField } from "@galley/core/kit";
import { api, errorShape, isApiFailure } from "@/lib/api";
import { notify } from "@/lib/stores/toasts";
import { Button, Checkbox, Dialog, ProofMark } from "@/ui";
import { insertFieldsOps, removeInsertedOps } from "../logic/fieldOps";
import { planImport } from "../logic/introspect";
import { mappedName, sendableFields } from "../logic/mapping";
import { useEdits } from "../file/hooks";

export interface ImportFieldsProps {
  siteId: string;
  index: number;
  destination: FormDestination;
  fields: readonly FormField[];
  providerName: string;
  ready: boolean;
}

type State = { kind: "idle" } | { kind: "busy" } | { kind: "unavailable" } | { kind: "error"; message: string } | { kind: "chosen"; remote: FormIntrospectField[]; picked: ReadonlySet<string> };

/** "Import fields from the {Provider} form": reads its fields and adds the ones this form doesn't send yet, mapped to the provider's names. */
export function ImportFields({ siteId, index, destination, fields, providerName, ready }: ImportFieldsProps) {
  const intl = useIntl();
  const edits = useEdits();
  const [state, setState] = useState<State>({ kind: "idle" });
  const sent = new Set(sendableFields(fields).map((field) => mappedName(destination, field)));

  const read = async () => {
    setState({ kind: "busy" });
    try {
      const result = await api("POST /api/sites/:siteId/forms/introspect", { params: { siteId }, body: { provider: destination.provider, settings: destination.settings } });
      setState({ kind: "chosen", remote: result.fields, picked: new Set(result.fields.filter((field) => !sent.has(field.name)).map((field) => field.name)) });
    } catch (error) {
      if (isApiFailure(error) && error.status === 404) setState({ kind: "unavailable" });
      else setState({ kind: "error", message: errorShape(error).message });
    }
  };

  const add = () => {
    if (state.kind !== "chosen") return;
    const plan = planImport(state.remote.filter((field) => state.picked.has(field.name)), fields, sent);
    const at = fields.length;
    edits.apply(...insertFieldsOps(at, plan.fields), ...plan.mapping.map(({ fieldId, name }) => ({ op: "set" as const, path: ["destinations", index, "mapping", fieldId], value: name })));
    setState({ kind: "idle" });
    notify({
      tone: "neutral",
      // i18n: Forms: toast title after fields were imported from a destination's form. {provider} is the destination, such as HubSpot.
      title: intl.formatMessage({ id: "qev51xn1", defaultMessage: "{count, plural, one {# field added from {provider}} other {# fields added from {provider}}}" }, { count: plan.fields.length, provider: providerName }),
      // i18n: Forms: under the toast title after fields were imported: they were added at the end, each mapped to the name it has in the destination's form.
      body: intl.formatMessage({ id: "fkb55no4", defaultMessage: "They’re at the end of the form, already sent under their names there." }),
      action: {
        label: /* i18n: Forms: the toast's button that takes the imported fields out again. Short. */ intl.formatMessage({ id: "hma97vxw", defaultMessage: "Undo" }),
        onClick: () => edits.apply(...plan.mapping.map(({ fieldId }) => ({ op: "unset" as const, path: ["destinations", index, "mapping", fieldId] })), ...removeInsertedOps(at, plan.fields.length)),
      },
      duration: 10000,
    });
  };

  return (
    <div className="kit-import">
      <Button
        size="sm"
        variant="secondary"
        busy={state.kind === "busy"}
        // i18n: Forms: the Import fields button while it reads the destination's form.
        busyLabel={intl.formatMessage({ id: "b8wyxzv9", defaultMessage: "Reading…" })}
        disabled={!ready}
        onClick={() => void read()}
        title={ready ? undefined : /* i18n: Forms: tooltip on the Import fields button while the destination's settings are incomplete. {provider} is the destination, such as HubSpot. */ intl.formatMessage({ id: "qlu8aaro", defaultMessage: "Fill in the {provider} settings first" }, { provider: providerName })}
      >
        {/* i18n: Forms: button that reads the fields of the form kept at a destination, to add them here. {provider} is the destination, such as HubSpot. */ intl.formatMessage({ id: "k77hwnvm", defaultMessage: "Import fields from the {provider} form" }, { provider: providerName })}
      </Button>
      {state.kind === "unavailable" ? (
        <p className="g-hint kit-import__note">
          {/* i18n: Forms: when the server can't import fields from this destination. Mapping them is choosing their names in the Field names table below. */ intl.formatMessage({ id: "ptgd4j07", defaultMessage: "Importing fields isn’t available yet. Add the fields by hand and map them below." })}
        </p>
      ) : null}
      {state.kind === "error" ? (
        <p className="g-error-text kit-import__note" role="alert">
          <ProofMark kind="bang" />
          <span>
            {/* i18n: Forms: when importing fields failed. {provider} is the destination, such as HubSpot; {error} is the server's explanation, one or more sentences. */ intl.formatMessage(
              { id: "ya8mclhk", defaultMessage: "Couldn’t read the {provider} form. {error}" },
              { provider: providerName, error: state.message },
            )}
          </span>
        </p>
      ) : null}
      <Dialog
        open={state.kind === "chosen"}
        onClose={() => setState({ kind: "idle" })}
        // i18n: Forms: title of the dialog listing the fields of the form kept at a destination. {provider} is the destination, such as HubSpot.
        title={intl.formatMessage({ id: "r1xf08x5", defaultMessage: "Fields on the {provider} form" }, { provider: providerName })}
        // i18n: Forms: under the title of the dialog listing a destination's fields.
        description={intl.formatMessage({ id: "b2agihmd", defaultMessage: "Pick the ones to add. Fields this form already sends are left out." })}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setState({ kind: "idle" })}>
              {/* i18n: Forms: closes the dialog listing a destination's fields without adding any. */ intl.formatMessage({ id: "mp21nnxs", defaultMessage: "Not now" })}
            </Button>
            <Button variant="primary" disabled={state.kind !== "chosen" || state.picked.size === 0} onClick={add}>
              {state.kind === "chosen"
                ? /* i18n: Forms: button that adds the fields picked in the dialog listing a destination's fields. */ intl.formatMessage({ id: "q91kpzc6", defaultMessage: "{count, plural, one {Add # field} other {Add # fields}}" }, { count: state.picked.size })
                : /* i18n: Forms: the same button before the fields are read. Short. */ intl.formatMessage({ id: "kpwz1tsf", defaultMessage: "Add" })}
            </Button>
          </>
        }
      >
        {state.kind === "chosen" ? (
          state.remote.length === 0 ? (
            <p>{/* i18n: Forms: in the dialog listing a destination's fields, when its form has none. {provider} is the destination, such as HubSpot. */ intl.formatMessage({ id: "gw6qrzdj", defaultMessage: "The {provider} form has no fields." }, { provider: providerName })}</p>
          ) : (
            <ul className="kit-import__list">
              {state.remote.map((field) => {
                const already = sent.has(field.name);
                return (
                  <li key={field.name}>
                    <Checkbox
                      checked={state.picked.has(field.name)}
                      disabled={already}
                      label={
                        field.required
                          ? /* i18n: Forms, dialog listing a destination's fields: a field that must be filled in on the destination's form. {label} is its label there. */ intl.formatMessage({ id: "ym5zdd2f", defaultMessage: "{label} (required there)" }, { label: field.label || field.name })
                          : field.label || field.name
                      }
                      description={
                        already
                          ? /* i18n: Forms, dialog listing a destination's fields: under one this form already sends. {name} is the name it is sent under, such as email. */ intl.formatMessage({ id: "ergydwog", defaultMessage: "Already sent as {name}" }, { name: field.name })
                          : field.type
                            ? /* i18n: Forms, dialog listing a destination's fields: under one to add. {name} is the name it will be sent under, such as email; {type} is its type on the destination, such as string. */ intl.formatMessage({ id: "xfxomrk1", defaultMessage: "Sent as {name} · {type}" }, { name: field.name, type: field.type })
                            : /* i18n: Forms, dialog listing a destination's fields: under one to add. {name} is the name it will be sent under, such as email. */ intl.formatMessage({ id: "oy6avynv", defaultMessage: "Sent as {name}" }, { name: field.name })
                      }
                      onChange={(checked) => {
                        const picked = new Set(state.picked);
                        if (checked) picked.add(field.name);
                        else picked.delete(field.name);
                        setState({ ...state, picked });
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          )
        ) : null}
      </Dialog>
    </div>
  );
}
