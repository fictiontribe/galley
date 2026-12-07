/**
 * Starting points for "New form": small, complete forms that are valid as
 * they are. Every one sends to the inbox until a destination is chosen.
 * A starter's `label` and `description` are the New form dialog's; its `form`
 * is written into the site's file as it is, in the site's language, not the
 * editor's, so its words stay as they are.
 */
import type { FormDefinition } from "@galley/core/kit";
import { CONTACT_FORM } from "@galley/core/forms/shared";
import { message, type Descriptor } from "@/lib/intl";

export interface FormStarter {
  id: string;
  label: Descriptor;
  description: Descriptor;
  /** A file name to suggest. */
  suggestedId: string;
  form: FormDefinition;
}

const inbox = [{ provider: "galley", settings: {} }];

export const FORM_STARTERS: readonly FormStarter[] = [
  {
    id: "blank",
    // i18n: New form dialog: the name of a starting point for a new form. Short.
    label: message({ id: "to9yacxx", defaultMessage: "Blank" }),
    // i18n: New form dialog: under “Blank”, what that starting point holds.
    description: message({ id: "sysiv6kc", defaultMessage: "An email field and a button. Build the rest." }),
    suggestedId: "new-form",
    form: {
      name: "New form",
      // i18n-ignore: site content, written into the new form's file.
      fields: [{ id: "email", type: "email", label: "Email", required: true }],
      // i18n-ignore: site content, written into the new form's file.
      submitLabel: "Send",
      destinations: inbox,
      // i18n-ignore: site content, written into the new form's file.
      afterSubmit: [{ type: "message", title: "Thank you", text: "We’ve got your answers." }],
    },
  },
  {
    id: "contact",
    // i18n: New form dialog: the name of a starting point for a new form. Short.
    label: message({ id: "de5k76ps", defaultMessage: "Contact" }),
    // i18n: New form dialog: under “Contact”, what that starting point holds.
    description: message({ id: "ulxkdwns", defaultMessage: "Name, email and a message." }),
    suggestedId: "contact",
    // The same form "Set it up for me" gives a site.
    form: CONTACT_FORM,
  },
  {
    id: "newsletter",
    // i18n: New form dialog: the name of a starting point for a new form. Short.
    label: message({ id: "k3k0zg4s", defaultMessage: "Newsletter sign-up" }),
    // i18n: New form dialog: under “Newsletter sign-up”, what that starting point holds.
    description: message({ id: "zy1xhd3o", defaultMessage: "One email field and a consent box." }),
    suggestedId: "newsletter",
    form: {
      name: "Newsletter sign-up",
      fields: [
        // i18n-ignore: site content, written into the new form's file.
        { id: "email", type: "email", label: "Email", required: true, placeholder: "you@example.com" },
        // i18n-ignore: site content, written into the new form's file.
        { id: "consent", type: "consent", label: "Consent", required: true, text: "Send me the newsletter. I can unsubscribe at any time." },
      ],
      // i18n-ignore: site content, written into the new form's file.
      submitLabel: "Sign up",
      destinations: inbox,
      // i18n-ignore: site content, written into the new form's file.
      afterSubmit: [{ type: "message", text: "You’re on the list. Look out for the first issue." }],
    },
  },
  {
    id: "demo",
    // i18n: New form dialog: the name of a starting point for a new form. Short.
    label: message({ id: "r2xvil22", defaultMessage: "Demo request" }),
    // i18n: New form dialog: under “Demo request”, what that starting point holds.
    description: message({ id: "gkt8rech", defaultMessage: "Work email, company and size, with campaign tracking." }),
    suggestedId: "demo-request",
    form: {
      name: "Demo request",
      fields: [
        // i18n-ignore: site content, written into the new form's file.
        { id: "first_name", type: "text", label: "First name", required: true, width: "half" },
        // i18n-ignore: site content, written into the new form's file.
        { id: "last_name", type: "text", label: "Last name", required: true, width: "half" },
        // i18n-ignore: site content, written into the new form's file.
        { id: "email", type: "email", label: "Work email", required: true, validation: { businessEmailOnly: true } },
        // i18n-ignore: site content, written into the new form's file.
        { id: "company", type: "text", label: "Company", required: true, width: "half" },
        {
          id: "company_size",
          type: "select",
          // i18n-ignore: site content, written into the new form's file.
          label: "Company size",
          width: "half",
          options: [
            { value: "1-10", label: "1–10" },
            { value: "11-50", label: "11–50" },
            { value: "51-200", label: "51–200" },
            { value: "201-1000", label: "201–1,000" },
            // i18n-ignore: site content, written into the new form's file.
            { value: "1000+", label: "More than 1,000" },
          ],
        },
        // i18n-ignore: site content, written into the new form's file.
        { id: "utm_source", type: "hidden", label: "UTM source", autofill: { from: "utm", key: "utm_source" } },
        // i18n-ignore: site content, written into the new form's file.
        { id: "utm_campaign", type: "hidden", label: "UTM campaign", autofill: { from: "utm", key: "utm_campaign" } },
      ],
      // i18n-ignore: site content, written into the new form's file.
      submitLabel: "Request a demo",
      destinations: inbox,
      afterSubmit: [
        // i18n-ignore: site content, written into the new form's file.
        { type: "message", title: "Thank you", text: "We’ll be in touch within one working day to find a time." },
        { type: "event", name: "demo_request", target: "dataLayer" },
      ],
    },
  },
  {
    id: "event",
    // i18n: New form dialog: the name of a starting point for a new form. Short.
    label: message({ id: "vs5d5jum", defaultMessage: "Event registration" }),
    // i18n: New form dialog: under “Event registration”, what that starting point holds.
    description: message({ id: "zjl5xqyw", defaultMessage: "Name, email, which session, and dietary needs." }),
    suggestedId: "event-registration",
    form: {
      name: "Event registration",
      fields: [
        // i18n-ignore: site content, written into the new form's file.
        { id: "name", type: "text", label: "Name", required: true },
        // i18n-ignore: site content, written into the new form's file.
        { id: "email", type: "email", label: "Email", required: true },
        {
          id: "session",
          type: "radio",
          // i18n-ignore: site content, written into the new form's file.
          label: "Which session?",
          required: true,
          options: [
            // i18n-ignore: site content, written into the new form's file.
            { value: "morning", label: "Morning" },
            // i18n-ignore: site content, written into the new form's file.
            { value: "afternoon", label: "Afternoon" },
          ],
        },
        // i18n-ignore: site content, written into the new form's file.
        { id: "dietary", type: "textarea", label: "Dietary needs", help: "Leave empty if there are none." },
      ],
      // i18n-ignore: site content, written into the new form's file.
      submitLabel: "Register",
      destinations: inbox,
      // i18n-ignore: site content, written into the new form's file.
      afterSubmit: [{ type: "message", title: "You’re registered", text: "A confirmation is on its way to {{email}}." }],
    },
  },
  {
    id: "download",
    // i18n: New form dialog: the name of a starting point for a new form. Short.
    label: message({ id: "t2dvzno9", defaultMessage: "Gated download" }),
    // i18n: New form dialog: under “Gated download”, what that starting point holds.
    description: message({ id: "zq9fymkm", defaultMessage: "A short form that unlocks a file." }),
    suggestedId: "download",
    form: {
      name: "Gated download",
      fields: [
        // i18n-ignore: site content, written into the new form's file.
        { id: "name", type: "text", label: "Name", required: true },
        // i18n-ignore: site content, written into the new form's file.
        { id: "email", type: "email", label: "Work email", required: true },
        // i18n-ignore: site content, written into the new form's file.
        { id: "company", type: "text", label: "Company" },
      ],
      // i18n-ignore: site content, written into the new form's file.
      submitLabel: "Get the download",
      destinations: inbox,
      afterSubmit: [
        // i18n-ignore: site content, written into the new form's file.
        { type: "message", title: "Here it is", text: "Thanks, {{name}}. Your download is ready." },
        // i18n-ignore: site content, written into the new form's file.
        { type: "download", url: "", label: "Download the guide" },
      ],
    },
  },
];
