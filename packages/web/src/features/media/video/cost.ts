/**
 * What a video will cost, said before it is started. Providers publish
 * prices as plain lines ("$0.03–$0.08 per second", "$0.084 per second",
 * "$0.40 per video"); the line here multiplies by the chosen length and
 * names who charges. Nothing is guessed: no published price, no number.
 */
import type { ImageProviderInfo, VideoProviderInfo } from "@galley/core/types";
import { formatCredits, formatPriceStringAsCredits, usdToCredits } from "@/lib/credits";
import { money } from "@/lib/format";
import { currentIntl } from "@/lib/intl";

export type VideoModel = VideoProviderInfo["models"][number];

/** The media library keeps MP4 videos up to this size (the engine's limit, workspace/media.ts). */
export const VIDEO_SIZE_LIMIT = 25 * 1024 * 1024;

/** How long the engine keeps a made video before it is thrown away unsaved. */
export const CANDIDATE_HOURS = 2;

export interface ParsedPrice {
  low: number;
  high: number;
  unit: "second" | "video" | null;
}

/** "$0.03–$0.08 per second" → 0.03, 0.08, per second. A line it can't read is null. */
// i18n-server-text: reads the provider's English price line ("$0.03–$0.08 per second"): dollars and "per second" / "per video".
export function parsePrice(price: string | undefined): ParsedPrice | null {
  if (!price) return null;
  const amounts = [...price.matchAll(/\$\s?(\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]));
  if (amounts.length === 0 || amounts.some((value) => !Number.isFinite(value))) return null;
  const unit = /per\s+(video\s+)?second|\/\s?s(ec)?\b/i.test(price) ? "second" : /per\s+(video|clip|generation)\b/i.test(price) ? "video" : null;
  return { low: Math.min(...amounts), high: Math.max(...amounts), unit };
}

/** "$0.40"; "under $0.01" for an amount that rounds to nothing. */
function dollars(value: number): string {
  if (value > 0 && value < 0.01) return /* i18n: Part of the cost line in the video generator: a price below one cent. {amount} is “$0.01” in the app's money format. */ currentIntl().formatMessage({ id: "byfeldv0", defaultMessage: "under {amount}" }, { amount: money(0.01) });
  return money(value);
}

function range(low: number, high: number): string {
  if (Math.abs(high - low) < 0.005) return dollars(low);
  return `${dollars(low)}–${dollars(high)}`;
}

function creditRange(lowUsd: number, highUsd: number, creditMillicents: number): string {
  const low = usdToCredits(lowUsd, creditMillicents);
  const high = usdToCredits(highUsd, creditMillicents);

  if (low === high) return formatCredits(low);
  return currentIntl().formatMessage(
    // i18n: Part of the cost line in the video generator: a range of Galley AI credits, such as “2–5 credits”. {low} is the lower number; {high} the higher, which the word agrees with (English says credits for every range).
    { id: "lzwmn6vl", defaultMessage: "{low, number}–{high, plural, one {# credits} other {# credits}}" },
    { low, high },
  );
}

/**
 * The one line under the form: "About $0.40 for 5 seconds — charged by
 * OpenRouter" (or in credits when `creditMillicents` is provided).
 */
export function costLine(model: VideoModel | undefined, seconds: number | undefined, provider: string, creditMillicents?: number): string {
  const intl = currentIntl();
  const parsed = parsePrice(model?.price);

  if (creditMillicents !== undefined) {
    if (!model || !parsed) return /* i18n: The cost line in the video generator on a Galley Cloud site, when the model has no published price. */ intl.formatMessage({ id: "m04kwuw9", defaultMessage: "Drawn from your Galley AI credits when the video is made." });
    const ranged = usdToCredits(parsed.high, creditMillicents) > usdToCredits(parsed.low, creditMillicents);
    const depends = ranged && (model.resolutions?.length ?? 0) > 1 ? "resolution" : "other";

    if (parsed.unit === "second") {
      if (!seconds) {
        return intl.formatMessage(
          /* i18n: The cost line in the video generator on a Galley Cloud site, for a model priced by the second that picks its own length.
             {amount} is a number of credits or a range (“60–160 credits”); {depends} is resolution when the price depends on it. */
          { id: "sx2fdeq7", defaultMessage: "About {amount} a second{depends, select, resolution {, depending on the resolution} other {}}; this model chooses the length — from your Galley AI credits" },
          { amount: creditRange(parsed.low, parsed.high, creditMillicents), depends },
        );
      }
      return intl.formatMessage(
        /* i18n: The cost line in the video generator on a Galley Cloud site. {amount} is a number of credits or a range
           (“60–160 credits”); {seconds} is the video's length; {depends} is resolution when the price depends on it. */
        { id: "u7feturf", defaultMessage: "About {amount} for {seconds, plural, one {# second} other {# seconds}}{depends, select, resolution {, depending on the resolution} other {}} — from your Galley AI credits" },
        { amount: creditRange(parsed.low * seconds, parsed.high * seconds, creditMillicents), seconds, depends },
      );
    }
    if (parsed.unit === "video") {
      return intl.formatMessage(
        /* i18n: The cost line in the video generator on a Galley Cloud site, for a model priced by the video. {amount} is a number
           of credits or a range (“60–160 credits”); {depends} is resolution when the price depends on it. */
        { id: "kw7ox8gd", defaultMessage: "About {amount} for this video{depends, select, resolution {, depending on the resolution} other {}} — from your Galley AI credits" },
        { amount: creditRange(parsed.low, parsed.high, creditMillicents), depends },
      );
    }
    return intl.formatMessage(
      // i18n: The cost line in the video generator on a Galley Cloud site. {amount} is the model's price in credits, such as “16 credits per image”.
      { id: "bxa9ozqi", defaultMessage: "About {amount} — from your Galley AI credits" },
      { amount: formatPriceStringAsCredits(model.price ?? "", creditMillicents) },
    );
  }
  if (!model || !parsed) {
    return intl.formatMessage(
      // i18n: The cost line in the video generator when the model has no published price. {provider} is the service's name, such as OpenRouter.
      { id: "y8ppshew", defaultMessage: "{provider} doesn’t publish a price for this model. It’s charged to your {provider} account when the video is made." },
      { provider },
    );
  }
  const ranged = parsed.high - parsed.low >= 0.005;
  const depends = ranged && (model.resolutions?.length ?? 0) > 1 ? "resolution" : "other";
  if (parsed.unit === "second") {
    if (!seconds) {
      return intl.formatMessage(
        /* i18n: The cost line in the video generator, for a model priced by the second that picks its own length. {amount} is a
           price or a range (“$0.03–$0.08”); {depends} is resolution when the price depends on it; {provider} is the service's name. */
        { id: "exnsrt06", defaultMessage: "About {amount} a second{depends, select, resolution {, depending on the resolution} other {}}; this model chooses the length — charged by {provider}" },
        { amount: range(parsed.low, parsed.high), depends, provider },
      );
    }
    return intl.formatMessage(
      /* i18n: The cost line in the video generator. {amount} is a price or a range (“$0.18–$0.48”); {seconds} is the video's length;
         {depends} is resolution when the price depends on it; {provider} is the service's name, such as OpenRouter. */
      { id: "x59se245", defaultMessage: "About {amount} for {seconds, plural, one {# second} other {# seconds}}{depends, select, resolution {, depending on the resolution} other {}} — charged by {provider}" },
      { amount: range(parsed.low * seconds, parsed.high * seconds), seconds, depends, provider },
    );
  }
  if (parsed.unit === "video") {
    return intl.formatMessage(
      /* i18n: The cost line in the video generator, for a model priced by the video. {amount} is a price or a range (“$0.18–$0.48”);
         {depends} is resolution when the price depends on it; {provider} is the service's name, such as OpenRouter. */
      { id: "fs66wq0u", defaultMessage: "About {amount} for this video{depends, select, resolution {, depending on the resolution} other {}} — charged by {provider}" },
      { amount: range(parsed.low, parsed.high), depends, provider },
    );
  }
  return intl.formatMessage(
    // i18n: The cost line in the video generator. {provider} is the service's name; {price} is its price for the model, in its own words (“$0.50 per clip”).
    { id: "mrwqmzjv", defaultMessage: "{provider} lists this model at {price} — charged by {provider}" },
    { provider, price: model.price },
  );
}

/** The length to start with: 5 seconds where the model offers it, else its shortest. */
export function defaultDuration(model: VideoModel | undefined): number | undefined {
  const durations = model?.durations ?? [];
  if (durations.length === 0) return undefined;
  return durations.includes(5) ? 5 : Math.min(...durations);
}

/** A model's option list kept only when it offers a choice the person can make. */
export function choices<T>(list: readonly T[] | undefined): T[] {
  return list && list.length > 0 ? [...list] : [];
}

/** One line about a model under its picker: lengths, resolutions, first frame, sound. The price is in the option itself. */
export function modelFacts(model: VideoModel): string {
  const intl = currentIntl();
  const parts: string[] = [];
  if (model.durations?.length) parts.push(/* i18n: Part of the line under the video model menu: the lengths the model makes. {lengths} is a comma list of numbers of seconds (“4, 6, 8”). Short. */ intl.formatMessage({ id: "pm4tbw5j", defaultMessage: "{lengths} s" }, { lengths: intl.formatList(model.durations.map((seconds) => intl.formatNumber(seconds)), { style: "narrow" }) }));
  if (model.resolutions?.length) parts.push(model.resolutions.join(" / "));
  if (model.supportsFirstFrame) parts.push(/* i18n: Part of the line under the video model menu: the model can begin the video on a chosen picture. Short. */ intl.formatMessage({ id: "k3zsxnop", defaultMessage: "can start from a picture" }));
  if (model.audio) parts.push(/* i18n: Part of the line under the video model menu: the model adds sound. Short. */ intl.formatMessage({ id: "pr0na85m", defaultMessage: "with sound" }));
  return parts.join(" · ");
}

/** The same line for an image model (App settings and the image dialog): what it can do; its price is in the option. A model's own `supports…` wins over its provider's. */
export function imageModelFacts(provider: Pick<ImageProviderInfo, "supportsReferences" | "supportsTransparency">, model: ImageProviderInfo["models"][number] | undefined): string {
  if (!model) return "";
  const intl = currentIntl();
  const parts: string[] = [];
  if (model.supportsReferences ?? provider.supportsReferences) parts.push(/* i18n: Part of the line under an image model menu: the model can work from pictures given to it. Short. */ intl.formatMessage({ id: "se8420k8", defaultMessage: "takes reference pictures" }));
  if (model.supportsTransparency ?? provider.supportsTransparency) parts.push(/* i18n: Part of the line under an image model menu: the model can make pictures with see-through backgrounds. Short. */ intl.formatMessage({ id: "dkwal3bs", defaultMessage: "transparent backgrounds" }));
  return parts.join(" · ");
}

/** "FLUX.2 Pro — $0.03 per megapixel" (or in credits when `creditMillicents` is provided). */
export function modelOptionLabel(model: { label: string; price?: string }, creditMillicents?: number): string {
  if (!model.price) return model.label;
  const price = creditMillicents !== undefined ? formatPriceStringAsCredits(model.price, creditMillicents) : model.price;

  return `${model.label} — ${price}`;
}
