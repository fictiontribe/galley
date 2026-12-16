// @vitest-environment happy-dom
/**
 * A failed scheduled release offers Try again. One whose changes were
 * published and only the deploy failed says the live site wasn't updated, and
 * can't be rescheduled or put back.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RawIntlProvider } from "react-intl";
import { describe, expect, it } from "vitest";
import type { ScheduledRelease } from "@galley/core/schedules/types";
import { ScheduledList } from "@/features/proof/ScheduledList";
import { currentIntl } from "@/lib/intl";
import { setQueryData } from "@/lib/query";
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
  it("are Try again, Reschedule and Put back in Proof when its publish failed", () => {
    expect(buttonsFor({ ...release, failedStep: "publish", error: "Publishing was refused." })).toEqual(["Try again", "Reschedule", "Put back in Proof"]);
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
