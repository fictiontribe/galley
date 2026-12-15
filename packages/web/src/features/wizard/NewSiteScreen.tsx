import { assistantConnected } from "@/lib/assistant-connected";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate } from "react-router-dom";
import { useTopBar } from "@/app/chrome";
import { useNoSiteOpen } from "@/app/Frames";
import { useChatUi } from "@/features/chat/store";
import { api, errorShape } from "@/lib/api";
import { currentIntl, message, type Descriptor } from "@/lib/intl";
import { useQuery } from "@/lib/query";
import { useJob, useJobs, useShowingJob } from "@/lib/stores/jobs";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Button, ErrorState, Logo, ProofMark, Spinner, buttonClass } from "@/ui";
import { briefMessage, emptyDraft, stepProblem, stepsFor, toBrief, type BriefDraft, type WizardStep } from "./brief";
import { AboutStep, CreateStep, NameStep, StarterStep, StyleStep } from "./steps";
import "./wizard.css";

const SAVED = "galley.newSite";
const STEP_LABEL: Record<WizardStep, Descriptor> = {
  // i18n: New-site steps: name of the step where the site gets its name, in the numbered list of steps. Keep it short.
  name: message({ id: "heyocxy2", defaultMessage: "Name" }),
  // i18n: New-site steps: name of the step where a starter (a ready-made site to begin from) is chosen. Starter is a glossary term. Keep it short.
  starter: message({ id: "f7rfpqm0", defaultMessage: "Starter" }),
  // i18n: New-site steps: name of the step that asks what the organization is and does. Keep it short.
  about: message({ id: "dcgqkkkf", defaultMessage: "About" }),
  // i18n: New-site steps: name of the step for the site's tone of voice, pages and brand color. Keep it short.
  style: message({ id: "jz32zowt", defaultMessage: "Sound and look" }),
  // i18n: New-site steps: name of the last step, where the site is created. Keep it short.
  create: message({ id: "n8to1khu", defaultMessage: "Create" }),
};

function loadDraft(): BriefDraft {
  try {
    const raw = sessionStorage.getItem(SAVED);
    return raw ? { ...emptyDraft(), ...(JSON.parse(raw) as Partial<BriefDraft>) } : emptyDraft();
  } catch {
    return emptyDraft();
  }
}

/** Following the create job, then opening the editor with the assistant already building. */
function Progress({ jobId, draft, withBrief, onBack }: { jobId: string; draft: BriefDraft; withBrief: boolean; onBack: () => void }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const job = useJob(jobId);
  useShowingJob(jobId);
  const opened = useRef(false);

  useEffect(() => {
    if (!job || job.state !== "done" || !job.siteId || opened.current) return;
    opened.current = true;
    const siteId = job.siteId;
    useJobs.getState().dismiss(job.id);
    sessionStorage.removeItem(SAVED);
    if (job.reason === "install-failed" && job.detail) {
      notify({
        tone: "warning",
        // i18n: Toast title when a new site was made but one thing went wrong; the body is the server's sentence about it.
        title: currentIntl().formatMessage({ id: "zywrfj6e", defaultMessage: "Created, with one problem" }),
        body: job.detail,
      });
    }
    const open = () => navigate(`/sites/${siteId}/edit`);
    // Starting from WordPress: the content comes from the old site, so the next stop is the import.
    if (draft.fromWordPress) {
      navigate(`/sites/${siteId}/import?from=new`);
      return;
    }
    if (!withBrief) {
      useChatUi.getState().setThread(siteId, null);
      open();
      return;
    }
    // The first conversation is the build itself: build mode, started from the brief.
    const brief = toBrief(draft);
    void (async () => {
      try {
        const title = currentIntl().formatMessage(
          // i18n: Title given to the assistant conversation that builds a new site, saved with it and shown in the assistant's list of conversations. {name} is the new site's name.
          { id: "s0q2uok5", defaultMessage: "Build {name}" },
          { name: draft.name.trim() },
        );
        const thread = await api("POST /api/sites/:siteId/threads", { params: { siteId }, body: { mode: "build", title } });
        useChatUi.getState().setThread(siteId, thread.id);
        useChatUi.getState().confirmBuild(siteId);
        await api("POST /api/sites/:siteId/threads/:threadId/messages", { params: { siteId, threadId: thread.id }, body: { text: briefMessage(brief), mode: "build", brief } });
      } catch (error) {
        const intl = currentIntl();
        notify({
          tone: "warning",
          // i18n: Toast title when a new site was made but the assistant's first build from the brief couldn't start.
          title: intl.formatMessage({ id: "wrjynqhq", defaultMessage: "The site is ready, but the assistant didn’t start" }),
          body: intl.formatMessage(
            // i18n: Toast body under “The site is ready, but the assistant didn’t start”. {reason} is the server's sentence saying why.
            { id: "isnpbz8g", defaultMessage: "{reason} You can ask it from the editor." },
            { reason: errorShape(error).message },
          ),
        });
      }
      open();
    })();
  }, [job, draft, withBrief, navigate]);

  if (job?.state === "error") {
    return (
      <div className="wizard-progress">
        <ErrorState
          title={/* i18n: Error title when making a new site failed. */ intl.formatMessage({ id: "k8552fd0", defaultMessage: "Couldn’t create the site" })}
          message={job.detail ?? /* i18n: Error text when making a new site failed and the server said nothing more. Starter is a glossary term. */ intl.formatMessage({ id: "qkf5lnmy", defaultMessage: "The starter couldn’t be copied." })}
          onRetry={onBack}
          retryLabel={/* i18n: Button under the error that goes back to the new-site steps, with what was typed kept. Brief is a glossary term. Keep it short. */ intl.formatMessage({ id: "yj697kzm", defaultMessage: "Back to the brief" })}
        />
      </div>
    );
  }
  const progress = job?.progress ?? 0;
  const phases = [
    {
      // i18n: First phase in the list shown while a new site is made. Starter is a glossary term.
      label: intl.formatMessage({ id: "ssu8rnh9", defaultMessage: "Copying the starter" }),
      done: progress >= 0.3,
    },
    {
      // i18n: Second phase in the list shown while a new site is made: its packages are installed.
      label: intl.formatMessage({ id: "jajs1nbz", defaultMessage: "Installing what the site needs" }),
      done: job?.state === "done",
      active: progress >= 0.3,
    },
    {
      label: draft.fromWordPress
        ? /* i18n: Last phase in the list shown while a new site is made, when its content comes from a WordPress site. */ intl.formatMessage({ id: "y8do5gj7", defaultMessage: "Opening the WordPress import" })
        : withBrief
          ? /* i18n: Last phase in the list shown while a new site is made, when the assistant builds it from the brief. */ intl.formatMessage({ id: "q5pdf6v7", defaultMessage: "Opening the editor and starting the assistant" })
          : /* i18n: Last phase in the list shown while a new site is made. */ intl.formatMessage({ id: "p5q9qn4m", defaultMessage: "Opening the editor" }),
      done: false,
      active: job?.state === "done",
    },
  ];
  return (
    <div className="wizard-progress" aria-busy="true">
      <p className="g-eyebrow">{/* i18n: Small label above the heading while a new site is made. Keep it short. */ intl.formatMessage({ id: "wucs6owy", defaultMessage: "New site" })}</p>
      <h1 className="wizard-title">
        {intl.formatMessage(
          // i18n: Heading while a new site is made. {name} is the site's name as typed.
          { id: "e7t75qjq", defaultMessage: "Setting up {name}…" },
          { name: draft.name.trim() },
        )}
      </h1>
      <p className="wizard-lede">
        {intl.formatMessage(
          /* i18n: Text under “Setting up {name}…”. The text between <link> and </link> is a link to Sites, the list of
             sites this app looks after (a glossary term). */
          { id: "m955wir4", defaultMessage: "The first install can take a few minutes. You can leave this screen; the site appears in <link>Sites</link> when it’s ready." },
          {
            link: (chunks) => (
              <Link className="g-link" to="/">
                {chunks}
              </Link>
            ),
          },
        )}
      </p>
      <ol className="wizard-phases">
        {phases.map((phase, index) => {
          const running = !phase.done && (index === 0 ? true : Boolean(phase.active));
          return (
            <li key={phase.label} className={phase.done ? "wizard-phase wizard-phase--done" : running ? "wizard-phase wizard-phase--running" : "wizard-phase"}>
              {phase.done ? (
                <ProofMark kind="caret" tone="insert" label={/* i18n: Screen reader label of the mark beside a finished phase while a new site is made. */ intl.formatMessage({ id: "bczvfgyd", defaultMessage: "Done" })} />
              ) : running ? (
                <Spinner label={/* i18n: Screen reader label of the spinner beside the phase under way while a new site is made. */ intl.formatMessage({ id: "id7hkd4l", defaultMessage: "Working" })} />
              ) : (
                <span className="wizard-phase__dot" aria-hidden="true" />
              )}
              <span>{phase.label}</span>
            </li>
          );
        })}
      </ol>
      <div
        className="app-progress"
        role="progressbar"
        aria-label={/* i18n: Screen reader name of the progress bar while a new site is made. */ intl.formatMessage({ id: "hmdrjftj", defaultMessage: "Setting up the site" })}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <span className="app-progress__bar" style={{ inlineSize: `${Math.max(4, Math.round(progress * 100))}%` }} />
      </div>
      {job?.detail ? <p className="wizard-detail g-mono">{job.detail}</p> : null}
    </div>
  );
}

/** The page around the wizard: a focused task, outside the app's frame, like first run. The product's name leads back to the sites. */
function Page({ children }: { children: ReactNode }) {
  const intl = useIntl();
  const product = useMeta((s) => s.meta?.brand.productName);
  useNoSiteOpen();
  return (
    <main className="wizard">
      <Link
        to="/"
        className="wizard__brand"
        aria-label={intl.formatMessage(
          // i18n: Screen reader name of the product's logo and name at the top of the new-site steps, a link back to Sites. {product} is the name of this app.
          { id: "oe5wvbzx", defaultMessage: "{product} — your sites" },
          { product: product ?? "" },
        )}
      >
        <Logo />
        <span className="g-brand__name">{product}</span>
      </Link>
      {children}
    </main>
  );
}

/** /new — a short brief, a starter copied, and the assistant builds the site while the preview fills in. */
export function NewSiteScreen() {
  const intl = useIntl();
  useTopBar({
    crumbs: [
      {
        // i18n: Window title of the new-site steps, where a new site is made from a starter and a short brief.
        label: intl.formatMessage({ id: "w3qleezw", defaultMessage: "New site" }),
      },
    ],
  });
  const starters = useQuery(keys.starters(), () => api("GET /api/starters"));
  const settings = useQuery(keys.settings(), () => api("GET /api/settings"));
  const keyReady = settings.data ? assistantConnected(settings.data) : null;
  const [draft, setDraft] = useState<BriefDraft>(loadDraft);
  const [step, setStep] = useState<WizardStep>("name");
  const [problem, setProblem] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [job, setJob] = useState<{ id: string; withBrief: boolean } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(SAVED, JSON.stringify(draft));
    } catch {
      // Not remembered across visits; the flow still works.
    }
  }, [draft]);
  useEffect(() => {
    const first = starters.data?.[0];
    if (first && !starters.data?.some((starter) => starter.id === draft.starter)) setDraft((current) => ({ ...current, starter: first.id }));
  }, [starters.data, draft.starter]);
  // Each step announces itself and takes focus at its heading, so keyboard and screen-reader users land in it.
  useEffect(() => heading.current?.focus(), [step]);

  const update = (patch: Partial<BriefDraft>) => {
    setProblem(null);
    setDraft((current) => ({ ...current, ...patch }));
  };
  const steps = stepsFor(draft, keyReady);
  // Whether there is a key can be known only after the first steps (or change): a step no longer in the flow gives way to its last.
  useEffect(() => {
    if (!steps.includes(step)) setStep(steps[steps.length - 1] ?? "name");
  }, [steps, step]);
  const index = steps.indexOf(step);
  const last = index === steps.length - 1;
  const next = () => {
    const issue = stepProblem(step, draft);
    if (issue) {
      setProblem(issue);
      return;
    }
    const following = steps[index + 1];
    if (following) setStep(following);
  };
  const back = () => {
    setProblem(null);
    const previous = steps[index - 1];
    if (previous) setStep(previous);
  };
  const withBrief = keyReady !== false && !draft.fromWordPress;

  const create = async () => {
    const issue = withBrief ? stepProblem("create", draft) : (stepProblem("name", draft) ?? stepProblem("starter", draft));
    if (issue) {
      setProblem(issue);
      return;
    }
    setCreating(true);
    try {
      const started = await api("POST /api/sites/create", { body: { name: draft.name.trim(), starter: draft.starter, ...(withBrief ? { brief: toBrief(draft) } : {}) } });
      useJobs.getState().upsert(started);
      setJob({ id: started.id, withBrief });
    } catch (error) {
      setProblem(errorShape(error).message);
    } finally {
      setCreating(false);
    }
  };

  if (job) {
    return (
      <Page>
        <Progress jobId={job.id} draft={draft} withBrief={job.withBrief} onBack={() => setJob(null)} />
      </Page>
    );
  }

  return (
    <Page>
      <div className="wizard-sheet">
        <ol className="wizard-steps" aria-label={/* i18n: Screen reader name of the numbered list of new-site steps. */ intl.formatMessage({ id: "hfu2bm5b", defaultMessage: "Steps" })}>
          {steps.map((item, at) => (
            <li key={item} className={at === index ? "wizard-step wizard-step--current" : at < index ? "wizard-step wizard-step--done" : "wizard-step"} aria-current={at === index ? "step" : undefined}>
              <span className="wizard-step__number">{at + 1}</span>
              <span className="wizard-step__label">{intl.formatMessage(STEP_LABEL[item])}</span>
            </li>
          ))}
        </ol>
        <form
          className="wizard-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (last) void create();
            else next();
          }}
        >
          {step === "name" ? <NameStep draft={draft} update={update} heading={heading} /> : null}
          {step === "starter" ? <StarterStep draft={draft} update={update} heading={heading} starters={starters} noKey={keyReady === false} /> : null}
          {step === "about" ? <AboutStep draft={draft} update={update} heading={heading} /> : null}
          {step === "style" ? <StyleStep draft={draft} update={update} heading={heading} /> : null}
          {step === "create" && !draft.fromWordPress ? <CreateStep draft={draft} heading={heading} /> : null}
          {step === "create" && draft.fromWordPress ? (
            <header className="wizard-head">
              <h1 ref={heading} tabIndex={-1} className="wizard-title">
                {intl.formatMessage(
                  // i18n: Heading of the last new-site step when the content comes from a WordPress site. {name} is the site's name as typed.
                  { id: "lau37u1d", defaultMessage: "Create {name}, then bring your WordPress site in" },
                  { name: draft.name.trim() },
                )}
              </h1>
              <p className="wizard-lede">
                {/* i18n: Text under “Create {name}, then bring your WordPress site in”. Starter is a glossary term. */ intl.formatMessage({
                  id: "dn5kh739",
                  defaultMessage: "The starter is copied first. Then you point at your WordPress site — its address or an export file — see what will come across, and bring it over.",
                })}
              </p>
            </header>
          ) : null}
          {problem ? (
            <p className="g-error-text wizard-problem" role="alert">
              <ProofMark kind="bang" />
              <span>{problem}</span>
            </p>
          ) : null}
          <div className="wizard-actions">
            {index > 0 ? (
              <Button type="button" variant="quiet" onClick={back}>
                {/* i18n: Button that goes back one new-site step. Keep it short. */ intl.formatMessage({ id: "u99aqba3", defaultMessage: "Back" })}
              </Button>
            ) : (
              <Link className={buttonClass("quiet", "md")} to="/">
                {/* i18n: Button on the first new-site step that leaves without making a site. Keep it short. */ intl.formatMessage({ id: "j3gx4xim", defaultMessage: "Not now" })}
              </Link>
            )}
            <span className="g-toolbar__spacer" />
            {!last ? (
              <Button type="submit" variant="primary">
                {/* i18n: Button that goes on to the next new-site step. Keep it short. */ intl.formatMessage({ id: "z7ks0b6e", defaultMessage: "Continue" })}
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                busy={creating}
                busyLabel={/* i18n: The last new-site step's button while the site is being made. Keep it short. */ intl.formatMessage({ id: "cqoch4hq", defaultMessage: "Creating…" })}
                disabled={withBrief && keyReady === null}
              >
                {draft.fromWordPress
                  ? /* i18n: Button on the last new-site step that makes the site, then opens the WordPress import. Keep it short. */ intl.formatMessage({ id: "uml2n5m4", defaultMessage: "Create and continue" })
                  : /* i18n: Button on the last new-site step that makes the site. Keep it short. */ intl.formatMessage({ id: "bygqd57k", defaultMessage: "Create the site" })}
              </Button>
            )}
          </div>
        </form>
      </div>
    </Page>
  );
}
