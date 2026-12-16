// @vitest-environment happy-dom
/**
 * A failed scheduled release offers Try again. One whose changes were
 * published and only the deploy failed says the live site wasn't updated, and
 * can't be rescheduled or unscheduled. A release whose file was edited after
 * it was scheduled says so.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { RawIntlProvider } from "react-intl";
import { describe, expect, it } from "vitest";
import type { ScheduledRelease } from "@galley/core/schedules/types";
import { ScheduledList } from "@/features/proof/ScheduledList";
import { currentIntl } from "@/lib/intl";
import { setQueryData } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { keys } from "@/lib/sync";

const release: ScheduledRelease = {
  id: "sched-1",
  siteId: "site-1",
  createdAt: "2026-12-01T12:00:00.000Z",
  scheduledAt: "2026-12-01T13:00:00.000Z",
  message: "Launch",
  author: { name: "Maya Editor", email: "maya@example.org" },
  deployAfterPublish: true,
  state: "failed",
  files: [{ path: "src/content/pages/about.md", status: "modified" }],
};

function render(item: ScheduledRelease): string {
  setQueryData(keys.schedules(item.siteId), { items: [item] });
  return renderToStaticMarkup(createElement(RawIntlProvider, { value: currentIntl() }, createElement(ScheduledList, { siteId: item.siteId })));
}

function buttonsFor(item: ScheduledRelease): string[] {
  return [...render(item).matchAll(/<button[^>]*>(?:<[^>]+>)*([^<]+)/g)].map((match) => match[1]!.trim()).filter((label) => !/files?$/.test(label));
}

/** The release's chip, and the lines of what it says in its alert. */
function shown(item: ScheduledRelease): { badge: string; alert: string[] } {
  document.body.innerHTML = render(item);
  const row = document.querySelector(".scheduled-item")!;
  const alert = row.querySelector('[role="alert"]');
  const lines = alert ? (alert.matches("p") ? [alert] : [...alert.querySelectorAll("p")]) : [];

  return { badge: row.querySelector(".g-badge")?.textContent ?? "", alert: lines.map((line) => line.textContent ?? "") };
}

describe("a failed scheduled release's actions", () => {
  it("are Try again, Reschedule and Unschedule when its publish failed", () => {
    expect(buttonsFor({ ...release, failedStep: "publish", error: "Publishing was refused." })).toEqual(["Try again", "Reschedule", "Unschedule"]);
  });

  it("are Try again alone when its changes are live and only the deploy failed", () => {
    expect(buttonsFor({ ...release, failedStep: "deploy", commit: "abc1234", error: "The site's build failed." })).toEqual(["Try again"]);
  });
});

describe("what a failed scheduled release says", () => {
  it("is Failed and its reason when its publish failed", () => {
    expect(shown({ ...release, failedStep: "publish", error: "Publishing was refused." })).toEqual({ badge: "Failed", alert: ["Publishing was refused."] });
  });

  it("is that its changes are in Version history but the live site wasn't updated, above the reason, when only the deploy failed", () => {
    expect(shown({ ...release, failedStep: "deploy", commit: "abc1234", error: "The site's build failed." })).toEqual({
      badge: "Not live yet",
      alert: ["These changes are published in Version history, but the live site wasn’t updated.", "The site's build failed."],
    });
  });
});

describe("a scheduled release whose file was edited after it was scheduled", () => {
  const waiting: ScheduledRelease = { ...release, state: "scheduled" };
  const path = waiting.files[0]!.path;
  const heldAs = (changed: boolean) =>
    useChanges.setState({
      siteId: waiting.siteId,
      status: "ready",
      changes: { branch: "main", baseCommit: null, files: [], totals: { files: 0, additions: 0, deletions: 0 }, held: [{ path, releaseId: waiting.id, scheduledAt: waiting.scheduledAt, changed }] },
    });

  it("says it changed since it was scheduled, under its time and beside the file", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);

    heldAs(true);
    setQueryData(keys.schedules(waiting.siteId), { items: [waiting] });
    document.body.append(container);
    await act(async () => root.render(createElement(RawIntlProvider, { value: currentIntl() }, createElement(ScheduledList, { siteId: waiting.siteId }))));

    expect(container.querySelector(".scheduled-item__main > .scheduled-item__changed")?.textContent).toBe("Changed since it was scheduled");
    await act(async () => container.querySelector<HTMLButtonElement>(".scheduled-item__meta button")!.click());

    expect(container.querySelector(".scheduled-item__files .scheduled-item__changed")?.textContent).toBe("Changed since it was scheduled");
    await act(async () => root.unmount());
    container.remove();
  });

  it("says nothing of the kind while its files are as scheduled", () => {
    heldAs(false);
    document.body.innerHTML = render(waiting);

    expect(document.querySelector(".scheduled-item__changed")).toBeNull();
  });
});
