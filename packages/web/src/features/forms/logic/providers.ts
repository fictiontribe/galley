/**
 * Form providers from the catalogue, named for this app's screens. The
 * built-in inbox is called by what it is ("Inbox"), never by the product's
 * name, so a white-labelled app reads right.
 */
import type { FormProviderInfo } from "@galley/core/kit";
import { FORM_PROVIDERS } from "@galley/core/kit-catalog";
import { pluginFormProvider } from "@/features/plugins/catalog";
import { spokenFormProvider } from "@/features/plugins/kitWords";
import { currentIntl } from "@/lib/intl";

/** The built-in catalogue first, in the app's language; then a destination a plugin active for the site adds (from the last catalogue read). */
export function providerInfo(id: string): FormProviderInfo | null {
  const builtIn = FORM_PROVIDERS.find((provider) => provider.id === id);
  return builtIn ? spokenFormProvider(builtIn) : pluginFormProvider(id);
}

export function providerName(id: string): string {
  if (id === "galley") {
    // i18n: Forms: the built-in destination that keeps submissions in the app's Inbox, named on its card, the form list and the Test run. Short.
    return currentIntl().formatMessage({ id: "hfloieyq", defaultMessage: "Inbox" });
  }
  return providerInfo(id)?.name ?? id;
}
