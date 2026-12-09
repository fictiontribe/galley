/** The message catalog tool (scripts/i18n/messages.mjs at the repo root) on small sources and a scratch package. */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createIntl } from "react-intl";
import { afterEach, describe, expect, it } from "vitest";

interface Descriptor {
  id: string | undefined;
  message: string;
  description: string | undefined;
  line: number;
  at: number;
  jsx: boolean;
  move: unknown[] | undefined;
}
type English = Record<string, { message: string; description?: string; files: string[] }>;
interface Comparison {
  messages: number;
  missing: string[];
  extra: string[];
  stale: string[];
  draft: string[];
  syntax: string[];
  mismatch: string[];
  malformed: string[];
}
interface Messages {
  findDescriptors: (sourceText: string, fileName: string) => { descriptors: Descriptor[]; errors: string[] };
  insertIds: (sourceText: string, descriptors: Descriptor[], newId: () => string) => string;
  moveDescriptions: (sourceText: string, descriptors: Descriptor[]) => string;
  registryText: (english: English, valueModule?: string) => string;
  pseudoLocalize: (message: string) => string;
  sourceHash: (message: string) => string;
  compareCatalog: (english: English, catalog: unknown) => Comparison;
  exactlyOneProblems: (english: English) => string[];
  run: (args: string[]) => { output: string; code: number };
}
const script = fileURLToPath(new URL("../../../../scripts/i18n/messages.mjs", import.meta.url));
const { findDescriptors, insertIds, moveDescriptions, registryText, pseudoLocalize, sourceHash, compareCatalog, exactlyOneProblems, run } = (await import(script)) as Messages;

const ids = (...list: string[]) => {
  const queue = [...list];
  return () => queue.shift() ?? expect.fail("asked for more ids than expected");
};
const english = (messages: Record<string, string>): English =>
  Object.fromEntries(Object.entries(messages).map(([id, message]) => [id, { message, files: ["src/app/Probe.tsx"] }]));

describe("findDescriptors", () => {
  it("finds every form of descriptor: inline, message({…}), a module constant, a helper's argument and a JSX element", () => {
    const source = `import { FormattedMessage, useIntl } from "react-intl";
const SAVED = { id: "k0nst4nt", defaultMessage: "Saved", description: "Shown after a save" };
export function Bar({ n }: { n: number }) {
  const intl = useIntl();
  notify(intl.formatMessage({ defaultMessage: "{n, plural, one {# page} other {# pages}}" }, { n }));
  const label = message({ defaultMessage: \`Publish\` });
  toast({ title: { defaultMessage: "Published" } });
  return (
    <>
      <FormattedMessage defaultMessage="Read <b>the guide</b>" />
      <FormattedMessage id="jsx00001" defaultMessage={"Close"} description={\`A button\`} />
    </>
  );
}`;
    const { descriptors, errors } = findDescriptors(source, "src/app/Bar.tsx");
    expect(errors).toEqual([]);
    expect(descriptors.map(({ id, message, description, line, jsx }) => ({ id, message, description, line, jsx }))).toEqual([
      { id: "k0nst4nt", message: "Saved", description: "Shown after a save", line: 2, jsx: false },
      { id: undefined, message: "{n, plural, one {# page} other {# pages}}", description: undefined, line: 5, jsx: false },
      { id: undefined, message: "Publish", description: undefined, line: 6, jsx: false },
      { id: undefined, message: "Published", description: undefined, line: 7, jsx: false },
      { id: undefined, message: "Read <b>the guide</b>", description: undefined, line: 10, jsx: true },
      { id: "jsx00001", message: "Close", description: "A button", line: 11, jsx: true },
    ]);
  });

  it("leaves objects and elements without a defaultMessage alone", () => {
    expect(findDescriptors(`const a = { id: "x", label: "Save" };\nconst b = <Field id="x" label="Name" />;`, "src/app/A.tsx").descriptors).toEqual([]);
  });

  it("rejects a message, description or id that isn't a literal, and a message that isn't valid ICU, with path:line", () => {
    const source = `const a = { defaultMessage: label };
const b = { defaultMessage: \`\${n} pages\` };
const c = { defaultMessage: "Hello", description: note };
const d = { id: key, defaultMessage: "Hello" };
const e = {
  defaultMessage: "Hello {name",
};
const f = { defaultMessage };`;
    expect(findDescriptors(source, "src/app/Bad.ts")).toEqual({
      descriptors: [],
      errors: [
        "src/app/Bad.ts:1 defaultMessage must be a string literal or a template literal without substitutions",
        "src/app/Bad.ts:2 defaultMessage must be a string literal or a template literal without substitutions",
        "src/app/Bad.ts:3 description must be a string literal or a template literal without substitutions",
        "src/app/Bad.ts:4 id must be a non-empty string literal",
        'src/app/Bad.ts:6 defaultMessage is not a valid ICU message (EXPECT_ARGUMENT_CLOSING_BRACE): "Hello {name"',
        "src/app/Bad.ts:8 defaultMessage must be a string literal or a template literal without substitutions",
      ],
    });
  });
});

describe("notes for translators", () => {
  const notes = (source: string, fileName = "src/app/A.tsx") => {
    const { descriptors, errors } = findDescriptors(source, fileName);
    return { notes: descriptors.map(({ message, description, move }) => [message, description, move === undefined ? "comment" : "field"]), errors };
  };
  const unclaimed = (place: string) =>
    `${place} this i18n comment belongs to no message: put it right before the descriptor, the call that takes it, or the property, attribute, constant, return or throw it is given to`;

  it("reads an i18n comment before the descriptor, the call, or the property, attribute or constant given the call", () => {
    const source = `// i18n: A constant.
export const A = message({ defaultMessage: "a" });
const b = intl.formatMessage(/* i18n: Before the descriptor. */ { defaultMessage: "b" });
const c = /* i18n: Before the call. */ intl.formatMessage({ defaultMessage: "c" });
notify({
  // i18n: Above the property.
  // TODO: a plain comment on the next line is not part of the note.
  title: intl.formatMessage({ defaultMessage: "d" }),
});
const e = (
  <Field
    // i18n: Above the attribute.
    label={intl.formatMessage({ defaultMessage: "e" })}
    hint={intl.formatMessage(
      /* i18n: A block comment
       * on two lines. */
      { defaultMessage: "f" },
    )}
  />
);
const g = <FormattedMessage /* i18n: In the tag. */ defaultMessage="g" />;
const h = intl.formatMessage({ defaultMessage: "h" });`;
    expect(notes(source)).toEqual({
      notes: [
        ["a", "A constant.", "comment"],
        ["b", "Before the descriptor.", "comment"],
        ["c", "Before the call.", "comment"],
        ["d", "Above the property.", "comment"],
        ["e", "Above the attribute.", "comment"],
        ["f", "A block comment on two lines.", "comment"],
        ["g", "In the tag.", "comment"],
        ["h", undefined, "comment"],
      ],
      errors: [],
    });
  });

  it("reads a JSDoc note, and one before a return, a default export, an arrow's body, `as const` and a call that hands the descriptor on", () => {
    const source = `/** i18n: A JSDoc note. */
export const A = { defaultMessage: "a" } as const;
function b() {
  // i18n: Above a return.
  return intl.formatMessage({ defaultMessage: "b" });
}
// i18n: Above an arrow.
const c = () => intl.formatMessage({ defaultMessage: "c" });
/* i18n: Before a wrapping call. */ t(message({ defaultMessage: "d" }));
// i18n: Above a default export.
export default { defaultMessage: "e" } satisfies Descriptor;`;
    expect(notes(source, "src/app/A.ts")).toEqual({
      notes: [
        ["a", "A JSDoc note.", "comment"],
        ["b", "Above a return.", "comment"],
        ["c", "Above an arrow.", "comment"],
        ["d", "Before a wrapping call.", "comment"],
        ["e", "Above a default export.", "comment"],
      ],
      errors: [],
    });
  });

  it("fails on a marker in another case or spacing, which would otherwise be a plain comment", () => {
    const source = `// I18n: Capital.
const a = intl.formatMessage({ defaultMessage: "a" });
const b = /* i18n : Space. */ intl.formatMessage({ defaultMessage: "b" });
/** I18N: Shouting. */
const c = message({ defaultMessage: "c" });
// i18n-ignore: not a note
const d = <p>{"Galley"}</p>;`;
    expect(findDescriptors(source, "src/app/A.tsx").errors).toEqual([
      'src/app/A.tsx:1 write the note\'s marker as "i18n:", in lower case with the colon right after it, not "// I18n:"',
      'src/app/A.tsx:3 write the note\'s marker as "i18n:", in lower case with the colon right after it, not "/* i18n :"',
      'src/app/A.tsx:4 write the note\'s marker as "i18n:", in lower case with the colon right after it, not "/** I18N:"',
    ]);
  });

  it("leaves a tool's directive below a note out of it", () => {
    const source = `notify({
  // i18n: The toast's title.
  // eslint-disable-next-line no-restricted-syntax
  title: intl.formatMessage({ defaultMessage: "a" }),
});`;
    expect(notes(source, "src/app/A.ts").notes).toEqual([["a", "The toast's title.", "comment"]]);
  });

  it("never gives the next message a note that ends the line before it", () => {
    const source = `const labels = {
  a: { defaultMessage: "A" }, // i18n: For a.
  b: { defaultMessage: "B" },
};`;
    expect(notes(source, "src/app/A.ts")).toEqual({
      notes: [
        ["A", undefined, "comment"],
        ["B", undefined, "comment"],
      ],
      errors: [unclaimed("src/app/A.ts:2")],
    });
  });

  it("fails on an i18n comment no message claims, an empty one, and one beside a description field", () => {
    const source = `// i18n: Too far away.

const a = cond ? intl.formatMessage({ defaultMessage: "a" }) : null;
const b = /* i18n: */ intl.formatMessage({ defaultMessage: "b" });
const c = /* i18n: Two. */ intl.formatMessage({ defaultMessage: "c", description: "Notes" });
const d = x; // i18n: Not a message.`;
    expect(findDescriptors(source, "src/app/A.ts").errors).toEqual([
      "src/app/A.ts:4 the i18n comment is empty",
      "src/app/A.ts:5 has both an i18n comment and a description field; keep the comment",
      unclaimed("src/app/A.ts:1"),
      unclaimed("src/app/A.ts:6"),
    ]);
  });

  it("reads a note above a throw, an `if` that only throws or returns, and a call or `new` taking the descriptor at any argument", () => {
    const source = `function check(name: string) {
  // i18n: {limit} is a number of characters.
  if (name.length > NAME_LIMIT) throw new GalleyError("invalid", say({ defaultMessage: "Keep the name under {limit} characters." }, { limit: NAME_LIMIT }));
  if (!allowed) {
    // i18n: Refusal when someone without access opens a link.
    throw new GalleyError("forbidden", say({ defaultMessage: "That link doesn't work any more." }), detail);
  }
  // i18n: Above a block that only throws.
  if (gone) {
    throw new GalleyError("gone", say({ defaultMessage: "c" }));
  }
  // i18n: Above a throw.
  throw new GalleyError("invalid", say({ defaultMessage: "d" }));
}
function guard(c: Context) {
  // i18n: Above an if that only returns.
  if (crossSite) return c.json(errorBody("forbidden", say({ defaultMessage: "This request came from outside the app, so it was blocked." })), 403);
  // i18n: Above a return that hands it through two calls.
  return c.json(errorBody("forbidden", say({ defaultMessage: "f" })), 403);
}`;
    expect(notes(source, "src/server/app.ts")).toEqual({
      notes: [
        ["Keep the name under {limit} characters.", "{limit} is a number of characters.", "comment"],
        ["That link doesn't work any more.", "Refusal when someone without access opens a link.", "comment"],
        ["c", "Above a block that only throws.", "comment"],
        ["d", "Above a throw.", "comment"],
        ["This request came from outside the app, so it was blocked.", "Above an if that only returns.", "comment"],
        ["f", "Above a return that hands it through two calls.", "comment"],
      ],
      errors: [],
    });
  });

  it("fails on a note that two messages would share, naming both lines", () => {
    const source = `// i18n: One note for two.
foo(say({ defaultMessage: "a" }), say({ defaultMessage: "b" }));
// i18n: Another for two.
throw new GalleyError(
  say({ defaultMessage: "c" }),
  say({ defaultMessage: "d" }),
);`;
    expect(findDescriptors(source, "src/server/app.ts").errors).toEqual([
      "src/server/app.ts:1 this i18n comment is the note of two messages, both on line 2: give each its own note, right before it",
      "src/server/app.ts:3 this i18n comment is the note of two messages, on lines 5 and 6: give each its own note, right before it",
    ]);
  });

  it("gives no message a note above an `if` with an else, or above a block of more than one statement", () => {
    const source = `function check() {
  // i18n: Above an if with an else.
  if (a) throw new GalleyError("invalid", say({ defaultMessage: "a" }));
  else other();
  // i18n: Above a block of two statements.
  if (b) {
    log();
    throw new GalleyError("invalid", say({ defaultMessage: "b" }));
  }
  // i18n: Above an if that throws in its else.
  if (c) other();
  else throw new GalleyError("invalid", say({ defaultMessage: "c" }));
}`;
    expect(findDescriptors(source, "src/server/app.ts").errors).toEqual([unclaimed("src/server/app.ts:2"), unclaimed("src/server/app.ts:5"), unclaimed("src/server/app.ts:10")]);
  });

  it("moves a description field into an i18n comment where it reads best, keeping the note word for word", () => {
    const long = "A note long enough to wrap: it says where the message shows, what it is, and what each of its values holds.";
    const source = `export const A = message({
  id: "aaaaaaa1",
  defaultMessage: "a",
  description: "${long}",
});
notify({
  title: intl.formatMessage({ id: "aaaaaaa2", defaultMessage: "b", description: "A toast." }),
});
const c = <Button title={cond ? intl.formatMessage({ description: "First.", defaultMessage: "c" }) : undefined} />;
const d = <FormattedMessage
  description="An element."
  defaultMessage="d"
/>;`;
    const moved = moveDescriptions(source, findDescriptors(source, "src/app/A.tsx").descriptors);
    expect(moved).toBe(`/* i18n: A note long enough to wrap: it says where the message shows, what it is, and what each of
   its values holds. */
export const A = message({
  id: "aaaaaaa1",
  defaultMessage: "a",
});
notify({
  // i18n: A toast.
  title: intl.formatMessage({ id: "aaaaaaa2", defaultMessage: "b" }),
});
const c = <Button title={cond ? /* i18n: First. */ intl.formatMessage({ defaultMessage: "c" }) : undefined} />;
const d = <FormattedMessage
  // i18n: An element.
  defaultMessage="d"
/>;`);
    expect(notes(moved, "src/app/A.tsx")).toEqual({
      notes: [
        ["a", long, "comment"],
        ["b", "A toast.", "comment"],
        ["c", "First.", "comment"],
        ["d", "An element.", "comment"],
      ],
      errors: [],
    });
  });
});

describe("insertIds", () => {
  const withIds = (source: string, newId: () => string, fileName = "src/app/A.tsx") => insertIds(source, findDescriptors(source, fileName).descriptors, newId);

  it("writes an id as the first property or attribute, on its own line when the fields are on their own lines", () => {
    const source = `const a = intl.formatMessage({ defaultMessage: "Saved" });
const b = {
  defaultMessage: "Publish",
  description: "The main action",
};
const c = <FormattedMessage defaultMessage="Close" />;
const d = (
  <FormattedMessage
    defaultMessage="Open"
    values={{}}
  />
);`;
    expect(withIds(source, ids("aaaaaaa1", "aaaaaaa2", "aaaaaaa3", "aaaaaaa4"))).toBe(`const a = intl.formatMessage({ id: "aaaaaaa4", defaultMessage: "Saved" });
const b = {
  id: "aaaaaaa3",
  defaultMessage: "Publish",
  description: "The main action",
};
const c = <FormattedMessage id="aaaaaaa2" defaultMessage="Close" />;
const d = (
  <FormattedMessage
    id="aaaaaaa1"
    defaultMessage="Open"
    values={{}}
  />
);`);
  });

  it("never touches an existing id, and a second run changes nothing", () => {
    const source = `const a = { defaultMessage: "Saved", id: "kept0001" };\nconst b = <FormattedMessage defaultMessage="New" />;`;
    const once = withIds(source, ids("fresh001"));
    expect(once).toBe(`const a = { defaultMessage: "Saved", id: "kept0001" };\nconst b = <FormattedMessage id="fresh001" defaultMessage="New" />;`);
    expect(withIds(once, ids())).toBe(once);
  });
});

describe("registryText", () => {
  const kinds = english({
    b0000001: "{count, plural, one {# page} other {# pages}}",
    b0000002: "{place, selectordinal, one {#st} other {#th}} at {rate, number, percent}",
    b0000003: "{gender, select, female {She} other {They}} left",
    b0000004: "{when, date, short} {at, time, short}",
    b0000005: "Hello {name}, read <link>the guide</link>",
    b0000006: "Nothing to fill in",
    b0000007: "{n} of {n, plural, other {#}}",
  });

  it("types each kind of value: plural, selectordinal and number as number, select as string, date and time as Date | number, {x} as MessageValue, tags as MessageTag", () => {
    expect(registryText(kinds)).toBe(`// Generated by \`pnpm i18n:extract\` from the messages in src. Do not edit.
import type { MessageTag, MessageValue } from "react-intl";

declare global {
  namespace FormatjsIntl {
    interface MessageArguments {
      "b0000001": { count: number };
      "b0000002": { place: number; rate: number };
      "b0000003": { gender: string };
      "b0000004": { when: Date | number; at: Date | number };
      "b0000005": { name: MessageValue; link: MessageTag };
      "b0000006": {};
      "b0000007": { n: number };
    }
  }
}
`);
  });

  it("writes an empty interface when there are no messages", () => {
    expect(registryText({})).toContain("    interface MessageArguments {}\n");
  });

  it("writes a plain module with a valueModule, typing {x} with its MessageValue and a tag as never", () => {
    expect(registryText(kinds, "../messages/said")).toBe(`// Generated by \`pnpm i18n:extract\` from the messages in src. Do not edit.
import type { MessageValue } from "../messages/said";

export interface MessageValues {
  "b0000001": { count: number };
  "b0000002": { place: number; rate: number };
  "b0000003": { gender: string };
  "b0000004": { when: Date | number; at: Date | number };
  "b0000005": { name: MessageValue; link: never };
  "b0000006": {};
  "b0000007": { n: number };
}
`);
    expect(registryText({}, "../messages/said")).toContain("\nexport interface MessageValues {}\n");
  });
});

describe("pseudoLocalize", () => {
  const message = "Delete {count, plural, one {# draft} other {# drafts}} from <b>{site}</b>? This can’t be undone.";

  it("accents and brackets the text, and keeps values, #, tags and plural keys as they were", () => {
    const pseudo = pseudoLocalize(message);
    expect(pseudo.startsWith("[") && pseudo.endsWith("]")).toBe(true);
    expect(pseudo).toMatch(/^\[Ḓḗ+ŀḗ+ŧḗ+ \{count,plural,one\{# ḓřȧ+ƒŧ\} other\{# ḓřȧ+ƒŧş\}\} ƒřǿ+ḿ <b>\{site\}<\/b>\? .*ḗ+\.\]$/);
    expect(pseudo).not.toMatch(/\b(?:Delete|draft|from|This|undone)\b/);
    expect(compareCatalog(english({ a: message }), { a: { message: pseudo, source: sourceHash(message) } })).toMatchObject({ syntax: [], mismatch: [] });
    expect(pseudoLocalize(message)).toBe(pseudo);
  });

  it("renders 30 to 60% longer than the English", () => {
    const render = (text: string) => {
      const intl = createIntl({ locale: "en", messages: { m: text } });
      return [intl.formatMessage({ id: "m" }, { count: 2, site: "Blog", b: (chunks: unknown[]) => chunks.join("") })].flat().join("");
    };
    for (const text of [message, "Publish changes", "Your other browsers were signed out. This one stays signed in.", "Read <b>the guide</b> first"]) {
      const growth = render(pseudoLocalize(text)).length / render(text).length - 1;
      expect(growth, text).toBeGreaterThanOrEqual(0.3);
      expect(growth, text).toBeLessThanOrEqual(0.6);
    }
  });
});

describe("compareCatalog", () => {
  const en = english({ a: "Saved", b: "{count, plural, one {# page} other {# pages}}", c: "Read <b>the guide</b>", d: "Hello {name}", e: "Gone" });
  const current = (id: string) => sourceHash(en[id]!.message);

  it("reports missing, extra, stale, draft, unparsable and mismatched translations", () => {
    const catalog = {
      a: { message: "Сохранено", source: current("a"), draft: true },
      b: { message: "{count, plural, one {# страница} few {# страницы} many {# страниц} other {# страницы}}", source: current("b") },
      c: { message: "Прочтите руководство", source: "00000000" },
      d: { message: "Привет {name", source: current("d") },
      z: { message: "Лишнее", source: "12345678" },
    };
    expect(compareCatalog(en, catalog)).toEqual({
      messages: 5,
      missing: ["e"],
      extra: ["z"],
      stale: ["c"],
      draft: ["a"],
      syntax: ["d: EXPECT_ARGUMENT_CLOSING_BRACE"],
      mismatch: ["c: the English takes <b>, this takes no values"],
      malformed: [],
    });
  });

  it("flags a value of another kind or name as a mismatch", () => {
    const catalog = { b: { message: "{count} страниц", source: current("b") }, d: { message: "Привет {имя}", source: current("d") } };
    expect(compareCatalog(en, catalog).mismatch).toEqual([
      "b: the English takes {count, plural}, this takes {count}",
      "d: the English takes {name}, this takes {имя}",
    ]);
  });

  it("calls a catalog malformed when it isn't an object of { message, source, draft? }", () => {
    expect(compareCatalog(en, []).malformed).toEqual(["not an object of messages by id"]);
    const catalog = { a: "Сохранено", b: { message: "x", source: "nothex!!" }, c: { message: "x", source: current("c"), drfat: true } };
    expect(compareCatalog(en, catalog).malformed.map((line) => line.split(":")[0])).toEqual(["a", "b", "c"]);
  });
});

describe("exactlyOneProblems", () => {
  it("fails a `one` branch that says no number, which means exactly one, and passes one with # and =1 (a # in a select inside is plain text)", () => {
    const en = english({
      read: "{count, plural, one {Read it} other {Read them}}",
      label: "{count, plural, one {post} other {posts}}",
      pages: "{count, plural, one {# page} other {# pages}}",
      exact: "{count, plural, =1 {Read it} other {Read them}}",
      inSelect: "{count, plural, one {{state, select, on {# is on} other {# is off}}} other {# are set}}",
      inTag: "{count, plural, one {<b>#</b> page} other {<b>#</b> pages}}",
      nested: "{count, plural, one {{days, plural, one {# day} other {# days}} left} other {# left}}",
      inner: "Saved {count, plural, =1 {it} other {{n, plural, one {all} other {# of them}}}}",
      ordinal: "{rank, selectordinal, one {first} two {second} other {later}}",
    });
    expect(exactlyOneProblems(en).map((line) => line.slice(0, line.indexOf(":")))).toEqual(["read", "label", "inSelect", "nested", "inner"]);
    expect(exactlyOneProblems(english({ read: "{count, plural, one {Read it} other {Read them}}" }))).toEqual([
      "read: the `one` branch of {count, plural} says no number, so it means exactly one. Write it `=1 {…}`: in Russian and Ukrainian `one` also covers 21, 31 and 101.",
    ]);
  });
});

describe("the messages CLI", () => {
  let root = "";
  let web = "";
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(web, path)), { recursive: true });
    writeFileSync(join(web, path), text);
  };
  const read = (path: string) => readFileSync(join(web, path), "utf8");
  const cli = (...args: string[]) => {
    const { stdout, status } = spawnSync(process.execPath, [script, ...args, "--package", web], { encoding: "utf8" });
    return { output: stdout.trim(), code: status };
  };
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const setUp = () => {
    root = web = mkdtempSync(join(tmpdir(), "messages-"));
    write("src/app/Bar.tsx", `export const Bar = () => <FormattedMessage defaultMessage="{count, plural, one {# page} other {# pages}}" />;\n`);
    write("src/app/labels.ts", `export const SAVED = message({ defaultMessage: "Saved" });\n`);
    write("src/app/types.d.ts", `declare const x: { defaultMessage: "Not a descriptor" };\n`);
  };

  it("extracts, compiles and checks a package, and a rerun changes nothing", () => {
    setUp();
    expect(cli("extract")).toMatchObject({ code: 0 });
    expect(cli("check").code).toBe(1);
    expect(cli("compile")).toMatchObject({ code: 0, output: "Wrote src/locales/en-XA.json." });
    const files = ["src/app/Bar.tsx", "src/app/labels.ts", "src/locales/en.json", "src/locales/messages.d.ts", "src/locales/en-XA.json"];
    const before = files.map(read);
    expect(cli("extract").output).toBe("2 messages in 2 files; 0 new ids.");
    expect(cli("compile").output).toBe("src/locales/en-XA.json is up to date.");
    expect(files.map(read)).toEqual(before);
    expect(cli("check")).toMatchObject({ code: 0 });

    const catalog = JSON.parse(read("src/locales/en.json")) as English;
    expect(Object.values(catalog).map(({ message, files: used }) => [message, used])).toEqual(
      expect.arrayContaining([
        ["{count, plural, one {# page} other {# pages}}", ["src/app/Bar.tsx"]],
        ["Saved", ["src/app/labels.ts"]],
      ]),
    );
    expect(Object.keys(catalog).every((id) => /^[a-z][a-z0-9]{7}$/.test(id))).toBe(true);
    expect(read("src/app/labels.ts")).toMatch(/^export const SAVED = message\(\{ id: "[a-z][a-z0-9]{7}", defaultMessage: "Saved" \}\);\n$/);
  });

  it("fails the check on a description field, which extract moves into a comment that stays out of the code", () => {
    setUp();
    write("src/app/labels.ts", `export const SAVED = message({ defaultMessage: "Saved", description: "Shown after a save." });\n`);
    cli("extract");
    cli("compile");
    expect(read("src/app/labels.ts")).toMatch(/^\/\/ i18n: Shown after a save\.\nexport const SAVED = message\(\{ id: "[a-z0-9]{8}", defaultMessage: "Saved" \}\);\n$/);
    expect(Object.values(JSON.parse(read("src/locales/en.json")) as English)).toContainEqual({ message: "Saved", description: "Shown after a save.", files: ["src/app/labels.ts"] });
    expect(cli("check").code).toBe(0);

    write("src/app/More.ts", `export const MORE = message({ id: "more0001", defaultMessage: "More", description: "A link." });\n`);
    cli("extract");
    cli("compile");
    write("src/app/More.ts", `export const MORE = message({ id: "more0001", defaultMessage: "More", description: "A link." });\n`);
    const { output, code } = cli("check");
    expect(code).toBe(1);
    expect(output).toContain("error: the extraction is out of date (1 message keeps its description in a field, which ships to everyone). Run `pnpm i18n:extract && pnpm i18n:compile`");
  });

  it("fails the check on an English plural whose `one` branch says no number", () => {
    setUp();
    write("src/app/Read.ts", `export const READ = message({ defaultMessage: "{count, plural, one {Read it} other {Read them}}" });\n`);
    cli("extract");
    cli("compile");
    const { output, code } = cli("check");
    expect(code).toBe(1);
    expect(output).toMatch(/^error: en: [a-z][a-z0-9]{7}: the `one` branch of \{count, plural\} says no number, so it means exactly one\./m);
    write("src/app/Read.ts", read("src/app/Read.ts").replace("one {Read it}", "=1 {Read it}"));
    cli("extract");
    cli("compile");
    expect(cli("check").code).toBe(0);
  });

  it("fails the check while a descriptor has no id, naming the commands to run", () => {
    setUp();
    cli("extract");
    cli("compile");
    write("src/app/More.ts", `export const MORE = { defaultMessage: "More" };\n`);
    const { output, code } = cli("check");
    expect(code).toBe(1);
    expect(output).toContain("error: the extraction is out of date (1 message has no id). Run `pnpm i18n:extract && pnpm i18n:compile`");
  });

  it("fails extract on one id with two messages, naming both places, and merges one id with the same message", () => {
    setUp();
    write("src/app/One.ts", `export const A = { id: "same0001", defaultMessage: "Save" };\nexport const B = { id: "both0001", defaultMessage: "Close" };\n`);
    write("src/app/Two.ts", `export const C = { id: "both0001", defaultMessage: "Close" };\n`);
    expect(cli("extract").code).toBe(0);
    expect((JSON.parse(read("src/locales/en.json")) as English).both0001).toEqual({ message: "Close", files: ["src/app/One.ts", "src/app/Two.ts"] });

    write("src/app/Two.ts", `export const C = { id: "both0001", defaultMessage: "Close" };\n\nexport const D = { id: "same0001", defaultMessage: "Save all" };\n`);
    const before = read("src/locales/en.json");
    const { output, code } = cli("extract");
    expect(code).toBe(1);
    expect(output).toContain('the id "same0001" has two messages, "Save" and "Save all", at src/app/One.ts:1 and src/app/Two.ts:3.');
    expect(read("src/locales/en.json")).toBe(before);
  });

  it("passes missing, stale and draft translations unless --strict, and always fails a mismatch", () => {
    setUp();
    cli("extract");
    cli("compile");
    const entries = Object.entries(JSON.parse(read("src/locales/en.json")) as English);
    const [pages, saved] = [entries.find(([, { message }]) => message.includes("plural"))!, entries.find(([, { message }]) => message === "Saved")!];
    write("src/locales/ru.json", JSON.stringify({ [saved[0]]: { message: "Сохранено", source: "00000000", draft: true } }));
    const lenient = cli("check");
    expect(lenient.code).toBe(0);
    expect(lenient.output).toMatch(/^ru\s+1\s+1\s+0\s+1\s+1\s+0\s+0\s+0$/m);
    expect(cli("check", "--strict").code).toBe(1);

    write("src/locales/ru.json", JSON.stringify({ [pages[0]]: { message: "{n} страниц", source: sourceHash(pages[1].message) } }));
    expect(cli("check")).toMatchObject({ code: 1, output: expect.stringContaining(`error: ru.json mismatch: ${pages[0]}: the English takes {count, plural}, this takes {n}`) });
    write("src/locales/ru.json", "{ not json");
    expect(cli("check")).toMatchObject({ code: 1, output: expect.stringContaining("error: ru.json malformed: not JSON") });
  });

  it("fails on a stale translation unless it is a draft, and leaves the generated pseudo-locale to the extraction check", () => {
    setUp();
    cli("extract");
    cli("compile");
    const saved = Object.entries(JSON.parse(read("src/locales/en.json")) as English).find(([, { message }]) => message === "Saved")![0];
    write("src/locales/ru.json", JSON.stringify({ [saved]: { message: "Сохранено", source: sourceHash("Saved") } }));
    expect(cli("check").code).toBe(0);

    write("src/app/labels.ts", read("src/app/labels.ts").replace('"Saved"', '"Saved just now"'));
    const extracted = cli("extract").output;
    expect(extracted).toContain(`The English of 1 message changed, so its translations are stale until translated again: ${saved}.`);
    expect(cli("check").output.split("\n").filter((line) => line.startsWith("error:"))).toEqual([
      expect.stringMatching(/^error: the extraction is out of date \(src\/locales\/en-XA\.json differs\)/),
      `error: ru.json stale, not draft (1): ${saved}`,
    ]);
    cli("compile");
    expect(cli("check")).toMatchObject({ code: 1, output: expect.stringContaining("Translate it again and update its source, mark it draft: true") });

    write("src/locales/ru.json", JSON.stringify({ [saved]: { message: "Сохранено", source: sourceHash("Saved"), draft: true } }));
    expect(cli("check").code).toBe(0);
    expect(cli("check", "--strict").output).toContain(`error: ru.json stale (1): ${saved}`);
    expect(cli("extract").output).not.toContain("changed");
    write("src/locales/en.json", "null");
    expect(cli("extract")).toMatchObject({ code: 0, output: expect.not.stringContaining("changed") });
  });

  it("restamps translations a reviewer checked, dropping their draft mark only when asked, and refuses what it can't vouch for", () => {
    setUp();
    cli("extract");
    cli("compile");
    const entries = Object.entries(JSON.parse(read("src/locales/en.json")) as English);
    const [pages, saved] = [entries.find(([, { message }]) => message.includes("plural"))![0], entries.find(([, { message }]) => message === "Saved")![0]];
    const ru = () => JSON.parse(read("src/locales/ru.json")) as Record<string, { message: string; source: string; draft?: boolean }>;
    write(
      "src/locales/ru.json",
      `${JSON.stringify({ [pages]: { message: "{count, plural, one {# страница} few {# страницы} many {# страниц} other {# страницы}}", source: "00000000", draft: true }, [saved]: { message: "Сохранено", source: "00000000", draft: true } }, null, 2)}\n`,
    );
    expect(cli("restamp", "ru", saved)).toMatchObject({ code: 0, output: "Restamped 1 ru translation. Wrote src/locales/ru.json." });
    expect(ru()[saved]).toEqual({ message: "Сохранено", source: sourceHash("Saved"), draft: true });
    expect(ru()[pages]!.source).toBe("00000000");

    expect(cli("restamp", "ru", "--all", "--reviewed")).toMatchObject({ code: 0, output: "Restamped 2 ru translations, 2 no longer drafts. Wrote src/locales/ru.json." });
    expect(Object.values(ru()).map(({ draft }) => draft)).toEqual([undefined, undefined]);
    expect(cli("check", "--strict")).toMatchObject({ code: 0 });
    expect(cli("restamp", "ru", "--all", "--reviewed").output).toBe("src/locales/ru.json already had 2 ru translations stamped.");

    expect(cli("restamp", "ru", "nope0000")).toMatchObject({ code: 1, output: "error: src/locales/ru.json has no nope0000" });
    expect(cli("restamp", "en-XA", "--all")).toMatchObject({ code: 1, output: expect.stringContaining("only translations are restamped") });
    write("src/locales/ru.json", JSON.stringify({ [saved]: { message: "{n} сохранено", source: "00000000", draft: true } }));
    expect(cli("restamp", "ru", saved)).toMatchObject({ code: 1, output: `error: src/locales/ru.json ${saved}: the English takes no values, this takes {n}` });
    expect(cli("restamp", "ru").code).toBe(2);
  });

  /** A core package taking `i18n` in its package.json, beside server, import-wordpress and web packages. */
  const setUpPackages = (i18n: object) => {
    root = mkdtempSync(join(tmpdir(), "messages-"));
    web = join(root, "core");
    write("package.json", JSON.stringify({ name: "core", i18n }));
    write("src/errors.ts", `export const GONE = message({ id: "gone0001", defaultMessage: "Gone" });\n`);
    write("../server/src/app.ts", `// i18n: {limit} is a number of characters.\nif (name.length > LIMIT) throw new GalleyError("invalid", say({ defaultMessage: "Keep the name under {limit} characters." }, { limit: LIMIT }));\n`);
    write("../server/src/locales/strings.ts", `export const NOT_SCANNED = { defaultMessage: "In its locales" };\n`);
    write("../import-wordpress/src/run.ts", `throw new Error(englishOf(say({ defaultMessage: "No posts" })));\n`);
    write("../web/src/App.tsx", `export const App = () => <FormattedMessage defaultMessage="Not a source" />;\n`);
  };

  it("scans the packages its package.json names as sources into its catalog, writing their ids there and naming their files from the package", () => {
    setUpPackages({ sources: ["../server", "../import-wordpress"] });
    expect(cli("extract")).toEqual({
      code: 0,
      output: "3 messages in 3 files; 2 new ids.\nWrote ../import-wordpress/src/run.ts, ../server/src/app.ts, src/locales/en.json, src/locales/messages.d.ts. Next: pnpm i18n:compile.",
    });
    cli("compile");
    expect(cli("check").code).toBe(0);
    const catalog = Object.values(JSON.parse(read("src/locales/en.json")) as English).sort((a, b) => a.message.localeCompare(b.message));
    expect(catalog).toEqual([
      { message: "Gone", files: ["src/errors.ts"] },
      { message: "Keep the name under {limit} characters.", description: "{limit} is a number of characters.", files: ["../server/src/app.ts"] },
      { message: "No posts", files: ["../import-wordpress/src/run.ts"] },
    ]);
    expect(read("../server/src/app.ts")).toMatch(/say\(\{ id: "[a-z][a-z0-9]{7}", defaultMessage: "Keep the name/);
    expect(read("../server/src/locales/strings.ts")).not.toContain("id:");
    expect(read("../web/src/App.tsx")).not.toContain("id=");
    expect(read("src/locales/messages.d.ts")).toContain("declare global {");
  });

  it("fails the check on a sources package's new descriptor, its clashing id, and a source that isn't a package", () => {
    setUpPackages({ sources: ["../server"] });
    cli("extract");
    cli("compile");
    write("../server/src/more.ts", `throw new GalleyError("invalid", say({ defaultMessage: "More" }));\n`);
    expect(cli("check")).toMatchObject({ code: 1, output: expect.stringContaining("error: the extraction is out of date (1 message has no id).") });

    write("../server/src/more.ts", `export const MORE = { id: "gone0001", defaultMessage: "Gone for good" };\n`);
    expect(cli("check").output).toContain('the id "gone0001" has two messages, "Gone for good" and "Gone", at ../server/src/more.ts:1 and src/errors.ts:1.');

    write("package.json", JSON.stringify({ i18n: { sources: ["../server", "../nowhere"] } }));
    expect(cli("check")).toEqual({ code: 1, output: 'error: i18n.sources in package.json must list package directories, relative to it, that have a src folder: ["../server","../nowhere"]' });
  });

  it("writes and checks a plain-module registry when the package.json names a valueModule", () => {
    setUpPackages({ sources: ["../server"], registry: { valueModule: "../messages/said" } });
    cli("extract");
    cli("compile");
    const registry = read("src/locales/messages.d.ts");
    expect(registry).toContain('import type { MessageValue } from "../messages/said";\n\nexport interface MessageValues {\n');
    expect(registry).toContain('\n  "gone0001": {};\n');
    expect(registry).toMatch(/^ {2}"[a-z][a-z0-9]{7}": \{ limit: MessageValue \};$/m);
    expect(cli("check").code).toBe(0);

    write("package.json", JSON.stringify({ i18n: { sources: ["../server"] } }));
    expect(cli("check")).toMatchObject({ code: 1, output: expect.stringContaining("(src/locales/messages.d.ts differs)") });
  });

  it("explains its usage", () => {
    expect(run(["translate", "--package", "."])).toEqual({ output: expect.stringContaining("usage:"), code: 2 });
    expect(run(["check"]).code).toBe(2);
  });
});
