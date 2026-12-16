/** A failed scheduled release offers Try again; one whose changes went live and only the deploy failed can't be rescheduled or put back. */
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

function buttonsFor(item: ScheduledRelease): string[] {
  setQueryData(keys.schedules(item.siteId), { items: [item] });
  const html = renderToStaticMarkup(createElement(RawIntlProvider, { value: currentIntl() }, createElement(ScheduledList, { siteId: item.siteId })));

  return [...html.matchAll(/<button[^>]*>(?:<[^>]+>)*([^<]+)/g)].map((match) => match[1]!.trim()).filter((label) => !/files?$/.test(label));
}

describe("a failed scheduled release's actions", () => {
  it("are Try again, Reschedule and Put back in Proof when its publish failed", () => {
    expect(buttonsFor({ ...release, failedStep: "publish", error: "Publishing was refused." })).toEqual(["Try again", "Reschedule", "Put back in Proof"]);
  });

  it("are Try again alone when its changes are live and only the deploy failed", () => {
    expect(buttonsFor({ ...release, failedStep: "deploy", commit: "abc1234", error: "The site's build failed." })).toEqual(["Try again"]);
  });
});
