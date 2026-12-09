/**
 * The hosts' notes write their prices as numbers formatted in the message, so a language writes them its own way
 * ("6,00 $") while English reads as it always did ("$6.00", "$5").
 */
import { afterEach, describe, expect, it } from "vitest";
import { zoneProblem } from "../../src/hosting/cloudflare";
import { flyCost } from "../../src/hosting/fly";
import { format, setCatalogForTests, withLanguage } from "../../src/messages/language";
import { englishOf } from "../../src/messages/said";

afterEach(() => setCatalogForTests("ru", null));

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const deepName = () => {
  const found = zoneProblem([{ id: "z", name: "example.com" }], { editor: "cms.team.example.com", preview: "cms-preview.team.example.com", live: "cms-live.team.example.com" });
  return found.problem!.fix;
};

describe("the hosts' prices in their notes", () => {
  it("read in English as they did", () => {
    const note = flyCost(2048, true).note;
    expect(note).toContain("The 2 GB price is worked out from Fly.io's rates ($2.19 for 256 MB, $6.00 for each further GB).");
    expect(note).toContain("Fly.io needs a card on the account; it covers $5 of use a month on its free plan. The disk grows by itself up to 10 GB, at $0.15 a month for each further GB.");
    expect(englishOf(deepName())).toBe("Use names one level below example.com, like cms.example.com — or order an Advanced Certificate for these names on Cloudflare (from $10 a month).");
  });

  it("are written the language's way", () => {
    setCatalogForTests("ru", {
      f3fv1dne: "Цены для Ашберна. Цена за 2 ГБ рассчитана по тарифам Fly.io ({small, number, ::currency/USD} за 256 МБ, {gigabyte, number, ::currency/USD} за каждый следующий ГБ).",
      xfzprto3: "Покрывает {free, number, ::currency/USD precision-integer} в месяц; {disk, number, ::currency/USD} за каждый следующий ГБ.",
      rhahnd3i: "Сертификат для {zone} (от {price, number, ::currency/USD precision-integer} в месяц).",
      e42p7791: "{awake} {sleep} {prices} {card}",
    });
    const note = plain(withLanguage({ language: "ru", installDefault: null }, () => flyCost(2048, true).note));
    expect(note).toContain("(2,19 $ за 256 МБ, 6,00 $ за каждый следующий ГБ)");
    expect(note).toContain("Покрывает 5 $ в месяц; 0,15 $ за каждый следующий ГБ.");
    expect(plain(format(deepName(), "ru"))).toBe("Сертификат для example.com (от 10 $ в месяц).");
  });
});
