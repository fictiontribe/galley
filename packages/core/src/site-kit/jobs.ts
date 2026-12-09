/**
 * "Set it up for me" as a job: returned at once, its steps reported as
 * `job` events in plain words, its end kept for a while so a reload can
 * still ask how it went.
 */
import { createJobTracker } from "../site/jobs";
import type { SiteKitStep } from "../api";
import type { EventBus, Job, SiteService } from "../types";
import { runSiteKitSetup } from "./setup";
import { saidOf } from "../errors";
import { english, say } from "../messages/said";
import { speak } from "../messages/language";

export interface SiteKitJobs {
  /** `only`: just these steps (and the kit files they need) — "Also publish a version AI assistants can read". */
  start(site: SiteService, options?: { captureAddress?: string | null; captureReachable?: boolean; build?: boolean; only?: Array<SiteKitStep["id"]> }): Job;
  get(id: string): Job | null;
  dispose(): void;
}

/** The last lines of a build's output: enough to see what failed. */
const tail = (text: string) => text.split("\n").slice(-40).join("\n");

export function createSiteKitJobs(events: EventBus): SiteKitJobs {
  const jobs = createJobTracker(events);
  const running = new Map<string, string>();

  return {
    start(site, options = {}) {
      const already = running.get(site.id);
      const current = already ? jobs.get(already) : null;

      // One set-up per site at a time: pressing again follows the one under way.
      if (current && current.state === "running") return current;
      const label = options.only
        ? /* i18n: The label of the job (in the activity tray) that turns on the version of the site AI assistants can read. */ say({ id: "r98pvrld", defaultMessage: "Publishing a version AI assistants can read" })
        : /* i18n: The label of the job (in the activity tray) of “Set it up for me” in Forms and Scripts. */ say({ id: "gbsrkev6", defaultMessage: "Setting up forms and scripts" });
      const job = jobs.start("kit-setup", speak(label));

      // i18n: The first progress line of “Set it up for me” (Forms and Scripts).
      const reading = say({ id: "fxzznsb5", defaultMessage: "Reading the site" });

      job.update({ siteId: site.id, progress: 0, detail: speak(reading) });
      running.set(site.id, job.id);
      void (async () => {
        try {
          const outcome = await runSiteKitSetup(site, {
            ...options,
            progress: { step: (label, progress) => job.update({ detail: speak(label), progress }) },
          });
          const changed = outcome.written.length;
          // Steps left are told only once something was written.
          const left = changed === 0 ? 0 : outcome.status.steps.filter((step) => step.state === "left").length;
          const build = !outcome.build ? "none" : outcome.build.ok ? "builds" : "broken";
          /* i18n: The last line of “Set it up for me” (Forms and Scripts), in the activity tray: how many files wait in
             Proof (the review screen), how many of its steps are left for a person to finish, and whether the site
             still builds. {changed} is a number of files, {left} a number of steps; {build} is builds or broken when
             the site was built afterwards. Discard is the Proof button that takes changes back. */
          const done = say(
            {
              id: "mg2612m1",
              defaultMessage:
                "{changed, plural, =0 {Nothing needed changing.} one {# file is waiting in Proof.} other {# files are waiting in Proof.}}{left, plural, =0 {} =1 { One step is left to finish.} other { # steps are left to finish.}}{build, select, broken { The site’s build reports a problem now; Discard in Proof takes the changes back.} builds { The site still builds.} other {}}",
            },
            { changed, left, build },
          );

          job.finish("done", { progress: 1, detail: speak(done), ...(outcome.build && !outcome.build.ok ? { output: tail(outcome.build.output) } : {}) });
        } catch (error) {
          job.finish("error", { detail: speak(saidOf(error, english(error instanceof Error ? error.message : String(error)))) });
        } finally {
          if (running.get(site.id) === job.id) running.delete(site.id);
        }
      })();
      return job.snapshot();
    },
    get: (id) => jobs.get(id),
    dispose: () => jobs.dispose(),
  };
}
