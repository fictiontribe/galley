/**
 * Managed AI credits helpers for the web UI: converting USD list prices and
 * usage figures into whole Galley AI credits when `meta.ai.managed` is enabled.
 */
import type { ModelListPrice } from "@galley/core/types";
import { pricePerUnit, VIDEO_UNIT_NAME } from "./format";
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

/** A model's list price in Galley AI credits: "16 credits per image", "12–32 credits per second". */
export function listPriceInCredits(price: ModelListPrice, creditMillicents = DEFAULT_CREDIT_MILLICENTS): string {
  return pricePerUnit(creditRange(price.low, price.high, creditMillicents), price);
}

/** What a plugin's own price line is per, as its English says it. */
const PER: ReadonlyMap<string, ModelListPrice["per"]> = new Map([["image", "image"], ["megapixel", "megapixel"], ["request", "request"], ["second", "second"], ["video second", "second"], ["video", "video"], ["million output tokens", "million-output-tokens"]]);

/** A line that is only a price and what it is for: "$3", "$0.03–$0.08 per second", "$0.50 (per clip 720p)". */
const WHOLE_LINE = /^\$\s?\d+(?:\.\d+)?(?:\s*[–—-]\s*\$\s?\d+(?:\.\d+)?)?(?:\s+per\s+(.+?)|\s*\(per\s+([^)]+)\))?$/i;

/** A model's price only in its plugin's own words (no `listPrice`: a plugin on an older kit), read. */
export interface PriceLine {
  /** The least and the most of its dollar figures. */
  low: number;
  high: number;
  /** What the price is for, when its words say it in a way the app knows ("per second", "/s", "per clip 720p"). */
  unit: Pick<ModelListPrice, "per" | "perLabel"> | null;
  /** The line is only the price and what it is for, so the app can say all of it in its own words. */
  whole: boolean;
}

function unitNamed(words: string): Pick<ModelListPrice, "per" | "perLabel"> | null {
  const per = PER.get(words.toLowerCase());
  if (per) return { per };
  const label = `per ${words}`;
  return VIDEO_UNIT_NAME.test(label) ? { per: "video", perLabel: label } : null;
}

/**
 * A plugin's own price line, read as it always was: its dollar figures and what they are for. A line that is only that
 * ("$0.03–$0.08 per second") is whole, so the app can say it in its own words; in one with more words ("$0.03/s at
 * 720p") only whether it is by the second or by the video is read. Null for a line with no dollar figure.
 */
export function readPriceLine(text: string | undefined): PriceLine | null {
  if (!text) return null;
  const figures = [...text.matchAll(/\$\s?(\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]));
  if (figures.length === 0) return null;
  const range = { low: Math.min(...figures), high: Math.max(...figures) };
  const line = WHOLE_LINE.exec(text.trim());
  const words = line?.[1] ?? line?.[2];
  const unit = words === undefined ? null : unitNamed(words);
  if (line && (words === undefined || unit)) return { ...range, unit, whole: true };
  const per = /per\s+(video\s+)?second|\/\s?s(ec)?\b/i.test(text) ? "second" : /per\s+(video|clip|generation)\b/i.test(text) ? "video" : null;
  return { ...range, unit: per ? { per } : null, whole: false };
}

/**
 * A model's price only in its plugin's own words, in credits:
 *   "$3"                     → "1,200 credits"
 *   "$0.03 per megapixel"    → "12 credits per megapixel"
 *   "$0.03–$0.08 per second" → "12–32 credits per second"
 * A line in another shape has its dollar figure replaced and the rest left in the plugin's words; one with no
 * dollar figure is returned unchanged.
 */
export function formatPriceStringAsCredits(priceText: string, creditMillicents = DEFAULT_CREDIT_MILLICENTS): string {
  const line = readPriceLine(priceText);

  if (!line) return priceText;
  if (line.whole) return line.unit ? listPriceInCredits({ low: line.low, high: line.high, ...line.unit }, creditMillicents) : creditRange(line.low, line.high, creditMillicents);
  const rangePattern = /\$\s?(\d+(?:\.\d+)?)\s*[–—-]\s*\$\s?(\d+(?:\.\d+)?)/;
  const rangeMatch = rangePattern.exec(priceText);

  if (rangeMatch) return priceText.replace(rangePattern, creditRange(Number(rangeMatch[1]), Number(rangeMatch[2]), creditMillicents));
  const singlePattern = /\$\s?(\d+(?:\.\d+)?)/;
  const singleMatch = singlePattern.exec(priceText);

  if (singleMatch) return priceText.replace(singlePattern, formatCredits(usdToCredits(Number(singleMatch[1]), creditMillicents)));
  return priceText;
}
