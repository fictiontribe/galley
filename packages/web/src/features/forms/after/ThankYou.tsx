import { useIntl } from "react-intl";
import type { FormAction, FormField } from "@galley/core/kit";
import { cx } from "@/ui";
import { fillAnswers } from "../logic/actions";
import { InlineText } from "../canvas/InlineText";
import type { Answers } from "../logic/conditions";

/** Sample answers for the preview: each field's label in brackets, so `{{name}}` reads as “[Name]”. */
export function sampleAnswers(fields: readonly FormField[]): Answers {
  return Object.fromEntries(fields.map((field) => [field.id, `[${field.label?.trim() || field.id}]`]));
}

export interface ThankYouProps {
  actions: readonly FormAction[];
  answers: Answers;
  /** In the test run: "redirect announced" instead of followed. */
  className?: string;
}

/** What replaces the form once it is sent: the thank-you, a download button, and a note of where the page goes next. */
export function ThankYou({ actions, answers, className }: ThankYouProps) {
  const intl = useIntl();
  const message = actions.find((action): action is Extract<FormAction, { type: "message" }> => action.type === "message");
  const download = actions.find((action): action is Extract<FormAction, { type: "download" }> => action.type === "download");
  const redirect = actions.find((action): action is Extract<FormAction, { type: "redirect" }> => action.type === "redirect");
  return (
    <div className={cx("kit-sheet kit-thanks", className)} role="status">
      {message ? (
        <>
          {message.title ? <h3 className="kit-thanks__title">{fillAnswers(message.title, answers)}</h3> : null}
          <InlineText as="p" className="kit-thanks__text" text={fillAnswers(message.text, answers)} />
        </>
      ) : redirect && !download ? null : (
        <p className="kit-thanks__text">{/* i18n-ignore: the site runtime's English default, shown as visitors will see it. */}Sent.</p>
      )}
      {download ? (
        <span className="kit-pv__button" aria-hidden="true">
          {download.label || /* i18n-ignore: the site runtime's English default button label, shown as visitors will see it. */ "Download"}
        </span>
      ) : null}
      {redirect ? (
        <p className="kit-thanks__redirect">
          {intl.formatMessage(
            /* i18n: Forms, preview of what replaces a sent form: a note of the page the visitor goes to next. {wait} is yes when the page changes after
               {seconds} seconds (“s” is the short unit), so the thank-you is read first. {page} is the page's address, shown in code type, or “(no page
               chosen yet)”. {carry} is yes when answers are added to the address; {fields} are those fields' names, such as email, company. */
            {
              id: "fm8deu5l",
              defaultMessage:
                "{wait, select, yes {{carry, select, yes {After {seconds, number} s, the visitor goes to <code>{page}</code> with {fields} in the address.} other {After {seconds, number} s, the visitor goes to <code>{page}</code>.}}} other {{carry, select, yes {The visitor goes to <code>{page}</code> with {fields} in the address.} other {The visitor goes to <code>{page}</code>.}}}}",
            },
            {
              wait: message && redirect.delaySeconds ? "yes" : "no",
              seconds: redirect.delaySeconds ?? 0,
              page: redirect.url || /* i18n: Forms, preview of what replaces a sent form: in place of the page the visitor goes to, while none is chosen. Shown in code type. */ intl.formatMessage({ id: "kvyru0qe", defaultMessage: "(no page chosen yet)" }),
              carry: redirect.passFields?.length ? "yes" : "no",
              fields: redirect.passFields?.join(", ") ?? "",
              code: (chunks) => <span className="g-mono">{chunks}</span>,
            },
          )}
        </p>
      ) : null}
    </div>
  );
}
