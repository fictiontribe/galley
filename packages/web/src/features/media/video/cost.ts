/**
 * What a video will cost, said before it is started. A provider gives a
 * model's list price as numbers (0.03 to 0.08 dollars per second), or only as
 * its own line ("$0.03–$0.08 per second"); the line here multiplies by the
 * chosen length and names who charges. Nothing is guessed: no published
 * price, no number.
 */
import type { ImageProviderInfo, ModelListPrice, VideoProviderInfo } from "@galley/core/types";
import { creditRange, formatPriceStringAsCredits, listPriceInCredits, readPriceLine, usdToCredits } from "@/lib/credits";
import { commaList, money, pricePerUnit, unitPrice } from "@/lib/format";
import { currentIntl } from "@/lib/intl";

export type VideoModel = VideoProviderInfo["models"][number];

/** The media library keeps MP4 videos up to this size (the engine's limit, workspace/media.ts). */
export const VIDEO_SIZE_LIMIT = 25 * 1024 * 1024;

/** How long the engine keeps a made video before it is thrown away unsaved. */
export const CANDIDATE_HOURS = 2;

/** A model's list price as the cost line multiplies it: by the second, by the video, or neither. */
interface Priced {
  low: number;
  high: number;
  unit: "second" | "video" | null;
}

/**
 * The model's list price; without one, its plugin's own line ("$0.03–$0.08 per second", from a plugin on an older kit),
 * read as it always was. That line is the plugin's text, not the app's: a line with no dollar figure is null.
 */
function priced(model: Pick<VideoModel, "price" | "listPrice"> | undefined): Priced | null {
  const list = model?.listPrice;
  const line = list ? { ...list, unit: { per: list.per } } : readPriceLine(model?.price);
  if (!line) return null;
  const per = line.unit?.per;
  return { low: line.low, high: line.high, unit: per === "second" || per === "video" ? per : null };
}

function span(low: string, high: string): string {
  return currentIntl().formatMessage(
    // i18n: Part of the cost line in the video generator, and of a model's price in the model menus: a range of prices, such as “$0.03–$0.08”. {low} and {high} are prices in US dollars. Write the range as your language does (Japanese uses 〜).
    { id: "u0ivgf4x", defaultMessage: "{low}–{high}" },
    { low, high },
  );
}

/**
 * A cost for the cost line's messages to say: about "$0.40" or "$0.18–$0.48"; under "$0.01" when even the most it may
 * cost rounds to nothing; up to about "$0.48" when only the least does.
 */
function estimate(low: number, high: number): { amount: string; bound: "under" | "most" | "about" } {
  const belowACent = (value: number) => value > 0 && value < 0.01;
  if (belowACent(high)) return { amount: money(0.01), bound: "under" };
  if (belowACent(low)) return { amount: money(high), bound: "most" };
  return { amount: Math.abs(high - low) < 0.005 ? money(low) : span(money(low), money(high)), bound: "about" };
}

function figures(low: number, high: number): string {
  return low === high ? unitPrice(low) : span(unitPrice(low), unitPrice(high));
}

/** A model's list price in dollars: "$0.04 per image", "$0.03–$0.08 per second". */
export function listPriceInDollars(price: ModelListPrice): string {
  return pricePerUnit(figures(price.low, price.high), price);
}

/** A plugin's own price line in dollars, in the app's words when it can read all of it ("$0.5 per image" → "$0.50 per image"), else as the plugin wrote it. */
function lineInDollars(text: string): string {
  const line = readPriceLine(text);
  if (!line?.whole) return text;
  return line.unit ? listPriceInDollars({ low: line.low, high: line.high, ...line.unit }) : figures(line.low, line.high);
}

/**
 * The one line under the form: "About $0.40 for 5 seconds — charged by
 * OpenRouter" (or in credits when `creditMillicents` is provided).
 */
export function costLine(model: VideoModel | undefined, seconds: number | undefined, provider: string, creditMillicents?: number): string {
  const intl = currentIntl();
  const parsed = priced(model);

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
      { amount: model.listPrice ? listPriceInCredits(model.listPrice, creditMillicents) : formatPriceStringAsCredits(model.price ?? "", creditMillicents) },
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
        /* i18n: The cost line in the video generator, for a model priced by the second that picks its own length. {bound} is
           under when even the most it costs is below one cent ({amount} is then “$0.01”), most when only the least is ({amount}
           is then the most), else about ({amount} is a price or a range, “$0.03–$0.08”); {depends} is resolution when the price
           depends on it; {provider} is the service's name. */
        { id: "exnsrt06", defaultMessage: "{bound, select, under {Under {amount}} most {Up to about {amount}} other {About {amount}}} a second{depends, select, resolution {, depending on the resolution} other {}}; this model chooses the length — charged by {provider}" },
        { ...estimate(parsed.low, parsed.high), depends, provider },
      );
    }
    return intl.formatMessage(
      /* i18n: The cost line in the video generator. {bound} is under when even the most it costs is below one cent ({amount} is
         then “$0.01”), most when only the least is ({amount} is then the most), else about ({amount} is a price or a range,
         “$0.18–$0.48”); {seconds} is the video's length; {depends} is resolution when the price depends on it; {provider} is the
         service's name, such as OpenRouter. */
      { id: "x59se245", defaultMessage: "{bound, select, under {Under {amount}} most {Up to about {amount}} other {About {amount}}} for {seconds, plural, one {# second} other {# seconds}}{depends, select, resolution {, depending on the resolution} other {}} — charged by {provider}" },
      { ...estimate(parsed.low * seconds, parsed.high * seconds), seconds, depends, provider },
    );
  }
  if (parsed.unit === "video") {
    return intl.formatMessage(
      /* i18n: The cost line in the video generator, for a model priced by the video. {bound} is under when even the most it
         costs is below one cent ({amount} is then “$0.01”), most when only the least is ({amount} is then the most), else about
         ({amount} is a price or a range, “$0.18–$0.48”); {depends} is resolution when the price depends on it; {provider} is the
         service's name, such as OpenRouter. */
      { id: "fs66wq0u", defaultMessage: "{bound, select, under {Under {amount}} most {Up to about {amount}} other {About {amount}}} for this video{depends, select, resolution {, depending on the resolution} other {}} — charged by {provider}" },
      { ...estimate(parsed.low, parsed.high), depends, provider },
    );
  }
  return intl.formatMessage(
    /* i18n: The cost line in the video generator. {provider} is the service's name; {price} is its price for the model, such
       as “$0.04 per image”, or in the service's own English words when the app can't say them (“$0.50 (generate)”). */
    { id: "mrwqmzjv", defaultMessage: "{provider} lists this model at {price} — charged by {provider}" },
    { provider, price: model.listPrice ? listPriceInDollars(model.listPrice) : lineInDollars(model.price ?? "") },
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
  if (model.durations?.length) parts.push(/* i18n: Part of the line under the video model menu: the lengths the model makes. {lengths} is a comma list of numbers of seconds (“4, 6, 8”). Short. */ intl.formatMessage({ id: "pm4tbw5j", defaultMessage: "{lengths} s" }, { lengths: commaList(model.durations.map((seconds) => intl.formatNumber(seconds))) }));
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

/**
 * "FLUX.2 Pro — $0.03 per megapixel" (or in credits when `creditMillicents` is provided). A price only in the
 * plugin's own words is said in the app's words when it can be read, else shown as written, its dollar figure in credits.
 */
export function modelOptionLabel(model: { label: string; price?: string; listPrice?: ModelListPrice }, creditMillicents?: number): string {
  if (model.listPrice) return `${model.label} — ${creditMillicents !== undefined ? listPriceInCredits(model.listPrice, creditMillicents) : listPriceInDollars(model.listPrice)}`;
  if (!model.price) return model.label;
  return `${model.label} — ${creditMillicents !== undefined ? formatPriceStringAsCredits(model.price, creditMillicents) : lineInDollars(model.price)}`;
}
