/**
 * The Language settings: which language the app's own screens are in. The
 * person's own choice is in App settings in local mode (the computer's one
 * setting) and in Your account for everyone on a hosted install; a hosted
 * install's default, for people who haven't chosen, is in its App settings.
 * Not a site's content languages: those are features/i18n.
 */
import { useState, useSyncExternalStore } from "react";
import { useIntl, type IntlShape } from "react-intl";
import type { Settings } from "@galley/core/types";
import { chooseInstallLanguage, chooseLanguage, pseudoOfferedHere } from "@/app/language";
import { errorShape } from "@/lib/api";
import { currentLanguage, languageState, message, subscribeLanguage } from "@/lib/intl";
import { LANGUAGE_NAMES, PSEUDO_LANGUAGE, isAppLanguage, isPreviewLanguage, languageOptions, resolveLanguage, type AppLanguage } from "@/lib/language";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { useUi } from "@/lib/stores/ui";
import { Field, Select, Spinner, type SelectOption } from "@/ui";
import { Section } from "@/features/accounts/parts";
import { useSavedMark } from "@/screens/settings/SavedMark";

/** The select's value for "no choice": what comes next in line decides (lib/language.ts `resolveLanguage`). */
const UNCHOSEN = "";

/** The select's value, read back: a listed language, or none chosen. */
function chosenFrom(value: string): AppLanguage | null {
  return isAppLanguage(value) ? value : null;
}

/** "Русский (preview)": the name of a language that isn't finished yet, with the word in the current language. */
function previewNamer(intl: IntlShape): (name: string) => string {
  return (name) =>
    // i18n: A language in the Language setting that is only partly translated so far: choosing it leaves much of the app in English. {language} is that language's own name, for example “Русский”. Keep “preview” to one short word.
    intl.formatMessage({ id: "r5ceky1c", defaultMessage: "{language} (preview)" }, { language: name });
}

/**
 * "No choice" first, then each language in its own words, never translated, so
 * someone who can't read the current one still finds theirs. A language not
 * finished yet carries `preview` (in the current language) after its name.
 */
function languageChoices(unchosen: string, chosen: AppLanguage | null, preview: (name: string) => string): SelectOption[] {
  // A saved choice of the pseudo-language stays listed where it isn't offered, so the setting shows what is in use.
  const listed = languageOptions(pseudoOfferedHere() || chosen === PSEUDO_LANGUAGE);
  return [
    { value: UNCHOSEN, label: unchosen },
    ...listed.map((language) => ({ value: language, label: isPreviewLanguage(language) ? preview(LANGUAGE_NAMES[language]) : LANGUAGE_NAMES[language], lang: language })),
  ];
}

/* i18n: Heading of the section in App settings and Your account where the language of the app’s own
   screens is chosen. */
const HEADING = message({ id: "umik493o", defaultMessage: "Language" });

/** The person's own language: App settings in local mode, Your account on a hosted install. */
export function LanguageField() {
  const intl = useIntl();
  const previewName = previewNamer(intl);
  const chosen = useUi((s) => s.language);
  const showing = useSyncExternalStore(subscribeLanguage, currentLanguage);
  const words = useSyncExternalStore(subscribeLanguage, () => (chosen === null ? "ready" : languageState(chosen)));
  const installDefault = useUi((s) => s.installLanguage);
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const [mark, saved] = useSavedMark();
  const unchosen = installDefault
    ? isPreviewLanguage(installDefault)
      ? intl.formatMessage(
          /* i18n: First choice in the Language setting in Your account: the language an owner set for
             everyone who hasn't chosen, when that language is only partly translated so far.
             {language} is its own name (for example “Español”). Keep “preview” to one short word. */
          { id: "ibn984c6", defaultMessage: "This editor’s default ({language}, preview)" },
          { language: LANGUAGE_NAMES[installDefault] },
        )
      : intl.formatMessage(
          /* i18n: First choice in the Language setting in Your account: the language an owner set for
             everyone who hasn't chosen. {language} is its own name (for example “Español”). */
          { id: "dwi4ruyn", defaultMessage: "This editor’s default ({language})" },
          { language: LANGUAGE_NAMES[installDefault] },
        )
    : intl.formatMessage(
        /* i18n: First choice in the Language setting: follow the languages the browser asks for.
           {language} is the language that gives, in its own name (for example “Русский”). */
        { id: "zugev5f3", defaultMessage: "Same as my browser ({language})" },
        { language: LANGUAGE_NAMES[resolveLanguage({ own: null, installDefault: null }, navigator.languages)] },
      );
  return (
    <Field
      label={
        hosted
          ? /* i18n: Label of the Language setting in Your account on a hosted install; a language's name follows it in a list. */ intl.formatMessage({ id: "fhiwr5qk", defaultMessage: "Show the editor in" })
          : /* i18n: Label of the Language setting in App settings; a language's name follows it in a list. */ intl.formatMessage({ id: "l02b2clk", defaultMessage: "Show this app in" })
      }
      aside={
        words === "loading" ? (
          <Spinner
            // i18n: Screen reader name of the small working mark beside the Language setting while the chosen language's words load.
            label={intl.formatMessage({ id: "te6nz9bc", defaultMessage: "Loading the language" })}
          />
        ) : (
          mark
        )
      }
      hint={
        hosted
          ? /* i18n: Hint under the Language setting in Your account on a hosted install. */ intl.formatMessage({ id: "o5e0qj9i", defaultMessage: "Yours alone: everyone who uses this editor chooses their own. A site’s content keeps its own languages." })
          : /* i18n: Hint under the Language setting in App settings. */ intl.formatMessage({ id: "emdtz5sl", defaultMessage: "For this app’s screens. A site’s content keeps its own languages." })
      }
    >
      <Select
        // The choice shows while its words load; if they didn't arrive, the language showing instead, so choosing it again tries again.
        value={chosen === null ? UNCHOSEN : words === "failed" ? showing : chosen}
        aria-busy={words === "loading" || undefined}
        options={languageChoices(unchosen, chosen, previewName)}
        onChange={(value) => {
          void chooseLanguage(chosenFrom(value)).then((ok) => {
            if (ok) saved();
          });
        }}
      />
    </Field>
  );
}

/** A hosted install's default language, for everyone who hasn't chosen their own: App settings, for the people who look after them. */
export function InstallLanguageField({ settings }: { settings: Settings }) {
  const intl = useIntl();
  const previewName = previewNamer(intl);
  const [saving, setSaving] = useState(false);
  const [mark, saved] = useSavedMark();
  const current = settings.language ?? null;
  return (
    <Field
      // i18n: Label of the hosted install's default language in App settings, for owners.
      label={intl.formatMessage({ id: "lvmrdszi", defaultMessage: "Default language for this editor" })}
      aside={mark}
      /* i18n: Hint under the default language in App settings on a hosted install. Your account is
         the screen where each person sets their own. */
      hint={intl.formatMessage({
        id: "p97plfhh",
        defaultMessage: "What someone sees until they choose their own in Your account. It never changes anyone’s own choice.",
      })}
    >
      <Select
        value={current ?? UNCHOSEN}
        disabled={saving}
        options={languageChoices(/* i18n: First choice of the hosted install's default language: each person sees the language their browser asks for when it is one Galley is fully translated into, else English. */ intl.formatMessage({ id: "m00gmmry", defaultMessage: "Same as each person’s browser" }), current, previewName)}
        onChange={(value) => {
          setSaving(true);
          chooseInstallLanguage(chosenFrom(value))
            .then(saved)
            .catch((caught: unknown) =>
              notify({
                tone: "danger",
                // i18n: Toast title when saving the hosted install's default language fails.
                title: intl.formatMessage({ id: "geg3cmrv", defaultMessage: "Couldn’t change the default language" }),
                body: errorShape(caught).message,
              }),
            )
            .finally(() => setSaving(false));
        }}
      />
    </Field>
  );
}

/** The Language section: the person's own choice (App settings in local mode, Your account on a hosted install). */
export function LanguageSection() {
  const intl = useIntl();
  return (
    <Section id="language" title={intl.formatMessage(HEADING)}>
      <LanguageField />
    </Section>
  );
}

/** The Language section of a hosted install's App settings: its default. */
export function InstallLanguageSection({ settings }: { settings: Settings }) {
  const intl = useIntl();
  return (
    <Section id="language" title={intl.formatMessage(HEADING)}>
      <InstallLanguageField settings={settings} />
    </Section>
  );
}
