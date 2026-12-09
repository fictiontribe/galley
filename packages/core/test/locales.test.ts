/**
 * The server catalog's English, said with sample values: every message
 * formats, and ICU quoting leaves no apostrophe beside a brace or an angle
 * bracket. Quoting each brace of a pair ('{''}') makes the '' between them a
 * literal apostrophe, so `{ "crawlers": {} }` would read `{ "crawlers": {'} }`.
 */
import { IntlMessageFormat } from "intl-messageformat";
import { TYPE, parse, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import english from "../src/locales/en.json" with { type: "json" };

/** A value for each of the message's arguments, of the kind it takes. */
function samples(elements: MessageFormatElement[], values: Record<string, unknown> = {}): Record<string, unknown> {
  for (const element of elements) {
    if (element.type === TYPE.argument) values[element.value] ??= "x";
    else if (element.type === TYPE.number || element.type === TYPE.plural) values[element.value] = 2;
    else if (element.type === TYPE.date || element.type === TYPE.time) values[element.value] = new Date(0);
    else if (element.type === TYPE.select) values[element.value] ??= "other";
    if (element.type === TYPE.plural || element.type === TYPE.select) for (const option of Object.values(element.options)) samples(option.value, values);
  }
  return values;
}

describe("the server catalog's English", () => {
  const messages = Object.entries(english as Record<string, { message: string }>);

  it("has messages", () => expect(messages.length).toBeGreaterThan(1000));

  it("formats every message, with no quote left beside a brace or an angle bracket", () => {
    const left: string[] = [];

    for (const [id, { message }] of messages) {
      const said = String(new IntlMessageFormat(message, "en").format(samples(parse(message)) as Record<string, string>));

      if (/'[{}<>]|[{}<>]'/.test(said)) left.push(`${id}: ${said}`);
    }
    expect(left).toEqual([]);
  });

  it("says in its note what a select's value holds wherever a branch shows that value", () => {
    const shown = (elements: MessageFormatElement[], name: string): boolean =>
      elements.some((element) => (element.type === TYPE.argument && element.value === name) || ((element.type === TYPE.plural || element.type === TYPE.select) && Object.values(element.options).some((option) => shown(option.value, name))));
    const selectsShown = (elements: MessageFormatElement[]): string[] =>
      elements.flatMap((element) => (element.type === TYPE.plural || element.type === TYPE.select ? [...(element.type === TYPE.select && Object.values(element.options).some((option) => shown(option.value, element.value)) ? [element.value] : []), ...Object.values(element.options).flatMap((option) => selectsShown(option.value))] : []));
    const unsaid: string[] = [];

    for (const [id, { message, description }] of Object.entries(english as Record<string, { message: string; description?: string }>)) {
      for (const name of selectsShown(parse(message))) if (!description?.includes(`{${name}}`)) unsaid.push(`${id}: {${name}}`);
    }
    expect(unsaid).toEqual([]);
  });
});
