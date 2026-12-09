/**
 * Managed AI credits helpers for the web UI: converting USD list prices and
 * usage figures into whole Galley AI credits when `meta.ai.managed` is enabled.
 */
import { currentIntl } from "./intl";
import { useMeta } from "./stores/meta";

export const DEFAULT_CREDIT_MILLICENTS = 250;

export interface ManagedAiState {
  managed: boolean;
  creditMillicents: number;
  disabled: boolean;
  manageUrl?: string;
}

/** Reads managed AI credits metadata from `GET /api/meta`. */
export function useManagedAi(): ManagedAiState {
  const ai = useMeta((s) => s.meta?.ai);

  return {
    managed: Boolean(ai?.managed),
    creditMillicents: ai?.creditMillicents && ai.creditMillicents > 0 ? ai.creditMillicents : DEFAULT_CREDIT_MILLICENTS,
    disabled: Boolean(ai?.managed && ai?.disabled),
    ...(ai?.manageUrl ? { manageUrl: ai.manageUrl } : {}),
  };
}

/** Converts a USD amount to whole AI credits (rounded up; 0 for non-positive values). */
export function usdToCredits(usd: number, creditMillicents = DEFAULT_CREDIT_MILLICENTS): number {
  if (!Number.isFinite(usd) || usd <= 0) return 0;
  const unit = Number.isInteger(creditMillicents) && creditMillicents > 0 ? creditMillicents : DEFAULT_CREDIT_MILLICENTS;
  const millicents = Math.round(usd * 100_000);

  if (millicents <= 0) return 1;
  return Math.ceil(millicents / unit);
}

/** "42 credits", "1 credit", "1,250 credits". */
export function formatCredits(credits: number): string {
  const value = Number.isFinite(credits) ? Math.max(0, Math.round(credits)) : 0;

  return currentIntl().formatMessage(
    // i18n: An amount of Galley AI credits (what AI use costs on a managed plan), alone or inside a price line such as “12 credits per image”.
    { id: "l7qf5lrf", defaultMessage: "{count, plural, one {# credit} other {# credits}}" },
    { count: value },
  );
}

/** Formats a USD total as Galley AI credits, or "—" when unknown. */
export function formatUsdAsCredits(usd: number | null | undefined, creditMillicents = DEFAULT_CREDIT_MILLICENTS): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return "—";
  if (usd <= 0) return formatCredits(0);
  return formatCredits(usdToCredits(usd, creditMillicents));
}

/** "2–5 credits", or "3 credits" when both ends come to the same; ranges are written as each language writes them (Japanese "2〜5"). */
export function creditRange(lowUsd: number, highUsd: number, creditMillicents = DEFAULT_CREDIT_MILLICENTS): string {
  const low = usdToCredits(lowUsd, creditMillicents);
  const high = usdToCredits(highUsd, creditMillicents);

  if (low === high) return formatCredits(low);
  return currentIntl().formatMessage(
    // i18n: A range of Galley AI credits, such as “2–5 credits”, in the video generator's cost line or beside a model's price. {low} is the lower number; {high} the higher, which the word agrees with (English says credits for every range).
    { id: "lzwmn6vl", defaultMessage: "{low, number}–{high, plural, one {# credits} other {# credits}}" },
    { low, high },
  );
}

/** What a provider's price line is per, as its English says it, and the choice the message makes for each. */
const PER: ReadonlyMap<string, string> = new Map([["image", "image"], ["megapixel", "megapixel"], ["second", "second"], ["video", "video"], ["clip", "clip"], ["million output tokens", "tokens"]]);

/**
 * Converts a dollar price string into credit equivalents:
 *   "$3"                     → "1,200 credits"
 *   "$0.03 per megapixel"    → "12 credits per megapixel"
 *   "$0.03–$0.08 per second" → "12–32 credits per second"
 *   "$0.04 per image"        → "16 credits per image" ("16 кредитов за изображение")
 * A line in another shape has its dollar figure replaced and the rest left in the provider's words; one with no
 * dollar figure is returned unchanged.
 */
// i18n-server-text: reads the provider's English price line ("$0.03–$0.08 per second"): dollars, a dash and "per <unit>".
export function formatPriceStringAsCredits(priceText: string, creditMillicents = DEFAULT_CREDIT_MILLICENTS): string {
  if (!priceText) return priceText;
  const line = /^\$\s?(\d+(?:\.\d+)?)(?:\s*[–—-]\s*\$\s?(\d+(?:\.\d+)?))?(?:\s+per\s+(.+?))?\s*$/.exec(priceText.trim());
  const unit = line ? (line[3] === undefined ? "none" : PER.get(line[3])) : undefined;

  if (line && unit) {
    const amount = creditRange(Number(line[1]), Number(line[2] ?? line[1]), creditMillicents);

    return currentIntl().formatMessage(
      /* i18n: A model's price in Galley AI credits, in the video generator's cost line and its model menu. {amount} is a number of
         credits or a range (“16 credits”, “12–32 credits”); {unit} is what the price is for. */
      {
        id: "ym9kqll8",
        defaultMessage:
          "{unit, select, image {{amount} per image} megapixel {{amount} per megapixel} second {{amount} per second} video {{amount} per video} clip {{amount} per clip} tokens {{amount} per million output tokens} other {{amount}}}",
      },
      { amount, unit },
    );
  }
  const rangePattern = /\$\s?(\d+(?:\.\d+)?)\s*[–—-]\s*\$\s?(\d+(?:\.\d+)?)/;
  const rangeMatch = rangePattern.exec(priceText);

  if (rangeMatch) return priceText.replace(rangePattern, creditRange(Number(rangeMatch[1]), Number(rangeMatch[2]), creditMillicents));
  const singlePattern = /\$\s?(\d+(?:\.\d+)?)/;
  const singleMatch = singlePattern.exec(priceText);

  if (singleMatch) return priceText.replace(singlePattern, formatCredits(usdToCredits(Number(singleMatch[1]), creditMillicents)));
  return priceText;
}
