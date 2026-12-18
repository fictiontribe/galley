import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditOp, EditResult, Entry, JsonValue } from "@galley/core/types";
import { lastListAction, listActions, onLastListAction, onListChange, undoLastListAction } from "@/features/content/fields/items/listActions";
import { followIndex, planDuplicate, planInsert, planMove, planRemove, planStep } from "@/features/content/fields/items/listPlan";
import { applyOpsLocal, type DataOp } from "@/features/content/form/ops";
import type { JsonObject } from "@/features/content/form/paths";
import { createFormStore, type FormDeps } from "@/features/content/form/store";
import { useToasts } from "@/lib/stores/toasts";

/** A pretend engine whose file text is the data as JSON, so "byte for byte" can be checked. */
function engine(initial: JsonObject) {
  let data: JsonObject = initial;
  let version = 1;
  const sent: EditOp[][] = [];
  const refuse = new Set<string>();
  /** Set by holdReply: the next reply waits for it, after the file is written, as a slow server's does. */
  let held: Promise<void> | null = null;
  const entry = (): Entry => ({
    path: "src/content/pages/index.md",
    collection: "pages",
    slug: "index",
    title: "Home",
    titleSource: "field",
    url: "/",
    status: "modified",
    modifiedAt: version,
    format: "markdown",
    data,
    body: null,
    raw: JSON.stringify(data, null, 1),
    hash: `h${version}`,
    fields: [],
    issues: [],
  });
  const deps: FormDeps = {
    async send(ops, baseHash) {
      sent.push(ops);
      await Promise.resolve();
      if (baseHash !== `h${version}`) throw new Error("stale");
      const refused: EditResult["refused"] = [];
      ops.forEach((op, index) => {
        if (refuse.has(op.op)) refused.push({ index, op, reason: "That move isn’t possible." });
        else if (op.op === "raw") data = JSON.parse(op.value) as JsonObject;
        else if ("path" in op) data = applyOpsLocal(data, [op as DataOp]);
      });
      // A save that changed nothing leaves the file, and its hash, as they were.
      if (refused.length < ops.length) version += 1;
      const result = { entry: entry(), applied: ops.length - refused.length, refused };
      const reply = held;
      held = null;
      if (reply) await reply;
      return result;
    },
    reload: async () => entry(),
    onEntry: vi.fn(),
  };
  /** Hold the next reply until the returned function is called. */
  const holdReply = (): (() => void) => {
    let release = () => {};
    held = new Promise<void>((resolve) => (release = resolve));
    return release;
  };
  return { deps, sent, refuse, entry, holdReply, get raw() { return JSON.stringify(data, null, 1); } };
}

const START = { sections: [{ type: "hero", heading: "Welcome" }, { type: "features", heading: "What we do" }, { type: "steps", heading: "How" }, { type: "cta", heading: "Call us" }] };
const label = (item: JsonValue | undefined) => (item && typeof item === "object" && !Array.isArray(item) ? String(item.type) : "Section");

describe("list plans", () => {
  it("each action is one op, with its inverse", () => {
    expect(planMove(["s"], 4, 0, 3)).toMatchObject({ ops: [{ op: "move", path: ["s"], from: 0, to: 3 }], undo: [{ op: "move", from: 3, to: 0 }], index: 3 });
    expect(planMove(["s"], 4, 1, 1)).toBeNull();
    expect(planStep(["s"], 4, 3, 1)).toBeNull();
    expect(planDuplicate(["s"], ["a", "b"], 0)).toMatchObject({ ops: [{ op: "insert", index: 1, value: "a" }], undo: [{ op: "remove", index: 1 }] });
    expect(planRemove(["s"], ["a", "b"], 1)).toMatchObject({ ops: [{ op: "remove", index: 1 }], undo: [{ op: "insert", index: 1, value: "b" }], index: null });
    expect(planInsert(["s"], 2, 3, "x")).toBeNull();
  });

  it("a duplicate of a section with a _key gets its own, and keeps the other versions", () => {
    const hero = { type: "hero", _key: "about-hero", heading: "Welcome", _variants: [{ when: "returning", heading: "Welcome back" }] };
    const sections = [hero, { type: "cta", _key: "k7mq2xab", heading: "Call us" }];
    const before = structuredClone(sections);
    const plan = planDuplicate(["sections"], sections, 0)!;
    const after = applyOpsLocal({ sections }, plan.ops).sections as JsonObject[];
    const keys = after.map((item) => item._key);
    expect(keys[0]).toBe("about-hero");
    expect(keys[2]).toBe("k7mq2xab");
    expect(typeof keys[1]).toBe("string");
    expect(new Set(keys).size).toBe(3);
    expect(after[1]).toEqual({ ...hero, _key: keys[1] });
    expect(sections).toEqual(before);
    expect(applyOpsLocal({ sections: after }, plan.undo)).toEqual({ sections: before });
  });

  it("a duplicate gives every section inside the copy a _key of its own, and leaves the other versions as they are", () => {
    const versions = [{ when: "returning", fields: { tabs: [{ type: "tab", _key: "kversion" }] } }];
    const inner: JsonObject[] = [{ type: "tab", _key: "ktabaaaa", heading: "One" }, { type: "tab", _key: "ktabbbbb", heading: "Two", _variants: versions }, { type: "tab", heading: "Three" }];
    const tabs = { type: "tabs", _key: "ktabsone", tabs: inner };
    const sections = [tabs, { type: "tabs", _key: "ktabstwo", tabs: [{ type: "tab", _key: "ktabcccc" }] }];
    const plan = planDuplicate(["sections"], sections, 0)!;
    const copy = applyOpsLocal({ sections }, plan.ops).sections as JsonObject[];
    const nested = copy[1]!.tabs as JsonObject[];
    const before = ["ktabsone", "ktabaaaa", "ktabbbbb", "kversion", "ktabstwo", "ktabcccc"];
    const fresh = [copy[1]!._key, ...nested.slice(0, 2).map((tab) => tab._key)];

    expect(fresh.filter((key) => typeof key !== "string" || before.includes(key))).toEqual([]);
    expect(new Set(fresh).size).toBe(3);
    expect(nested[2]).toEqual({ type: "tab", heading: "Three" });
    expect(nested[1]!._variants).toEqual(versions);
    expect(copy[1]).toEqual({ ...tabs, _key: fresh[0], tabs: [{ ...tabs.tabs[0], _key: fresh[1] }, { ...tabs.tabs[1], _key: fresh[2] }, tabs.tabs[2]] });
  });

  it("a duplicate of an item without a _key is an exact copy", () => {
    const item = { type: "hero", heading: "Welcome", links: [{ label: "Go", href: "/go/" }] };
    const plan = planDuplicate(["sections"], [item], 0)!;
    expect(plan.ops).toEqual([{ op: "insert", path: ["sections"], index: 1, value: item }]);
  });

  it("follows an item through a reorder", () => {
    expect(followIndex(0, { kind: "move", from: 0, to: 3 })).toBe(3);
    expect(followIndex(2, { kind: "move", from: 0, to: 3 })).toBe(1);
    expect(followIndex(1, { kind: "move", from: 3, to: 0 })).toBe(2);
    expect(followIndex(2, { kind: "insert", index: 1 })).toBe(3);
    expect(followIndex(2, { kind: "remove", index: 2 })).toBeNull();
    expect(followIndex(3, { kind: "remove", index: 2 })).toBe(2);
  });
});

describe("list actions on the entry's queue", () => {
  beforeEach(() => useToasts.setState({ toasts: [] }));
  afterEach(() => vi.useRealTimers());

  it("a drag sends one move with the entry's hash and offers Undo", async () => {
    const fake = engine(START);
    const store = createFormStore(fake.entry(), fake.deps);
    const changes: unknown[] = [];
    onListChange(store, ["sections"], (change) => changes.push(change));
    const result = listActions({ store, path: ["sections"], noun: "section", label }).move(0, 3);
    expect(store.getState().data.sections).toMatchObject([{ type: "features" }, { type: "steps" }, { type: "cta" }, { type: "hero" }]);
    expect(await result?.done).toBe(true);
    expect(fake.sent).toEqual([[{ op: "move", path: ["sections"], from: 0, to: 3 }]]);
    expect(changes).toEqual([{ kind: "move", from: 0, to: 3 }]);
    expect(useToasts.getState().toasts.at(-1)).toMatchObject({ title: "hero moved", action: { label: "Undo" } });
  });

  it("Undo after a removal puts the file back byte for byte", async () => {
    const fake = engine(START);
    const before = fake.raw;
    const store = createFormStore(fake.entry(), fake.deps);
    const result = listActions({ store, path: ["sections"], noun: "section", label }).remove(1);
    expect(await result?.done).toBe(true);
    expect(fake.raw).not.toBe(before);
    useToasts.getState().toasts.at(-1)?.action?.onClick();
    await store.actions.flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.sent.at(-1)?.[0]?.op).toBe("raw");
    expect(fake.raw).toBe(before);
  });

  it("an added section is the last change in words, and its Undo (the failed page's) gives the file back byte for byte, then says so", async () => {
    const fake = engine(START);
    const before = fake.raw;
    const store = createFormStore(fake.entry(), fake.deps);
    let heard = 0;
    onLastListAction(store, () => (heard += 1));
    expect(lastListAction(store)).toBeNull();
    const result = listActions({ store, path: ["sections"], noun: "section", label }).insert(2, { type: "film", heading: "" }, { kind: "Film" });
    expect(lastListAction(store)).toMatchObject({ action: { kind: "add", noun: "section", added: "Film" }, path: ["sections"], index: 2 });
    expect(await result?.done).toBe(true);
    expect(fake.raw).not.toBe(before);
    const back = new Promise<void>((resolve) => expect(undoLastListAction(store, resolve)).toBe(true));
    expect(lastListAction(store)).toBeNull();
    await back;
    expect(fake.sent.at(-1)?.[0]?.op).toBe("raw");
    expect(fake.raw).toBe(before);
    expect(heard).toBe(2);
    expect(undoLastListAction(store)).toBe(false);
  });

  it("a move, a duplicate and a removal are named too", async () => {
    const fake = engine(START);
    const store = createFormStore(fake.entry(), fake.deps);
    const actions = listActions({ store, path: ["sections"], noun: "section", label });
    await actions.move(0, 1)?.done;
    expect(lastListAction(store)).toMatchObject({ action: { kind: "move", name: "hero" }, index: null });
    await actions.duplicate(0)?.done;
    expect(lastListAction(store)?.action).toEqual({ kind: "duplicate", noun: "section", name: "features" });
    await actions.remove(0)?.done;
    expect(lastListAction(store)?.action).toEqual({ kind: "remove", noun: "section", name: "features" });
  });

  it("shows the list as Undo leaves it while Undo is saving, so a change made then is made to that list", async () => {
    const fake = engine(START);
    const store = createFormStore(fake.entry(), fake.deps);
    const actions = listActions({ store, path: ["sections"], noun: "section", label });
    const shown = () => store.getState().data.sections as JsonObject[];
    expect(await actions.duplicate(1)?.done).toBe(true);
    // Undo puts the file back as it was. The engine writes it at once, but its reply is slow.
    const release = fake.holdReply();
    expect(undoLastListAction(store)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.sent.at(-1)?.[0]?.op).toBe("raw");
    expect(shown()).toEqual(START.sections);
    // The copy the Undo wrote arrives before its reply: it waits, and the list isn't undone twice.
    store.actions.receive(fake.entry(), null);
    expect(shown()).toEqual(START.sections);
    // Remove the section after the copy, where the form shows it now.
    const removed = actions.remove(shown().findIndex((section) => section.type === "steps"));
    release();
    expect(await removed?.done).toBe(true);
    expect((JSON.parse(fake.raw) as typeof START).sections).toEqual(START.sections.filter((section) => section.type !== "steps"));
  });

  it("sends Undo's inverse ops in its place when the engine doesn't take the whole file, before a change made while it saved", async () => {
    const fake = engine(START);
    const store = createFormStore(fake.entry(), fake.deps);
    const actions = listActions({ store, path: ["sections"], noun: "section", label });
    const shown = () => store.getState().data.sections as JsonObject[];
    expect(await actions.duplicate(1)?.done).toBe(true);
    fake.refuse.add("raw");
    const release = fake.holdReply();
    expect(undoLastListAction(store)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Remove the last section, where the form shows it while the Undo saves.
    const removed = actions.remove(shown().findIndex((section) => section.type === "cta"));
    release();
    expect(await removed?.done).toBe(true);
    expect((JSON.parse(fake.raw) as typeof START).sections).toEqual(START.sections.filter((section) => section.type !== "cta"));
  });

  it("Undo tells the cards how the list moved, both when the file goes back whole and when the engine refuses it", async () => {
    for (const refused of [false, true]) {
      const fake = engine(START);
      if (refused) fake.refuse.add("raw");
      const store = createFormStore(fake.entry(), fake.deps);
      const changes: unknown[] = [];
      onListChange(store, ["sections"], (change) => changes.push(change));
      await listActions({ store, path: ["sections"], noun: "section", label }).move(0, 2)?.done;
      await new Promise<void>((done) => expect(undoLastListAction(store, done)).toBe(true));
      await store.actions.flush();
      expect(changes, refused ? "refused" : "taken").toEqual([
        { kind: "move", from: 0, to: 2 },
        { kind: "move", from: 2, to: 0 },
      ]);
      expect((JSON.parse(fake.raw) as typeof START).sections, refused ? "refused" : "taken").toEqual(START.sections);
    }
  });

  it("Undo falls back to the inverse op when something else changed since", async () => {
    const fake = engine(START);
    const store = createFormStore(fake.entry(), fake.deps);
    await listActions({ store, path: ["sections"], noun: "section", label }).remove(0)?.done;
    store.actions.edit(["sections", 0, "heading"], "Changed", { required: true, immediate: true });
    await store.actions.flush();
    expect(undoLastListAction(store)).toBe(true);
    await store.actions.flush();
    expect(fake.sent.at(-1)).toEqual([{ op: "insert", path: ["sections"], index: 0, value: { type: "hero", heading: "Welcome" } }]);
  });

  it("a refused edit says why and leaves nothing to undo", async () => {
    const fake = engine(START);
    fake.refuse.add("move");
    const store = createFormStore(fake.entry(), fake.deps);
    expect(await listActions({ store, path: ["sections"], noun: "section", label }).move(0, 2)?.done).toBe(false);
    expect(useToasts.getState().toasts.at(-1)).toMatchObject({ tone: "danger", title: "Couldn’t change “hero”" });
    expect(undoLastListAction(store)).toBe(false);
  });

  it("keyboard steps don't raise a toast but ⌘Z still undoes them", async () => {
    const fake = engine(START);
    const store = createFormStore(fake.entry(), fake.deps);
    await listActions({ store, path: ["sections"], noun: "section", label }).step(0, 1)?.done;
    expect(useToasts.getState().toasts).toHaveLength(0);
    const after = fake.raw;
    expect(undoLastListAction(store)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await store.actions.flush();
    expect(fake.raw).not.toBe(after);
    expect((JSON.parse(fake.raw) as typeof START).sections[0]?.type).toBe("hero");
  });
});
