import { useMemo, useState } from "react";
import { useIntl, type IntlShape } from "react-intl";
import type { FormAction, FormDefinition } from "@galley/core/kit";
import { Badge, Button, ProofMark, cx } from "@/ui";
import { shownIds, type Answers } from "../logic/conditions";
import { stepOf, stepTitles } from "../logic/fieldOps";
import { isLayout } from "../logic/fieldTypes";
import { payloads } from "../logic/payload";
import { providerName } from "../logic/providers";
import { checkAnswer, type Answer } from "../logic/validation";
import { fillAnswers } from "../logic/actions";
import { FieldPreview, type Labels } from "../canvas/FieldPreview";
import { ThankYou } from "../after/ThankYou";
import { Mark, providerMark } from "../file/Mark";

function describeStep(intl: IntlShape, action: FormAction, answers: Answers): string | null {
  switch (action.type) {
    case "redirect": {
      const seconds = action.delaySeconds || 0;
      return action.url
        ? /* i18n: Forms, Test run: what a “Go to a page” step would do. {url} is the page's address; {seconds} is the wait before going (0: none). */ intl.formatMessage(
            { id: "wh1ag8zp", defaultMessage: "Would go to {url}{seconds, plural, =0 {} one { after # second} other { after # seconds}} — not followed in a test." },
            { url: action.url, seconds },
          )
        : /* i18n: Forms, Test run: what a “Go to a page” step would do when no page is chosen yet. {seconds} is the wait before going (0: none). */ intl.formatMessage(
            { id: "pnlub8aq", defaultMessage: "Would go to (no page chosen){seconds, plural, =0 {} one { after # second} other { after # seconds}} — not followed in a test." },
            { seconds },
          );
    }
    case "event": {
      const target = action.target ?? "dataLayer";
      const params = Object.entries(action.params ?? {});
      return params.length
        ? /* i18n: Forms, Test run: what a step that records an event for analytics would do. {name} is the event's name; {target} picks where it goes (Google tag and Tag Manager are Google's names: use the ones Google shows in your language); {params} is its values, as “name: value” pairs. */ intl.formatMessage(
            { id: "sygjlain", defaultMessage: "Would record “{name}” {target, select, gtag {with the Google tag} dom {as a page event} other {in the Tag Manager data layer}} with {params}." },
            { name: action.name, target, params: params.map(([key, value]) => `${key}: ${fillAnswers(value, answers)}`).join(", ") },
          )
        : /* i18n: Forms, Test run: what a step that records an event for analytics would do. {name} is the event's name; {target} picks where it goes (Google tag and Tag Manager are Google's names: use the ones Google shows in your language). */ intl.formatMessage(
            { id: "u6449t4u", defaultMessage: "Would record “{name}” {target, select, gtag {with the Google tag} dom {as a page event} other {in the Tag Manager data layer}}." },
            { name: action.name, target },
          );
    }
    case "webhook":
      return action.url
        ? /* i18n: Forms, Test run: what a webhook step would do. {url} is the webhook's address. */ intl.formatMessage({ id: "tpiylcfl", defaultMessage: "Would post a copy of the answers to {url}." }, { url: action.url })
        : /* i18n: Forms, Test run: what a webhook step would do when it has no address yet. */ intl.formatMessage({ id: "vx2poibm", defaultMessage: "Would post a copy of the answers to (no address yet)." });
    case "download":
      if (action.auto) {
        return action.url
          ? /* i18n: Forms, Test run: what a download step set to start by itself would do. {url} is the file's address. */ intl.formatMessage({ id: "xg8f0krb", defaultMessage: "Would start downloading {url}." }, { url: action.url })
          : /* i18n: Forms, Test run: what a download step set to start by itself would do, with no file chosen yet. */ intl.formatMessage({ id: "pgieuygf", defaultMessage: "Would start downloading (no file chosen)." });
      }
      return action.url
        ? /* i18n: Forms, Test run: what a download step would do (a link the visitor presses). {url} is the file's address. */ intl.formatMessage({ id: "gu96wmxs", defaultMessage: "Would offer {url} to download." }, { url: action.url })
        : /* i18n: Forms, Test run: what a download step would do (a link the visitor presses), with no file chosen yet. */ intl.formatMessage({ id: "z6yhwdwe", defaultMessage: "Would offer (no file chosen) to download." });
    case "script":
      // i18n: Forms, Test run: what a custom code step would do.
      return intl.formatMessage({ id: "xdcccir6", defaultMessage: "Would run the custom code. It isn’t run in a test." });
    case "message":
      return null;
  }
}

/** Fill in and "send" the form without sending anything: checks the answers, shows what each destination would receive, then plays the after-sending steps. */
export function TestRun({ form, labels, onDone }: { form: FormDefinition; labels: Labels; onDone: () => void }) {
  const intl = useIntl();
  const [answers, setAnswers] = useState<Answers>({});
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);
  const titles = stepTitles(form);
  const last = step >= titles.length - 1;

  const shown = useMemo(() => shownIds(form.fields, answers), [form.fields, answers]);
  const visible = useMemo(() => form.fields.filter((field) => stepOf(field) === step && shown.has(field.id)), [form.fields, step, shown]);
  const check = (onlyStep: boolean) => {
    const found: Record<string, string> = {};
    for (const field of form.fields) {
      if (onlyStep && stepOf(field) !== step) continue;
      if (!shown.has(field.id)) continue;
      const problem = checkAnswer(field, answers[field.id]);
      if (problem) found[field.id] = problem;
    }
    setErrors(found);
    return Object.keys(found).length === 0;
  };
  const next = () => {
    if (!check(true)) return;
    if (!last) setStep(step + 1);
    else if (check(false)) setSent(true);
  };
  const reset = () => {
    setAnswers({});
    setErrors({});
    setStep(0);
    setSent(false);
  };

  if (sent) {
    const tables = payloads(form, answers);
    return (
      <div className="kit-test">
        <p className="g-margin-note kit-note" role="status">
          <ProofMark kind="stet" />
          <span>{/* i18n: Forms, Test run: a note over the result of a test send. */ intl.formatMessage({ id: "gytgnrgy", defaultMessage: "Test only — nothing was sent. This is what each destination would receive, and what the visitor would see." })}</span>
        </p>
        <ThankYou actions={form.afterSubmit} answers={answers} />
        {form.afterSubmit.map((action, index) => {
          const line = describeStep(intl, action, answers);
          return line ? (
            <p key={index} className="kit-test__step">
              <span className="kit-action__number">{index + 1}</span>
              {line}
            </p>
          ) : null;
        })}
        <h3 className="kit-test__heading">{/* i18n: Forms, Test run: heading over the tables of what each destination would receive. */ intl.formatMessage({ id: "eydzr6yc", defaultMessage: "What would be sent" })}</h3>
        {tables.length === 0 ? (
          <p className="g-error-text">
            {/* i18n: Forms, Test run: when the form has no destination. “Where it goes” is the section of the form where destinations are added. */ intl.formatMessage({
              id: "ihi95hfn",
              defaultMessage: "This form has no destination, so the answers wouldn’t go anywhere. Add one under “Where it goes”.",
            })}
          </p>
        ) : null}
        {tables.map((table) => {
          const name = providerName(table.provider);
          return (
            <section key={table.index} className="kit-test__table">
              <header className="kit-test__table-head">
                <Mark text={providerMark(table.provider)} size="sm" />
                <span className="kit-dest__name">{name}</span>
                {table.index === 0 ? (
                  <Badge tone="accent" mark={null}>
                    {/* i18n: Forms, Test run: tag beside the form's first destination, its main one. Short. */ intl.formatMessage({ id: "ht7kzqyz", defaultMessage: "Main" })}
                  </Badge>
                ) : null}
                {!table.sent ? (
                  <Badge tone="neutral">
                    {/* i18n: Forms, Test run: tag beside a destination whose conditions these answers don't meet. Short. */ intl.formatMessage({ id: "y9ycdozj", defaultMessage: "Not sent for these answers" })}
                  </Badge>
                ) : null}
                {table.sent && form.destinations[table.index]?.settings.serverSide === true ? (
                  <Badge tone="info" mark={null}>
                    {/* i18n: Forms, Test run: tag beside a destination the server sends to once the inbox has stored the submission. Short. */ intl.formatMessage({ id: "eeuxo95y", defaultMessage: "Sent after the inbox stores it" })}
                  </Badge>
                ) : null}
              </header>
              <table className={cx("app-table", !table.sent && "kit-test__skipped")}>
                <thead>
                  <tr>
                    <th scope="col">{/* i18n: Forms, Test run: column heading over the names a destination receives each answer as. Short. */ intl.formatMessage({ id: "cacly746", defaultMessage: "Sent as" })}</th>
                    <th scope="col">{/* i18n: Forms, Test run: column heading over each answer's value. Short. */ intl.formatMessage({ id: "g10xq2fn", defaultMessage: "Value" })}</th>
                    <th scope="col">{/* i18n: Forms, Test run: column heading over the field (or setting) each value comes from. Short. */ intl.formatMessage({ id: "o2sivfwr", defaultMessage: "From" })}</th>
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, index) => (
                    <tr key={`${row.name}-${index}`}>
                      <th scope="row" className="g-mono">
                        {row.name}
                      </th>
                      <td>
                        {row.filledOnPage ? (
                          <span className="g-faint">{row.value || /* i18n: Forms, Test run: the value of a hidden field the page fills in as the visitor sends. */ intl.formatMessage({ id: "gzwofpaa", defaultMessage: "Filled in on the page" })}</span>
                        ) : (
                          row.value || <span className="g-faint">{/* i18n: Forms, Test run: the value of an answer left empty. Short. */ intl.formatMessage({ id: "b0od7rlr", defaultMessage: "(empty)" })}</span>
                        )}
                      </td>
                      <td className="g-muted">{row.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })}
        <div className="kit-test__actions">
          <Button size="sm" variant="secondary" onClick={reset}>
            {/* i18n: Forms, Test run: button that empties the answers and starts the test again. */ intl.formatMessage({ id: "c6osnb9a", defaultMessage: "Try again" })}
          </Button>
          <Button size="sm" variant="quiet" onClick={onDone}>
            {/* i18n: Forms, Test run: button that leaves the test for the form builder. */ intl.formatMessage({ id: "be4ktxvh", defaultMessage: "Back to editing" })}
          </Button>
        </div>
      </div>
    );
  }

  const problems = Object.keys(errors).length;
  // i18n-ignore: the site runtime's words (its error summary), shown as visitors will see them.
  const summary = problems === 1 ? "1 answer needs checking." : `${problems} answers need checking.`;
  // i18n-ignore: the site runtime's default button words, shown as visitors will see them.
  const button = last ? form.submitLabel || "Send" : form.steps?.[step]?.nextLabel || "Next";
  return (
    <div className="kit-test">
      <p className="g-margin-note kit-note" role="status">
        <ProofMark kind="stet" />
        <span>{/* i18n: Forms, Test run: a note over the form while it is being tested. */ intl.formatMessage({ id: "t7cudz2d", defaultMessage: "Testing. Fill it in as a visitor would — nothing is sent anywhere." })}</span>
      </p>
      {titles.length > 1 ? (
        <p className="kit-test__progress">
          {/* i18n: Forms, Test run: which step of a multi-step form is showing. {title} is the step's title. */ intl.formatMessage(
            { id: "j93afch5", defaultMessage: "Step {step, number} of {total, number}: {title}" },
            { step: step + 1, total: titles.length, title: titles[step] },
          )}
        </p>
      ) : null}
      <form
        className="kit-sheet"
        noValidate
        aria-label={form.name || /* i18n: Forms, Test run: screen reader label of the form being tested, when it has no name. Short. */ intl.formatMessage({ id: "ehvu04rp", defaultMessage: "Form" })}
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
      >
        <div className="kit-grid">
          {visible.map((field) =>
            field.type === "hidden" ? null : (
              <div key={field.id} className={cx("kit-cfield kit-cfield--test", field.width === "half" && !isLayout(field) ? "kit-cfield--half" : "kit-cfield--full")}>
                <FieldPreview field={field} labels={labels} mode="test" value={answers[field.id]} error={errors[field.id]} onChange={(value: Answer) => setAnswers((current) => ({ ...current, [field.id]: value }))} />
              </div>
            ),
          )}
        </div>
        {problems > 0 ? (
          <p className="g-error-text" role="alert">
            <ProofMark kind="bang" />
            <span>
              {summary}{" "}
              {/* i18n: Forms, Test run: after the visitor's error summary (“2 answers need checking.”), about the messages under the fields. */ intl.formatMessage({ id: "v64mzr6g", defaultMessage: "The visitor would see these messages." })}
            </span>
          </p>
        ) : null}
        <div className="kit-sheet__actions">
          {step > 0 ? (
            <button type="button" className="kit-pv__button kit-pv__button--back" onClick={() => setStep(step - 1)}>
              {/* i18n-ignore: the site runtime's words, shown as visitors will see them. */}
              Back
            </button>
          ) : null}
          <button type="submit" className="kit-pv__button">
            {button}
          </button>
        </div>
      </form>
    </div>
  );
}
