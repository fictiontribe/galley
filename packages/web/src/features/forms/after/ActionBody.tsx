import { useState } from "react";
import { useIntl } from "react-intl";
import type { FormAction, FormField } from "@galley/core/kit";
import { Button, Checkbox, Field, IconButton, Input, ProofMark, Textarea } from "@/ui";
import { sendableFields } from "../logic/mapping";
import { BoundChoice, BoundNumber, BoundText, BoundToggle } from "../file/Bound";
import { useEdits } from "../file/hooks";
import { FilePicker } from "./FilePicker";
import { MessageEditor } from "./MessageEditor";
import { PageAddress } from "./PageAddress";
import { message } from "@/lib/intl";

/** Why custom code isn't offered to someone whose role doesn't include changing the site's code. */
// i18n: Forms, After sending: why Run custom code is off in the Add a step menu, for a Contributor (whose role doesn't include build mode). Editor and owner are roles.
export const CODE_BY_OTHERS = message({ id: "bfygh6lt", defaultMessage: "An editor or owner can add or change custom code." });

export interface ActionBodyProps {
  siteId: string;
  index: number;
  action: FormAction;
  fields: readonly FormField[];
  allowBuild: boolean;
  /** The site allows custom code, but this person's role doesn't include it. */
  buildByOthers?: boolean;
  hasMessage: boolean;
}

function Params({ index, params }: { index: number; params: { [key: string]: string } }) {
  const intl = useIntl();
  const edits = useEdits();
  const base = ["afterSubmit", index, "params"];
  const names = Object.keys(params);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const rename = (from: string) => {
    const next = (typed[from] ?? from).trim();
    setTyped(({ [from]: _, ...rest }) => rest);
    if (!next || next === from || names.includes(next)) return;
    edits.apply({ op: "unset", path: [...base, from] }, { op: "set", path: [...base, next], value: params[from] ?? "" });
  };
  return (
    <Field
      // i18n: Forms, After sending, Record a conversion: label over the extra details sent with the conversion, each a name and a value.
      label={intl.formatMessage({ id: "bhn5mu47", defaultMessage: "Details sent with it" })}
      group
      // i18n: Forms, After sending, Record a conversion: hint under “Details sent with it”. {sample} is a sample detail (form_name: demo) and {syntax} is how an answer is put in ({{field}}): keep both as they are.
      hint={intl.formatMessage({ id: "hlhqja9f", defaultMessage: "Optional, e.g. {sample}. Use {syntax} for an answer." }, { sample: "form_name: demo", syntax: "{{field}}" })}
    >
      {names.length ? (
        <ul className="kit-constants">
          {names.map((name) => (
            <li key={name} className="kit-constant">
              <input className="g-input g-input--sm g-input--mono" aria-label={/* i18n: Forms, After sending, Record a conversion: screen reader label of a detail's name box. */ intl.formatMessage({ id: "ct2hh44u", defaultMessage: "Name" })} value={typed[name] ?? name} onChange={(event) => setTyped({ ...typed, [name]: event.target.value })} onBlur={() => rename(name)} />
              <input className="g-input g-input--sm" aria-label={/* i18n: Forms, After sending, Record a conversion: screen reader label of a detail's value box. {name} is the detail's name, such as form_name. */ intl.formatMessage({ id: "bc066ppe", defaultMessage: "Value of {name}" }, { name })} value={params[name] ?? ""} onChange={(event) => edits.type([...base, name], event.target.value, true)} onBlur={() => edits.commit([...base, name])} />
              <IconButton icon="close" label={/* i18n: Forms, After sending, Record a conversion: button that removes a detail. {name} is the detail's name, such as form_name. */ intl.formatMessage({ id: "hw656hqx", defaultMessage: "Remove {name}" }, { name })} onClick={() => edits.apply({ op: "unset", path: [...base, name] })} />
            </li>
          ))}
        </ul>
      ) : null}
      <Button
        size="sm"
        variant="secondary"
        icon="plus"
        onClick={() => {
          let name = "form_name";
          for (let n = 2; names.includes(name); n++) name = `detail_${n}`;
          edits.apply({ op: "set", path: [...base, name], value: "" });
        }}
      >
        {/* i18n: Forms, After sending, Record a conversion: button that adds a detail (a name and a value) sent with the conversion. */ intl.formatMessage({ id: "ar550d6b", defaultMessage: "Add a detail" })}
      </Button>
    </Field>
  );
}

/** The settings of one after-sending step, by its type. */
export function ActionBody({ siteId, index, action, fields, allowBuild, buildByOthers = false, hasMessage }: ActionBodyProps) {
  const intl = useIntl();
  const edits = useEdits();
  const [picking, setPicking] = useState(false);
  const p = (...rest: Array<string | number>) => ["afterSubmit", index, ...rest];
  switch (action.type) {
    case "message":
      return (
        <>
          <BoundText
            path={p("title")}
            // i18n: Forms, After sending, Show a thank-you message: the field for the thank-you's title.
            label={intl.formatMessage({ id: "waai6y5o", defaultMessage: "Title" })}
            placeholder={/* i18n-ignore: the site runtime's English default title, shown as visitors will see it. */ "Thank you"}
          />
          <MessageEditor path={p("text")} label={/* i18n: Forms, After sending, Show a thank-you message: the field for the thank-you's text. */ intl.formatMessage({ id: "y7xqg22w", defaultMessage: "Message" })} fields={fields} />
        </>
      );
    case "redirect": {
      const carried = new Set(action.passFields ?? []);
      return (
        <>
          <PageAddress siteId={siteId} path={p("url")} label={/* i18n: Forms, After sending, Go to a page: the field for the page the visitor goes to. */ intl.formatMessage({ id: "yxxa6zaw", defaultMessage: "Page" })} />
          {hasMessage ? (
            <BoundNumber
              path={p("delaySeconds")}
              // i18n: Forms, After sending, Go to a page: the field for how long the thank-you shows before the page changes.
              label={intl.formatMessage({ id: "thsr7zx9", defaultMessage: "Wait before changing page (seconds)" })}
              placeholder="0"
              min={0}
              // i18n: Forms, After sending, Go to a page: hint under “Wait before changing page (seconds)”.
              hint={intl.formatMessage({ id: "r3p67nji", defaultMessage: "Gives visitors time to read the thank-you." })}
            />
          ) : null}
          <Field
            // i18n: Forms, After sending, Go to a page: label over the form's fields to tick, whose answers are added to the page's address.
            label={intl.formatMessage({ id: "x2mz1gxx", defaultMessage: "Carry these answers in the address" })}
            group
            // i18n: Forms, After sending, Go to a page: hint under “Carry these answers in the address”.
            hint={intl.formatMessage({ id: "o037ofh6", defaultMessage: "Added to the page address, so the next page can use them. Avoid anything private." })}
          >
            <div className="kit-checks">
              {sendableFields(fields).map((field) => (
                <Checkbox
                  key={field.id}
                  label={field.label?.trim() || field.id}
                  checked={carried.has(field.id)}
                  onChange={(checked) => {
                    const next = sendableFields(fields).map((candidate) => candidate.id).filter((id) => (id === field.id ? checked : carried.has(id)));
                    edits.choose(p("passFields"), next.length ? next : undefined);
                  }}
                />
              ))}
            </div>
          </Field>
        </>
      );
    }
    case "download":
      return (
        <>
          <Field
            // i18n: Forms, After sending, Offer a download: the field for the file visitors download.
            label={intl.formatMessage({ id: "ijlru381", defaultMessage: "File" })}
            error={action.url ? null : /* i18n: Forms, After sending, Offer a download: shown under File while no file is chosen. */ intl.formatMessage({ id: "lt3e7ncf", defaultMessage: "Choose the file to offer." })}
          >
            <div className="kit-inline-row">
              <Input mono value={action.url} placeholder={/* i18n-ignore: a sample file address */ "/downloads/guide.pdf"} onChange={(event) => edits.type(p("url"), event.target.value, true)} onBlur={() => edits.commit(p("url"))} />
              <Button size="sm" variant="secondary" onClick={() => setPicking(true)}>
                {/* i18n: Forms, After sending, Offer a download: button that opens Media to choose the file. */ intl.formatMessage({ id: "bfs3r1nh", defaultMessage: "Choose from media…" })}
              </Button>
            </div>
          </Field>
          <BoundText
            path={p("label")}
            // i18n: Forms, After sending, Offer a download: the field for the words on the download button visitors press.
            label={intl.formatMessage({ id: "zxkbb7u9", defaultMessage: "Button" })}
            placeholder={/* i18n-ignore: the site runtime's English default button label, shown as visitors will see it. */ "Download"}
          />
          <BoundToggle
            path={p("auto")}
            // i18n: Forms, After sending, Offer a download: a switch.
            label={intl.formatMessage({ id: "mhh3ttwk", defaultMessage: "Start the download straight away" })}
            // i18n: Forms, After sending, Offer a download: under “Start the download straight away”.
            description={intl.formatMessage({ id: "x3z6j462", defaultMessage: "Otherwise the visitor gets a button to press." })}
          />
          <FilePicker siteId={siteId} open={picking} onClose={() => setPicking(false)} onPick={(url) => edits.choose(p("url"), url)} />
        </>
      );
    case "event":
      return (
        <>
          <BoundText
            path={p("name")}
            // i18n: Forms, After sending, Record a conversion: the field for the event name the site sends to analytics.
            label={intl.formatMessage({ id: "wnwouj1r", defaultMessage: "Conversion name" })}
            mono
            keep
            placeholder={/* i18n-ignore: a sample event name, code */ "form_submitted"}
            // i18n: Forms, After sending, Record a conversion: hint under “Conversion name”. generate_lead is a sample event name: keep it as it is.
            hint={intl.formatMessage({ id: "zj9qbv1y", defaultMessage: "The name your analytics or ads count, e.g. generate_lead." })}
          />
          <BoundChoice
            path={p("target")}
            // i18n: Forms, After sending, Record a conversion: label of the choice of where the conversion is sent on the page.
            label={intl.formatMessage({ id: "sh22dpmf", defaultMessage: "Where it’s recorded" })}
            absent="dataLayer"
            as="select"
            options={[
              { value: "dataLayer", label: /* i18n: Forms, After sending, Record a conversion: an option of “Where it’s recorded”. Tag Manager is Google's product; the data layer is its name for the list of events on the page. */ intl.formatMessage({ id: "zs6as3j6", defaultMessage: "Tag Manager (data layer)" }) },
              { value: "gtag", label: /* i18n: Forms, After sending, Record a conversion: an option of “Where it’s recorded”. Google tag is Google's product; gtag is its code name, kept as it is. */ intl.formatMessage({ id: "nzc1jdzp", defaultMessage: "Google tag (gtag)" }) },
              { value: "dom", label: /* i18n: Forms, After sending, Record a conversion: an option of “Where it’s recorded”: an event on the page that the site's own code can listen for. */ intl.formatMessage({ id: "d4qe7uic", defaultMessage: "A page event, for your own code" }) },
            ]}
          />
          <Params index={index} params={action.params ?? {}} />
        </>
      );
    case "webhook":
      return (
        <BoundText
          path={p("url")}
          // i18n: Forms, After sending, Notify another service: the field for the web address the answers are posted to.
          label={intl.formatMessage({ id: "k95yy5m0", defaultMessage: "Address" })}
          mono
          keep
          placeholder={/* i18n-ignore: a sample web address */ "https://hooks.example.com/…"}
          error={action.url && !/^https:\/\/.+/.test(action.url) ? /* i18n: Forms, After sending, Notify another service: shown under Address when it doesn't start with https://. */ intl.formatMessage({ id: "zpf5uk9s", defaultMessage: "Use an address that starts with https://." }) : null}
          // i18n: Forms, After sending, Notify another service: hint under Address.
          hint={intl.formatMessage({ id: "n4xcbt2i", defaultMessage: "A copy of the answers is posted here after sending. Nobody waits for it, so a slow service doesn’t hold the visitor up." })}
        />
      );
    case "script":
      return (
        <>
          <p className="g-margin-note kit-note kit-note--warning">
            <ProofMark kind="bang" />
            <span>
              {/* i18n: Forms, After sending, Run custom code: a warning over the code. Proof is the screen where changes wait before they are published. */ intl.formatMessage({
                id: "bz94ktjm",
                defaultMessage: "This code runs on the live site with the visitor’s answers — and only if the site’s developer has allowed form code. Only add code from someone you trust; it waits in Proof like every other change.",
              })}
            </span>
          </p>
          {allowBuild ? (
            <Field
              // i18n: Forms, After sending, Run custom code: the field for the code.
              label={intl.formatMessage({ id: "rgvbaw7b", defaultMessage: "Code" })}
              // i18n: Forms, After sending, Run custom code: hint under Code. `values` is the code's name for the answers: keep it as it is.
              hint={intl.formatMessage({ id: "qxf1sdty", defaultMessage: "For developers: JavaScript, called with `values` (the answers) after the form is sent." })}
            >
              <Textarea mono rows={6} maxRows={20} value={action.code} spellCheck={false} onChange={(event) => edits.type(p("code"), event.target.value, true)} onBlur={() => edits.commit(p("code"))} />
            </Field>
          ) : (
            <p className="g-hint">
              {buildByOthers
                ? /* i18n: Forms, After sending, Run custom code: in place of the code, for a Contributor (whose role doesn't include build mode). Editor and owner are roles. */ intl.formatMessage({
                    id: "s4ymees1",
                    defaultMessage: "An editor or owner can add or change custom code. It stays as it is.",
                  })
                : /* i18n: Forms, After sending, Run custom code: in place of the code, on a site whose settings keep build mode off. */ intl.formatMessage({
                    id: "wyow7s34",
                    defaultMessage: "Custom code can only be changed on sites where build mode is allowed. It stays as it is.",
                  })}
            </p>
          )}
        </>
      );
  }
}

