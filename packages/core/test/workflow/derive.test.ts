import { describe, expect, it } from "vitest";
import type { FileChange, HeldChange } from "../../src/types";
import { derivePost, type PostFacts, type PostView, type ReleaseFact } from "../../src/workflow/derive";
import type { PendingFile, PostPending } from "../../src/workflow/split";
import { parseEntryKey, parseIsoDate, parseIsoTime, parsePersonId, parseVersionId, type EntryKey, type TeamReview } from "../../src/workflow/types";

function must<T>(value: T | null): T {
  if (value === null) throw new Error("a fixture the parse functions refuse");
  return value;
}

const BEN = must(parsePersonId("benOkafor"));
const ANA = must(parsePersonId("anaRuiz"));
const SENT = must(parseIsoTime("2026-12-15T10:00:00.000Z"));
const BACK = must(parseIsoTime("2026-12-16T14:30:00.000Z"));
const LIVE = must(parseIsoTime("2026-11-02T08:00:00.000Z"));
const DUE = must(parseIsoDate("2026-12-21"));
const VERSION = must(parseVersionId("ab".repeat(32)));
const AT = "2026-12-18T09:00:00.000Z";

const key = (path: string): EntryKey => must(parseEntryKey(path));

function waiting(path: string, status: FileChange["status"] = "modified"): PendingFile {
  return { kind: "waiting", change: { path, status, kind: "content", binary: false, additions: 3, deletions: 1, summary: "Changed the text." } };
}

function heldFile(path: string, releaseId: string, changed = false): PendingFile {
  const held: HeldChange = { path, releaseId, scheduledAt: AT, changed };

  return { kind: "held", held };
}

function pending(path: string, file: (path: string) => PendingFile): PostPending {
  return { entry: key(path), file: file(path), media: [], uses: [] };
}

function release(id: string, state: ReleaseFact["state"], more: Partial<ReleaseFact> = {}): ReleaseFact {
  return { id, state, scheduledAt: AT, timezone: "Europe/London", ...more };
}

function facts(path: string, title: string, more: Partial<PostFacts> = {}): PostFacts {
  return { entry: key(path), title, head: { exists: false, draft: false }, pending: null, record: null, releases: [], ...more };
}

function reviewed(path: string, review: TeamReview): PostFacts["record"] {
  return { entry: key(path), review, clientApprovals: [], pendingAuthors: [ANA], history: [] };
}

const inReview: TeamReview = { kind: "in_review", by: ANA, to: { kind: "editors" }, note: "Ready for a read.", neededBy: DUE, at: SENT, version: VERSION };
const sentBack: TeamReview = { kind: "sent_back", by: { kind: "person", person: BEN }, note: "Add the costs.", neededBy: DUE, at: BACK, version: VERSION };

const view = (path: string, title: string, more: Partial<PostView>): PostView => ({ entry: key(path), title, state: "draft", live: false, flags: [], dates: {}, ...more });

const BLOG = "src/content/blog";
const CASES = "src/content/cases";

const TABLE: Array<[string, PostFacts, PostView]> = [
  [
    "a new post nobody has sent is a draft",
    facts(`${BLOG}/loft.md`, "Insulating the loft with wool", { pending: pending(`${BLOG}/loft.md`, (path) => waiting(path, "added")) }),
    view(`${BLOG}/loft.md`, "Insulating the loft with wool", {}),
  ],
  [
    "a post sent to the editors is in review and waits on them",
    facts(`${BLOG}/wall.md`, "Wood fibre on a solid wall", { pending: pending(`${BLOG}/wall.md`, (path) => waiting(path, "added")), record: reviewed(`${BLOG}/wall.md`, inReview) }),
    view(`${BLOG}/wall.md`, "Wood fibre on a solid wall", { state: "in_review", waitingOn: { kind: "editors" }, dates: { sent: SENT, neededBy: DUE } }),
  ],
  [
    "a post sent back is a draft with the note, and keeps the day it was needed by",
    facts(`${BLOG}/lime.md`, "Lime plaster, room by room", { pending: pending(`${BLOG}/lime.md`, (path) => waiting(path, "added")), record: reviewed(`${BLOG}/lime.md`, sentBack) }),
    view(`${BLOG}/lime.md`, "Lime plaster, room by room", { flags: [{ kind: "changes_requested", by: { kind: "person", person: BEN }, note: "Add the costs.", at: BACK }], dates: { neededBy: DUE } }),
  ],
  [
    "a live post with nothing waiting is published, and a release that went live or was cancelled counts for nothing",
    facts(`${BLOG}/holiday.md`, "Holiday hours", { head: { exists: true, draft: false }, liveSince: LIVE, releases: [release("rel-old", "published"), release("rel-off", "cancelled")] }),
    view(`${BLOG}/holiday.md`, "Holiday hours", { state: "published", live: true, dates: { liveSince: LIVE } }),
  ],
  [
    "a live post with a change waiting in Proof is published with unpublished changes",
    facts(`${BLOG}/heat.md`, "Heat pumps in old houses", { head: { exists: true, draft: false }, pending: pending(`${BLOG}/heat.md`, waiting) }),
    view(`${BLOG}/heat.md`, "Heat pumps in old houses", { state: "published", live: true, flags: [{ kind: "unpublished_changes" }] }),
  ],
  [
    "a post a release holds is scheduled and says when it goes live",
    facts(`${BLOG}/sash.md`, "Sash windows, kept", { pending: pending(`${BLOG}/sash.md`, (path) => heldFile(path, "rel-sash")), releases: [release("rel-sash", "scheduled")] }),
    view(`${BLOG}/sash.md`, "Sash windows, kept", { state: "scheduled", dates: { goesLive: AT } }),
  ],
  [
    "a scheduled post changed since is flagged, and its review no longer waits on anyone",
    facts(`${BLOG}/damp.md`, "Damp in a stone cottage", { pending: pending(`${BLOG}/damp.md`, (path) => heldFile(path, "rel-damp", true)), record: reviewed(`${BLOG}/damp.md`, inReview), releases: [release("rel-damp", "scheduled")] }),
    view(`${BLOG}/damp.md`, "Damp in a stone cottage", { state: "scheduled", flags: [{ kind: "changed_since_approval", releaseId: "rel-damp" }], dates: { goesLive: AT } }),
  ],
  [
    "a post whose release failed to publish is still scheduled, with the failure and its reason, and no time to go live",
    facts(`${BLOG}/budget.md`, "Draughtproofing on a budget", {
      pending: pending(`${BLOG}/budget.md`, (path) => heldFile(path, "rel-budget")),
      releases: [release("rel-budget", "failed", { failedStep: "publish", error: "The site's files couldn't be written." })],
    }),
    view(`${BLOG}/budget.md`, "Draughtproofing on a budget", { state: "scheduled", flags: [{ kind: "failed", releaseId: "rel-budget", step: "publish", reason: "The site's files couldn't be written." }] }),
  ],
  [
    "a post whose release published but failed to deploy is published, with the failure",
    facts(`${BLOG}/floors.md`, "Suspended timber floors", {
      head: { exists: true, draft: false },
      liveSince: LIVE,
      releases: [release("rel-floors", "failed", { failedStep: "deploy", error: "The host refused the deploy." })],
    }),
    view(`${BLOG}/floors.md`, "Suspended timber floors", { state: "published", live: true, flags: [{ kind: "failed", releaseId: "rel-floors", step: "deploy", reason: "The host refused the deploy." }], dates: { liveSince: LIVE } }),
  ],
  [
    "a live case study sent for review again is in review and still live",
    facts(`${CASES}/mill.md`, "The Mill House retrofit", { head: { exists: true, draft: false }, pending: pending(`${CASES}/mill.md`, waiting), record: reviewed(`${CASES}/mill.md`, { ...inReview, to: { kind: "people", people: [BEN] } }) }),
    view(`${CASES}/mill.md`, "The Mill House retrofit", { state: "in_review", live: true, waitingOn: { kind: "people", people: [BEN] }, dates: { sent: SENT, neededBy: DUE } }),
  ],
  [
    "a case study marked draft in the last commit is a draft and not live",
    facts(`${CASES}/leeds.md`, "A terrace in Leeds", { head: { exists: true, draft: true } }),
    view(`${CASES}/leeds.md`, "A terrace in Leeds", {}),
  ],
  [
    "a live case study with a scheduled update is scheduled and still live",
    facts(`${CASES}/barn.md`, "Barn conversion in Devon", { head: { exists: true, draft: false }, liveSince: LIVE, pending: pending(`${CASES}/barn.md`, (path) => heldFile(path, "rel-barn")), releases: [release("rel-barn", "publishing")] }),
    view(`${CASES}/barn.md`, "Barn conversion in Devon", { state: "scheduled", live: true, dates: { liveSince: LIVE, goesLive: AT } }),
  ],
];

describe("a post's state, worked out from its facts", () => {
  it.each(TABLE)("%s", (_what, input, expected) => {
    expect(derivePost(input)).toEqual(expected);
  });

  it("covers every state and every flag", () => {
    const views = TABLE.map(([, input]) => derivePost(input));

    expect(new Set(views.map((item) => item.state))).toEqual(new Set(["draft", "in_review", "scheduled", "published"]));
    expect(new Set(views.flatMap((item) => item.flags.map((flag) => flag.kind)))).toEqual(new Set(["changes_requested", "unpublished_changes", "changed_since_approval", "failed"]));
  });

  it("says the earliest time when two releases name the post, and flags each failure", () => {
    const later = "2026-12-24T09:00:00.000Z";
    const result = derivePost(
      facts(`${BLOG}/two.md`, "Two releases", {
        pending: pending(`${BLOG}/two.md`, (path) => heldFile(path, "rel-a")),
        releases: [release("rel-b", "scheduled", { scheduledAt: later }), release("rel-a", "scheduled"), release("rel-c", "failed")],
      })
    );

    expect(result).toMatchObject({ state: "scheduled", dates: { goesLive: AT }, flags: [{ kind: "failed", releaseId: "rel-c", step: "publish" }] });
  });
});
