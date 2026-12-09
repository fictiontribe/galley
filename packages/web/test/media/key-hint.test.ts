/**
 * Under a key's box, the media storage form says where this editor keeps the
 * key in its own words, after the service's help. The server's help never
 * carries that sentence (core media-storage info.ts), so nothing here reads
 * the server's English: a translated help still gets the translated sentence.
 */
import { afterAll, describe, expect, it } from "vitest";
import { R2_INFO, storeInfoIn } from "@galley/core/media-storage/info";
import { englishOf } from "@galley/core/messages/said";
import { keyHint } from "@/features/media/storage/keyHint";
import { setCatalogForTests, showLanguage } from "@/lib/intl";

afterAll(() => void showLanguage("en"));

const secret = storeInfoIn(R2_INFO, englishOf).fields.find((field) => field.id === "secretAccessKey")!;
const keyId = storeInfoIn(R2_INFO, englishOf).fields.find((field) => field.id === "accessKeyId")!;

describe("the hint under a key's box", () => {
  it("reads as it always did in English, for this computer and for a hosted editor", async () => {
    await showLanguage("en");
    expect(keyHint(secret, false)).toBe("Shown once, when the key is made. Kept on this computer only, never in the site's files, and never shown again.");
    expect(keyHint(secret, true)).toBe("Shown once, when the key is made. Kept on the server, in this editor’s own data, never in the site's files, and never shown again.");
    expect(keyHint(keyId, false)).toBe("Shown when the key is made. It isn't secret on its own.");
  });

  it("says where the key is kept in the editor's language after help in any language", async () => {
    setCatalogForTests("fr", { cq0wg6e0: { message: "{place, select, hosted {Gardée sur le serveur.} other {Gardée sur cet ordinateur.}}", source: "00000000" } });
    await showLanguage("fr");
    expect(keyHint({ help: "Affichée une seule fois.", secret: true }, false)).toBe("Affichée une seule fois. Gardée sur cet ordinateur.");
    expect(keyHint({ help: "Affichée une seule fois.", secret: true }, true)).toBe("Affichée une seule fois. Gardée sur le serveur.");
  });
});
