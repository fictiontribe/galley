/**
 * The Publish dialog's small print about who a version is recorded as:
 * which setting chose the name, and where to change it.
 */
import type { GitStatus } from "@galley/core/types";
import { placeWords } from "@/lib/where";

export interface AuthorLine {
  /** "Recorded as Ana Ruiz (ana@example.com), from this site’s own author." */
  text: string;
  /** Where to change it, as a link — or null when it is set outside the app. */
  change: { label: string; to: string } | null;
  /** When the setting lives outside the app, who changes it. */
  note?: string;
}

/** `hosted`: a hosted install has one site, so its author is always changed in App settings › You. */
export function authorLine(author: NonNullable<GitStatus["author"]>, siteId: string, hosted = false): AuthorLine {
  // The placeholder's address (site-editor@localhost) names nobody: leave it out.
  const who = author.from === "default" ? `Recorded as ${author.name}` : `Recorded as ${author.name} (${author.email})`;
  const app = { label: "App settings › You", to: "/settings#you" };
  const site = hosted ? app : { label: "Site settings › Connections", to: `/sites/${siteId}/settings#connections` };
  if (hosted && (author.from === "site" || author.from === "app")) return { text: `${who}, this editor’s publishing name.`, change: app };
  // A hosted install with accounts: whoever publishes, under their own name.
  if (author.from === "account") return { text: `${who}, from your account.`, change: { label: "Your account", to: "/account" } };
  switch (author.from) {
    case "site":
      return { text: `${who}, this site’s own author.`, change: site };
    case "repository":
      return { text: `${who}, from the site’s own version settings.`, change: site, note: "A developer can change those, or set this site’s own author in" };
    case "app":
      return { text: `${who}, from your app settings.`, change: app };
    case "machine":
      return { text: `${who}, from ${placeWords(hosted).machines} settings.`, change: app, note: "To use another name, set it in" };
    default:
      return { text: `${who}.`, change: { label: "App settings", to: app.to }, note: "Set your name in" };
  }
}
