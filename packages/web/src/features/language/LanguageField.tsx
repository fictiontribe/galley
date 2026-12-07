/**
 * The Language setting: which language the app's own screens are in. App
 * settings has it in local mode (the computer's one setting); Your account
 * has it for everyone on a hosted install (each person's own). Not a site's
 * content languages: those are features/i18n.
 */
import { useIntl } from "react-intl";
import { chooseLanguage, pseudoOfferedHere } from "@/app/language";
import { LANGUAGE_NAMES, PSEUDO_LANGUAGE, isAppLanguage, languageOptions, resolveLanguage, type AppLanguage } from "@/lib/language";
import { useMeta } from "@/lib/stores/meta";
import { useUi } from "@/lib/stores/ui";
import { Field, Select, type SelectOption } from "@/ui";
import { Section } from "@/features/accounts/parts";
import { useSavedMark } from "@/screens/settings/SavedMark";

/** The select's value for "no choice": the browser's languages decide. */
const BROWSERS = "";

/** The select's value, read back: a listed language, or none chosen. */
function chosenFrom(value: string): AppLanguage | null {
  return isAppLanguage(value) ? value : null;
}

export function LanguageField() {
  const intl = useIntl();
  const chosen = useUi((s) => s.language);
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const [mark, saved] = useSavedMark();
  const browsers = resolveLanguage(null, navigator.languages);
  // A saved choice of the pseudo-language stays listed where it isn't offered, so the setting shows what is in use.
  const listed = languageOptions(pseudoOfferedHere() || chosen === PSEUDO_LANGUAGE);
  const options: SelectOption[] = [
    {
      value: BROWSERS,
      label: intl.formatMessage(
        { defaultMessage: "Same as my browser ({language})", description: "First choice in the Language setting: follow the languages the browser asks for. {language} is the language that gives, in its own name (for example “Русский”)." },
        { language: LANGUAGE_NAMES[browsers] },
      ),
    },
    // Each language in its own words, never translated: someone who can't read the current one still finds theirs.
    ...listed.map((language) => ({ value: language, label: LANGUAGE_NAMES[language], lang: language })),
  ];
  return (
    <Field
      label={
        hosted
          ? intl.formatMessage({ defaultMessage: "Show the editor in", description: "Label of the Language setting in Your account on a hosted install; a language's name follows it in a list." })
          : intl.formatMessage({ defaultMessage: "Show this app in", description: "Label of the Language setting in App settings; a language's name follows it in a list." })
      }
      aside={mark}
      hint={
        hosted
          ? intl.formatMessage({ defaultMessage: "Yours alone: everyone who uses this editor chooses their own. A site’s content keeps its own languages.", description: "Hint under the Language setting in Your account on a hosted install." })
          : intl.formatMessage({ defaultMessage: "For this app’s screens. A site’s content keeps its own languages.", description: "Hint under the Language setting in App settings." })
      }
    >
      <Select
        value={chosen ?? BROWSERS}
        options={options}
        onChange={(value) => {
          void chooseLanguage(chosenFrom(value)).then((ok) => {
            if (ok) saved();
          });
        }}
      />
    </Field>
  );
}

/** The Language section of App settings (local mode) and Your account (a hosted install). */
export function LanguageSection() {
  const intl = useIntl();
  return (
    <Section id="language" title={intl.formatMessage({ defaultMessage: "Language", description: "Heading of the section in App settings and Your account where the person chooses the language of the app’s own screens." })}>
      <LanguageField />
    </Section>
  );
}
