import type { FormDefinition } from "../kit";
import type { I18nConfig, I18nManifest } from "../i18n/index";

type AstroComponent<P> = (props: P) => any;

export interface FormProps {
  /** The form's id: its file name in the forms collection. */
  id?: string;
  /** A definition to render instead of looking one up. */
  definition?: FormDefinition;
  collection?: string;
  endpoint?: string;
  class?: string;
  submitClass?: string;
  backClass?: string;
  headingLevel?: number;
  unstyled?: boolean;
}

export interface LocaleHeadProps {
  site?: string | URL;
  pathname?: string;
  currentLocale?: string;
  config?: I18nConfig | null;
  manifest?: I18nManifest | null;
  root?: string;
}

export interface LanguageSelectorProps {
  label?: string;
  fallback?: "home" | "hide";
  showCode?: boolean;
  class?: string;
  unstyled?: boolean;
  pathname?: string;
  currentLocale?: string;
  config?: I18nConfig | null;
  manifest?: I18nManifest | null;
  root?: string;
}

/** The props of <Variants>, from `@galleycms/astro/variants`. */
export interface VariantsProps {
  /** The section as the loop has it, with `_key` and `_variants`. */
  section: Record<string, unknown>;
  /** The component that renders the section, and each version. */
  component: AstroComponent<any>;
  /**
   * The component draws a form that the section's data doesn't name, so the
   * forms script follows the section's versions. A section whose data holds a
   * reference into the forms collection gets it without this.
   */
  forms?: boolean;
  /** Every other prop the loop gives the section (index, level, block), handed to the section and each version unchanged. */
  [prop: string]: unknown;
}

export declare const Form: AstroComponent<FormProps>;
export declare const Scripts: AstroComponent<{ placement?: "head" | "body-start" | "body-end" }>;
export declare const ConsentBanner: AstroComponent<Record<string, never>>;
export declare const LanguageSelector: AstroComponent<LanguageSelectorProps>;
export declare const LocaleHead: AstroComponent<LocaleHeadProps>;
