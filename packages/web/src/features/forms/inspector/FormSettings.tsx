import { useState } from "react";
import { useIntl } from "react-intl";
import type { FormDefinition } from "@galley/core/kit";
import { useForm, useFormValue } from "@/features/content/form/context";
import { inboxKeys, useCaptureSettings } from "@/features/inbox/data";
import { api, errorShape } from "@/lib/api";
import { useMay } from "@/lib/may";
import { setQueryData } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { BoundChoice, BoundNumber, BoundText, BoundToggle } from "../file/Bound";
import { stepTitles } from "../logic/fieldOps";
import { useFormDoc } from "../file/hooks";
import { useChangeMarks } from "../file/KitFile";
import { AREA_MARKS } from "../logic/marks";
import { Button, Field, Input, Tag, cx } from "@/ui";

/** Whether any spam check is on, read as the capture server reads it: the hidden field unless turned off, a minimum time, or Turnstile. */
export function spamProtectionOn(spam: FormDefinition["spam"]): boolean {
  return spam?.honeypot !== false || (typeof spam.minSeconds === "number" && spam.minSeconds > 0) || (typeof spam.turnstileSiteKey === "string" && spam.turnstileSiteKey.trim() !== "");
}

/**
 * The site's Turnstile secret, kept by this app rather than in the site's
 * files, so one secret serves every form. It saves when the field is left,
 * like the rest of the form's settings.
 */
function TurnstileSecret({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const settings = useCaptureSettings(siteId);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const turnstile = settings.data?.turnstile;
  if (!turnstile) return null;
  const save = async (secret: string | null) => {
    setError(null);
    try {
      setQueryData(inboxKeys.capture(siteId), await api("PATCH /api/sites/:siteId/capture", { params: { siteId }, body: { turnstileSecret: secret } }));
      setTyped("");
      notify({
        tone: "success",
        title: secret
          ? /* i18n: Toast after saving the site's Cloudflare Turnstile secret key in a form's Spam protection. Turnstile is Cloudflare's product name. */ intl.formatMessage({ id: "op18t5x5", defaultMessage: "Turnstile secret saved" })
          : /* i18n: Toast after removing the site's Cloudflare Turnstile secret key in a form's Spam protection. Turnstile is Cloudflare's product name. */ intl.formatMessage({ id: "prsqxvv3", defaultMessage: "Turnstile secret removed" }),
      });
    } catch (failure) {
      setError(errorShape(failure).message);
    }
  };
  const saveTyped = () => {
    if (typed.trim()) void save(typed.trim());
  };
  return (
    <Field
      // i18n: Form settings, Spam protection: label of the box for the site's Cloudflare Turnstile secret key, which this app keeps. Turnstile is Cloudflare's product name.
      label={intl.formatMessage({ id: "jhaurhfc", defaultMessage: "Cloudflare Turnstile secret key" })}
      hint={
        turnstile.configured
          ? /* i18n: Form settings, Spam protection: under the Turnstile secret key box once one is saved. {ending} is the secret's last few characters. “The check” is Turnstile's invisible check on the form. */ intl.formatMessage(
              { id: "slcjrkoo", defaultMessage: "Set, ending in {ending}. One secret serves every form on this site that shows the check." },
              { ending: turnstile.hint },
            )
          : /* i18n: Form settings, Spam protection: under the Turnstile secret key box before one is saved. “The check” is Turnstile's invisible check on the form. */ intl.formatMessage({
              id: "kvwqagqs",
              defaultMessage: "Lets the inbox verify the check. One secret serves every form on this site that shows it.",
            })
      }
      error={error}
      aside={
        turnstile.configured ? (
          <Button size="sm" variant="quiet" onClick={() => void save(null)}>
            {/* i18n: Form settings, Spam protection: removes the saved Turnstile secret key. Short. */ intl.formatMessage({ id: "hh58e9yl", defaultMessage: "Remove" })}
          </Button>
        ) : null
      }
    >
      <Input
        type="password"
        autoComplete="off"
        mono
        value={typed}
        placeholder={
          turnstile.configured
            ? /* i18n: Form settings, Spam protection: placeholder of the Turnstile secret key box once one is saved. */ intl.formatMessage({ id: "f54fwcbm", defaultMessage: "Paste a new one to replace it" })
            : /* i18n-ignore: the start of a sample Turnstile key */ "0x4AAAAAAA…"
        }
        onChange={(event) => setTyped(event.target.value)}
        onBlur={saveTyped}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </Field>
  );
}

/** The form's own settings, shown when no field is selected. */
export function FormSettings() {
  const intl = useIntl();
  const form = useFormDoc();
  const { siteId } = useForm();
  const titles = stepTitles(form);
  const marks = useChangeMarks();
  const honeypot = useFormValue(["spam", "honeypot"]);
  const mayKeepSecret = useMay()("PATCH /api/sites/:siteId/capture");
  return (
    <div
      className={cx("kit-insp", marks.has(AREA_MARKS.settings) && "kit-insp--flash")}
      role="region"
      // i18n: Form builder: screen reader label of the right-hand panel with the form's own settings (shown when no field is selected).
      aria-label={intl.formatMessage({ id: "xh7w6v9t", defaultMessage: "Form settings" })}
    >
      <div className="kit-insp__head">
        <div className="kit-insp__titles">
          <span className="g-eyebrow">{/* i18n: Form settings: small heading over the form's name, as the field settings show the field's type there. Short. */ intl.formatMessage({ id: "cntjnpmw", defaultMessage: "Form" })}</span>
          <span className="kit-insp__title">{form.name || /* i18n: Form settings: the title of a form that has no name yet. */ intl.formatMessage({ id: "je3ift7u", defaultMessage: "Untitled form" })}</span>
        </div>
      </div>
      <BoundText
        path={["name"]}
        // i18n: Form settings: label of the form's name.
        label={intl.formatMessage({ id: "q7sewv13", defaultMessage: "Name" })}
        keep
        // i18n: Form settings: hint under the form's name.
        hint={intl.formatMessage({ id: "n9gx98hk", defaultMessage: "Shown in this app, and to screen readers as the form’s name." })}
      />
      <BoundText
        path={["description"]}
        // i18n: Form settings: label of the form's description, a note for the site's team (visitors don't see it).
        label={intl.formatMessage({ id: "l2zj2ilx", defaultMessage: "Description" })}
        // i18n: Form settings: placeholder of the form's description.
        placeholder={intl.formatMessage({ id: "kbkhzpuj", defaultMessage: "What it’s for, for your colleagues" })}
        multiline
      />
      <BoundText
        path={["submitLabel"]}
        // i18n: Form settings: label of the words on the form's send button, as visitors see it.
        label={intl.formatMessage({ id: "e8icyz8r", defaultMessage: "Button" })}
        keep
        placeholder={/* i18n-ignore: the site runtime's English default, shown as visitors will see it. */ "Send"}
        // i18n: Form settings: hint under the send button's words. The quoted samples are button words a site might use.
        hint={intl.formatMessage({ id: "eyc8excm", defaultMessage: "Say what happens: “Request a demo”, “Sign up”." })}
      />
      {titles.length > 1
        ? titles.slice(0, -1).map((title, step) => (
            <BoundText
              key={step}
              path={["steps", step, "nextLabel"]}
              // i18n: Form settings, multi-step form: label of the words on the button that goes on from a step. {step} is the step's title, or “Step 1”, “Step 2”… when it has none.
              label={intl.formatMessage({ id: "psdcq68v", defaultMessage: "Button on {step}" }, { step: title })}
              placeholder={/* i18n-ignore: the site runtime's English default, shown as visitors will see it. */ "Next"}
            />
          ))
        : null}
      <BoundText
        path={["errorMessage"]}
        // i18n: Form settings: label of the message visitors see when the form can't be sent.
        label={intl.formatMessage({ id: "q6jey63o", defaultMessage: "If it can’t be sent" })}
        // i18n: Form settings: placeholder of the message visitors see when the form can't be sent, a sample of what to write there.
        placeholder={intl.formatMessage({ id: "ecsycsgg", defaultMessage: "That didn’t go through. Check your connection and try again." })}
        multiline
        // i18n: Form settings: hint under “If it can’t be sent”. The main destination is the first place the form sends to.
        hint={intl.formatMessage({ id: "vyztqs4m", defaultMessage: "Shown when the submission doesn’t reach the main destination." })}
      />

      <details className="app-details kit-insp__more">
        <summary>{/* i18n: Form settings: a section that opens, with how the form looks (labels, size, layout). */ intl.formatMessage({ id: "xpcf91v1", defaultMessage: "Appearance" })}</summary>
        <div className="kit-insp__group">
          <BoundChoice
            path={["appearance", "labels"]}
            // i18n: Form settings, Appearance: label of the choice of where field labels show.
            label={intl.formatMessage({ id: "stipdwbl", defaultMessage: "Labels" })}
            absent="above"
            options={[
              { value: "above", label: /* i18n: Form settings, Appearance, Labels: above each field. Short (a segmented control). */ intl.formatMessage({ id: "h3jzjkek", defaultMessage: "Above" }) },
              { value: "floating", label: /* i18n: Form settings, Appearance, Labels: inside each field, moving up when the visitor types. Short (a segmented control). */ intl.formatMessage({ id: "tqha027k", defaultMessage: "Inside" }) },
              { value: "hidden", label: /* i18n: Form settings, Appearance, Labels: not shown. Short (a segmented control). */ intl.formatMessage({ id: "dnpc6b7t", defaultMessage: "Hidden" }) },
            ]}
            // i18n: Form settings, Appearance: hint under the Labels choice.
            hint={intl.formatMessage({ id: "yvsbz2zo", defaultMessage: "Hidden labels are still read out to screen readers." })}
          />
          <BoundChoice
            path={["appearance", "size"]}
            // i18n: Form settings, Appearance: label of the choice of the fields' size.
            label={intl.formatMessage({ id: "zbxtkc2a", defaultMessage: "Size" })}
            absent="regular"
            options={[
              { value: "regular", label: /* i18n: Form settings, Appearance, Size: the usual size. Short (a segmented control). */ intl.formatMessage({ id: "qam4e5w4", defaultMessage: "Regular" }) },
              { value: "compact", label: /* i18n: Form settings, Appearance, Size: smaller fields, closer together. Short (a segmented control). */ intl.formatMessage({ id: "kk0swe49", defaultMessage: "Compact" }) },
            ]}
          />
          <BoundChoice
            path={["appearance", "layout"]}
            // i18n: Form settings, Appearance: label of the choice of how the fields are laid out.
            label={intl.formatMessage({ id: "rvvcbycd", defaultMessage: "Layout" })}
            absent="stacked"
            options={[
              { value: "stacked", label: /* i18n: Form settings, Appearance, Layout: one field under another. Short (a segmented control). */ intl.formatMessage({ id: "putgv9io", defaultMessage: "Stacked" }) },
              { value: "inline", label: /* i18n: Form settings, Appearance, Layout: the fields and button side by side. Short (a segmented control). */ intl.formatMessage({ id: "izw276e6", defaultMessage: "In a row" }) },
            ]}
            // i18n: Form settings, Appearance: hint under the Layout choice. “In a row” is the choice's label.
            hint={intl.formatMessage({ id: "y0b481qn", defaultMessage: "In a row suits a one-field sign-up." })}
          />
        </div>
      </details>

      <details className="app-details kit-insp__more">
        <summary>
          {/* i18n: Form settings: a section that opens, with the form's checks against spam. A tag saying On or Off follows. */ intl.formatMessage({ id: "qoc19d2f", defaultMessage: "Spam protection" })}{" "}
          <Tag variant="outline">
            {spamProtectionOn(form.spam)
              ? /* i18n: Form settings: tag beside Spam protection when any check is on. Short. */ intl.formatMessage({ id: "rsj76ynp", defaultMessage: "On" })
              : /* i18n: Form settings: tag beside Spam protection when every check is off. Short. */ intl.formatMessage({ id: "s91v1ycw", defaultMessage: "Off" })}
          </Tag>
        </summary>
        <div className="kit-insp__group">
          <BoundToggle
            path={["spam", "honeypot"]}
            absent
            // i18n: Form settings, Spam protection: a switch for a hidden field only bots fill in (a honeypot).
            label={intl.formatMessage({ id: "fowfc3zs", defaultMessage: "Hidden trap field" })}
            description={
              honeypot === false
                ? /* i18n: Form settings, Spam protection: under the Hidden trap field switch when it is off. */ intl.formatMessage({ id: "xrn1uhz3", defaultMessage: "Off. Bots that fill in every field won’t be caught." })
                : /* i18n: Form settings, Spam protection: under the Hidden trap field switch when it is on. Set aside: kept in the inbox, marked as spam. */ intl.formatMessage({ id: "b493328y", defaultMessage: "On. A field only bots can see; submissions that fill it in are set aside." })
            }
          />
          <BoundNumber
            path={["spam", "minSeconds"]}
            // i18n: Form settings, Spam protection: label of the shortest time, in seconds, between the form showing and it being sent.
            label={intl.formatMessage({ id: "j7cgxkpx", defaultMessage: "Refuse submissions faster than (seconds)" })}
            placeholder="3"
            min={0}
            // i18n: Form settings, Spam protection: hint under the shortest time to send the form.
            hint={intl.formatMessage({ id: "aa66e2dl", defaultMessage: "People take a few seconds; bots don’t. Leave empty to allow any speed." })}
          />
          <BoundText
            path={["spam", "turnstileSiteKey"]}
            // i18n: Form settings, Spam protection: label of the box for the form's Cloudflare Turnstile site key (the public one). Turnstile is Cloudflare's product name.
            label={intl.formatMessage({ id: "ub4nqdia", defaultMessage: "Cloudflare Turnstile site key" })}
            mono
            placeholder={/* i18n-ignore: the start of a sample Turnstile key */ "0x4AAAAAAA…"}
            // i18n: Form settings, Spam protection: hint under the Turnstile site key. The destination is where the form sends to.
            hint={intl.formatMessage({ id: "h6iwi6ig", defaultMessage: "Adds an invisible check. The destination must verify it." })}
          />
          {mayKeepSecret && form.spam?.turnstileSiteKey ? <TurnstileSecret siteId={siteId} /> : null}
        </div>
      </details>
    </div>
  );
}
