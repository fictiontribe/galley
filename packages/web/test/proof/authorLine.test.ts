import { describe, expect, it } from "vitest";
import { CHANGE_IT_IN, authorLine, type AuthorLine } from "../../src/features/proof/authorLine";
import { currentIntl } from "../../src/lib/intl";

/** The small print as the Publish dialog shows it: the sentence, then the one that holds the link. */
function said(line: AuthorLine): string {
  return line.change ? `${line.text} ${currentIntl().formatMessage(line.note ?? CHANGE_IT_IN, { link: line.change.label })}` : line.text;
}

const who = { name: "Ana Ruiz", email: "ana@example.com" };

describe("who a version is recorded as, in the Publish dialog", () => {
  it("names the setting that chose the author, and where to change it", () => {
    expect(authorLine({ ...who, from: "site" }, "s1")).toMatchObject({ text: "Recorded as Ana Ruiz (ana@example.com), this site’s own author.", change: { label: "Site settings › Connections", to: "/sites/s1/settings#connections" } });
    expect(authorLine({ ...who, from: "repository" }, "s1").text).toContain("from the site’s own version settings");
    expect(authorLine({ ...who, from: "app" }, "s1").change).toEqual({ label: "App settings › You", to: "/settings#you" });
    expect(authorLine({ ...who, from: "machine" }, "s1")).toMatchObject({ note: { defaultMessage: "To use another name, set it in {link}." }, change: { label: "App settings › You" } });
    expect(authorLine({ name: "Site editor", email: "site-editor@localhost", from: "default" }, "s1")).toEqual({ text: "Recorded as Site editor.", note: expect.objectContaining({ defaultMessage: "Set your name in {link}." }), change: { label: "App settings", to: "/settings#you" } });
  });

  it("says when the site's own author stands for everyone, and that the person is still named", () => {
    expect(authorLine({ name: "Site team", email: "team@example.com", from: "site", person: "Ana Ruiz" }, "s1", true)).toEqual({
      text: "Recorded as Site team (team@example.com), this site’s own author. Version history shows your name, Ana Ruiz.",
      change: null,
    });
  });

  it("says the whole small print, note and link included", () => {
    expect(said(authorLine({ ...who, from: "machine" }, "s1"))).toBe("Recorded as Ana Ruiz (ana@example.com), from this computer’s settings. To use another name, set it in App settings › You.");
    expect(said(authorLine({ ...who, from: "machine" }, "s1", true))).toBe("Recorded as Ana Ruiz (ana@example.com), from the server’s settings. To use another name, set it in App settings › You.");
    expect(said(authorLine({ ...who, from: "repository" }, "s1"))).toBe(
      "Recorded as Ana Ruiz (ana@example.com), from the site’s own version settings. A developer can change those, or set this site’s own author in Site settings › Connections.",
    );
    expect(said(authorLine({ ...who, from: "repository" }, "s1", true))).toBe(
      "Recorded as Ana Ruiz (ana@example.com), from the site’s own version settings. A developer can change those, or set this site’s own author in App settings › You.",
    );
    expect(said(authorLine({ name: "Site editor", email: "site-editor@localhost", from: "default" }, "s1"))).toBe("Recorded as Site editor. Set your name in App settings.");
    expect(said(authorLine({ ...who, from: "site" }, "s1"))).toBe("Recorded as Ana Ruiz (ana@example.com), this site’s own author. Change it in Site settings › Connections.");
    expect(said(authorLine({ ...who, from: "account" }, "s1", true))).toBe("Recorded as Ana Ruiz (ana@example.com), from your account. Change it in Your account.");
  });

  it("on a hosted install with accounts, names the signed-in person's own account", () => {
    expect(authorLine({ ...who, from: "account" }, "s1", true)).toEqual({ text: "Recorded as Ana Ruiz (ana@example.com), from your account.", change: { label: "Your account", to: "/account" } });
  });
});
