/**
 * "After sending": the steps that run once a submission succeeds, in order.
 * A form shows at most one thank-you and goes to at most one page; custom
 * code is offered only where build mode is allowed. These rules decide what
 * the "Add a step" menu offers and what the list explains.
 */
import type { FormAction } from "@galley/core/kit";
import { currentIntl, message, type Descriptor } from "@/lib/intl";

export type ActionType = FormAction["type"];

export interface ActionKind {
  type: ActionType;
  label: Descriptor;
  description: Descriptor;
}

export const ACTION_KINDS: readonly ActionKind[] = [
  {
    type: "message",
    // i18n: Forms, After sending: a kind of step that runs once a form is sent, in the Add a step menu and as the step's name. Short.
    label: message({ id: "vp9w0ith", defaultMessage: "Show a thank-you message" }),
    // i18n: Forms, After sending: under “Show a thank-you message” in the Add a step menu.
    description: message({ id: "cg6acumw", defaultMessage: "Replaces the form with a short message" }),
  },
  {
    type: "redirect",
    // i18n: Forms, After sending: a kind of step that runs once a form is sent, in the Add a step menu and as the step's name. Short.
    label: message({ id: "g5wpneut", defaultMessage: "Go to a page" }),
    // i18n: Forms, After sending: under “Go to a page” in the Add a step menu.
    description: message({ id: "bz1dzcg1", defaultMessage: "Sends the visitor to another page" }),
  },
  {
    type: "download",
    // i18n: Forms, After sending: a kind of step that runs once a form is sent, in the Add a step menu and as the step's name. Short.
    label: message({ id: "xeeg3niq", defaultMessage: "Offer a download" }),
    // i18n: Forms, After sending: under “Offer a download” in the Add a step menu.
    description: message({ id: "mlk7dm0o", defaultMessage: "A file to download, like a guide or a price list" }),
  },
  {
    type: "event",
    // i18n: Forms, After sending: a kind of step that runs once a form is sent, in the Add a step menu and as the step's name. A conversion is a sent form counted by the site's analytics. Short.
    label: message({ id: "a4kt3o0t", defaultMessage: "Record a conversion" }),
    // i18n: Forms, After sending: under “Record a conversion” in the Add a step menu.
    description: message({ id: "bshfovs9", defaultMessage: "Tells your analytics the form was sent" }),
  },
  {
    type: "webhook",
    // i18n: Forms, After sending: a kind of step that runs once a form is sent, in the Add a step menu and as the step's name. Short.
    label: message({ id: "co3l8rg2", defaultMessage: "Notify another service" }),
    // i18n: Forms, After sending: under “Notify another service” in the Add a step menu. The address is a web address (a webhook).
    description: message({ id: "sy9q33sb", defaultMessage: "Posts a copy of the answers to another address" }),
  },
  {
    type: "script",
    // i18n: Forms, After sending: a kind of step that runs once a form is sent, in the Add a step menu and as the step's name. Short.
    label: message({ id: "zgpvezj0", defaultMessage: "Run custom code" }),
    // i18n: Forms, After sending: under “Run custom code” in the Add a step menu.
    description: message({ id: "ggm3jozp", defaultMessage: "Code that runs with the answers" }),
  },
];

export function actionKind(type: ActionType): ActionKind {
  return ACTION_KINDS.find((kind) => kind.type === type) ?? (ACTION_KINDS[0] as ActionKind);
}

export interface Availability {
  ok: boolean;
  /** Why not, in a sentence. */
  reason?: string;
}

/** Why custom code can't be added where the site doesn't allow build mode. */
// i18n: Forms, After sending: why Run custom code is off in the Add a step menu, on a site whose settings keep build mode off.
export const CODE_SITE_OFF = message({ id: "okjhcrs2", defaultMessage: "Custom code is only offered on sites where build mode is allowed." });

/** Whether another step of this type may be added. `codeOff` says why custom code isn't offered when `allowBuild` is false (CODE_SITE_OFF unless given). */
export function canAdd(actions: readonly FormAction[], type: ActionType, allowBuild: boolean, codeOff?: string): Availability {
  const intl = currentIntl();
  if (type === "message" && actions.some((action) => action.type === "message")) {
    return {
      ok: false,
      // i18n: Forms, After sending: why Show a thank-you message is off in the Add a step menu.
      reason: intl.formatMessage({ id: "m1fefqcw", defaultMessage: "This form already shows a thank-you message. Edit that one instead." }),
    };
  }
  if (type === "redirect" && actions.some((action) => action.type === "redirect")) {
    return {
      ok: false,
      // i18n: Forms, After sending: why Go to a page is off in the Add a step menu.
      reason: intl.formatMessage({ id: "soesxvpd", defaultMessage: "This form already goes to a page. A visitor can only go to one." }),
    };
  }
  if (type === "script" && !allowBuild) return { ok: false, reason: codeOff ?? intl.formatMessage(CODE_SITE_OFF) };
  return { ok: true };
}

/** Seconds a page change waits when a thank-you is also shown. */
export const REDIRECT_DELAY_WITH_MESSAGE = 3;

/** A new step of this type, ready to edit. Its words are written into the form's file, in the site's language, so they stay as they are. */
export function newAction(type: ActionType, actions: readonly FormAction[]): FormAction {
  switch (type) {
    case "message":
      // i18n-ignore: site content, written into the form's file.
      return { type: "message", title: "Thank you", text: "We’ve got your message and will reply soon." };
    case "redirect":
      return actions.some((action) => action.type === "message") ? { type: "redirect", url: "/", delaySeconds: REDIRECT_DELAY_WITH_MESSAGE } : { type: "redirect", url: "/" };
    case "download":
      // i18n-ignore: site content, written into the form's file.
      return { type: "download", url: "", label: "Download" };
    case "event":
      return { type: "event", name: "form_submitted", target: "dataLayer" };
    case "webhook":
      return { type: "webhook", url: "" };
    case "script":
      // i18n-ignore: code, written into the form's file.
      return { type: "script", code: "// Runs after the form is sent. `values` holds the answers.\n" };
  }
}

/** Where a new step goes: a thank-you before the rest, so it shows first; anything else at the end. */
export function insertIndex(actions: readonly FormAction[], type: ActionType): number {
  return type === "message" ? 0 : actions.length;
}

/** Plain notes about how the steps combine — shown under the list. */
export function actionNotes(actions: readonly FormAction[]): string[] {
  const intl = currentIntl();
  const notes: string[] = [];
  const thanks = actions.find((action) => action.type === "message");
  const redirect = actions.find((action): action is Extract<FormAction, { type: "redirect" }> => action.type === "redirect");
  if (thanks && redirect) {
    const delay = redirect.delaySeconds ?? 0;
    notes.push(
      delay > 0
        ? /* i18n: Forms, After sending: a note under the steps when the form shows a thank-you and also goes to a page. {delay} is how many seconds the page change waits. */ intl.formatMessage(
            { id: "ku1cxbh9", defaultMessage: "The thank-you shows first, then the page changes after {delay, plural, one {# second} other {# seconds}}." },
            { delay },
          )
        : /* i18n: Forms, After sending: a note under the steps when the form shows a thank-you and goes to a page with no wait. */ intl.formatMessage({
            id: "tl8g2vev",
            defaultMessage: "The page changes straight away, so the thank-you won’t be seen. Give the page change a wait to show both.",
          }),
    );
  }
  if (redirect && actions.some((action) => action.type === "download" && action.auto)) {
    notes.push(/* i18n: Forms, After sending: a note under the steps when a download starts on its own and the form also goes to a page. */ intl.formatMessage({ id: "ilh40347", defaultMessage: "A download that starts on its own may be cut short when the page changes. Offer it on the next page instead, or don’t start it on its own." }));
  }
  if (actions.length === 0) {
    // i18n: Forms, After sending: a note when the form has no steps after sending. “Sent.” is what the site's form then says to visitors, in the site's own words.
    const none = intl.formatMessage({ id: "het9l9gh", defaultMessage: "With no steps, the form shows a short “Sent.” in its place." });
    notes.push(none);
  }
  return notes;
}

/** The field ids a message or a page address uses as `{{id}}`. */
export function placeholdersIn(text: string): string[] {
  return [...text.matchAll(/\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g)].map((match) => match[1] as string);
}

/** A message with `{{id}}` filled from answers (missing answers become empty). */
export function fillAnswers(text: string, answers: Record<string, string | string[] | undefined>): string {
  return text.replace(/\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g, (_, id: string) => {
    const value = answers[id];
    return Array.isArray(value) ? value.join(", ") : (value ?? "");
  });
}
