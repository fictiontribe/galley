/**
 * What the Forms and Scripts screens show on a site without the site kit:
 * "Set it up for me" — one button that adds the kit as pending changes —
 * and, when part of the site's code is too unusual to change without
 * guessing, exactly what is left and two ways to finish it.
 */
import { useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import type { SiteKitStatus, SiteKitStep } from "@galley/core/api";
import type { Job } from "@galley/core/types";
import { errorShape } from "@/lib/api";
import { useHostedInstall, useMeta } from "@/lib/stores/meta";
import { useJob, useShowingJob } from "@/lib/stores/jobs";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { Button, EmptyState, ErrorState, ProofMark, Skeleton, Spinner, buttonClass } from "@/ui";
import { editorAddress } from "@/features/inbox/reach";
import { docsPage } from "../logic/locate";
import { useAllowBuild, useAssistantPanel, useAssistantReady } from "./assistant";
import { splitSteps, startKitSetup, useKitStatus } from "./kit";
import { SettingsLink } from "@/features/accounts/SettingsLink";
import { useMayBuild } from "@/lib/may";
import { message, type Descriptor } from "@/lib/intl";

/** Where the assistant would be offered to finish the set-up, for someone whose role doesn't include build mode. */
/* i18n: Forms and Scripts, site kit set-up: in place of “Ask the assistant to finish it”, for a Contributor (whose role
   doesn't include build mode). Editor and owner are roles. */
export const FINISH_BY_OTHERS = message({ id: "fa5t0mo1", defaultMessage: "An editor or owner can finish it with the assistant." });
/** Where "Set it up for me" would be, for someone whose role doesn't include build mode. */
/* i18n: Forms and Scripts, site kit set-up: in place of the “Set it up for me” button, for a Contributor (whose role
   doesn't include build mode); it follows a sentence saying why the site needs the site kit. Editor and owner are roles. */
export const SET_UP_BY_OTHERS = message({ id: "vw30mowv", defaultMessage: "Setting it up changes the site’s code. An editor or owner can do it." });

export interface SetupStateProps {
  feature: "forms" | "scripts";
}

const WORDS: Record<SetupStateProps["feature"], { title: Descriptor; need: Descriptor; body: Descriptor; left: Descriptor }> = {
  forms: {
    // i18n: Forms, on a site without the site kit: the heading.
    title: message({ id: "lt7xxoo1", defaultMessage: "This site doesn’t have forms yet." }),
    // i18n: Forms, on a site without the site kit: why it is needed, for a Contributor; a sentence saying an editor or owner can set it up follows.
    need: message({ id: "hmmrmc7w", defaultMessage: "Forms are files the site’s own pages show, so the site needs the site kit first." }),
    /* i18n: Forms, on a site without the site kit: under the heading. “Set it up for me” is the button below; “Contact” is
       the name of the first form it adds; Proof is the screen of changes waiting to be published. */
    body: message({ id: "ee5adfjl", defaultMessage: "Forms are files the site’s own pages show, so the site needs the site kit first. Set it up for me adds it, with a first “Contact” form, as changes you check in Proof." }),
    // i18n: Forms: the heading when the site kit's set-up did all it could and some parts are left for a developer or the assistant.
    left: message({ id: "qm9mrldq", defaultMessage: "Forms are nearly set up." }),
  },
  scripts: {
    // i18n: Scripts, on a site without the site kit: the heading.
    title: message({ id: "nm9btpr3", defaultMessage: "This site doesn’t manage its scripts here yet." }),
    // i18n: Scripts, on a site without the site kit: why it is needed, for a Contributor; a sentence saying an editor or owner can set it up follows.
    need: message({ id: "gujs016v", defaultMessage: "Scripts are kept in one setup file the site reads when it builds, so the site needs the site kit first." }),
    /* i18n: Scripts, on a site without the site kit: under the heading. “Set it up for me” is the button below; Proof is
       the screen of changes waiting to be published. */
    body: message({ id: "wqqiue71", defaultMessage: "Scripts are kept in one setup file the site reads when it builds, so the site needs the site kit first. Set it up for me adds it as changes you check in Proof." }),
    // i18n: Scripts: the heading when the site kit's set-up did all it could and some parts are left for a developer or the assistant.
    left: message({ id: "nztx0ac2", defaultMessage: "Scripts are nearly set up." }),
  },
};

function StepList({ steps }: { steps: SiteKitStep[] }) {
  return (
    <ul className="kit-setup__steps">
      {steps.map((step) => (
        <li key={step.id} className={`kit-setup__step kit-setup__step--${step.state}`}>
          <span className="kit-setup__step-label">{step.label}</span>
          {step.state === "left" && step.detail ? <span className="kit-setup__step-detail">{step.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function DeveloperSteps({ steps }: { steps: SiteKitStep[] }) {
  const intl = useIntl();
  const snippets = steps.filter((step) => step.snippet);
  if (snippets.length === 0) return null;
  return (
    <details className="app-details kit-setup__dev">
      <summary>{/* i18n: Forms and Scripts, site kit set-up: a folded section with the code a developer would add by hand. */ intl.formatMessage({ id: "cxsi3nr1", defaultMessage: "For developers" })}</summary>
      {snippets.map((step) => (
        <div key={step.id} className="kit-setup__snippet">
          <p className="g-field__key">{step.snippet!.file}</p>
          <pre className="kit-embed__code">
            <code>{step.snippet!.code}</code>
          </pre>
        </div>
      ))}
    </details>
  );
}

/** The set-up as it runs: the step under way, in the engine's words. */
function Running({ detail }: { detail: string | undefined }) {
  const intl = useIntl();
  return (
    <EmptyState
      mark="caret"
      // i18n: Forms and Scripts: the heading while the site kit's set-up runs (it sets up both).
      title={intl.formatMessage({ id: "epc2sm4d", defaultMessage: "Setting up forms and scripts…" })}
      body={detail ?? /* i18n: Forms and Scripts: under the set-up's heading until it says which step it is on. */ intl.formatMessage({ id: "nt1yy1y1", defaultMessage: "Reading the site" })}
    >
      <div className="kit-setup__working" role="status">
        <Spinner
          // i18n: Forms and Scripts: screen reader label of the spinner while the site kit's set-up runs.
          label={intl.formatMessage({ id: "wwrhjydi", defaultMessage: "Setting up" })}
        />
      </div>
    </EmptyState>
  );
}

/** What a site needs before this screen can work, and the one button that does it. */
export function SetupState({ feature }: SetupStateProps) {
  const intl = useIntl();
  const navigate = useNavigate();
  const siteId = useSite((s) => s.detail?.id ?? "");
  const docsUrl = useMeta((s) => s.meta?.brand.docsUrl);
  const hosted = useHostedInstall();
  const ready = useAssistantReady();
  const allowBuild = useAllowBuild();
  const mayBuild = useMayBuild();
  const show = useAssistantPanel((s) => s.show);
  const status = useKitStatus(siteId);
  const [jobId, setJobId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const job = useJob(jobId);
  const words = WORDS[feature];
  const running = starting || (jobId !== null && (job === null || job.state === "running"));
  useShowingJob(jobId, running);

  // When the set-up ends the site is read again (the screens switch over by themselves); say how it went.
  const ended = (done: Job) => {
    if (done.state === "error") {
      notify({
        tone: "danger",
        // i18n: Toast title when the site kit's set-up (forms and scripts) failed.
        title: intl.formatMessage({ id: "byko9k0s", defaultMessage: "Couldn’t set up forms and scripts" }),
        body: done.detail ?? /* i18n: Toast body when the site kit's set-up failed without saying why. */ intl.formatMessage({ id: "tqv8w5py", defaultMessage: "Nothing was changed." }),
      });
      return;
    }
    notify({
      tone: done.output ? "warning" : "success",
      // i18n: Toast title when the site kit's set-up has finished; its changes wait in Proof.
      title: intl.formatMessage({ id: "lb0ffi7k", defaultMessage: "Forms and scripts are set up" }),
      body: done.detail,
      ...(done.output ? { detail: done.output } : {}),
      action: { label: /* i18n: Toast button that opens Proof, the screen of changes waiting to be published. Short. */ intl.formatMessage({ id: "zfkbs5gj", defaultMessage: "Open Proof" }), onClick: () => navigate(`/sites/${siteId}/proof`) },
      duration: 12000,
    });
  };

  const run = async () => {
    setStarting(true);
    try {
      const started = await startKitSetup(siteId, ended);
      setJobId(started.id);
    } catch (error) {
      notify({ tone: "danger", title: /* i18n: Toast title when the site kit's set-up couldn't start; the body is the server's reason. */ intl.formatMessage({ id: "cvdenpia", defaultMessage: "Couldn’t set up forms and scripts" }), body: errorShape(error).message });
    } finally {
      setStarting(false);
    }
  };

  if (running) return <Running detail={job?.detail} />;
  if (status.loading || !siteId) return <Skeleton lines={4} height={14} />;
  if (!status.data) {
    return (
      <ErrorState
        // i18n: Forms and Scripts: when the site kit's status couldn't be read; a Try again button follows.
        title={intl.formatMessage({ id: "w0atw1mc", defaultMessage: "Couldn’t check this site’s set-up" })}
        error={status.error}
        onRetry={() => void status.refetch()}
      />
    );
  }
  const kit: SiteKitStatus = status.data;
  const docs = docsPage(docsUrl, feature);

  if (!kit.supported) {
    const guide = docsPage(docsUrl, "adapters");
    return (
      <EmptyState
        mark="pilcrow"
        // i18n: Forms and Scripts, on a site that isn't built with Astro: the heading. The server's reason follows.
        title={intl.formatMessage({ id: "njfqcg4n", defaultMessage: "The site kit is for Astro sites today." })}
        body={kit.reason}
        actions={
          guide ? (
            <a className={buttonClass("secondary")} href={guide} target="_blank" rel="noreferrer">
              {/* i18n: Forms and Scripts: link to the documentation on adapting other kinds of site. */ intl.formatMessage({ id: "xzdane87", defaultMessage: "Read the adapter guide" })}
            </a>
          ) : null
        }
      />
    );
  }
  const { ready: todo, left } = splitSteps(kit);
  const docsLink = docs ? (
    <a className={buttonClass("secondary")} href={docs} target="_blank" rel="noreferrer">
      {/* i18n: Forms and Scripts: link to the documentation on adding the site kit by hand. */ intl.formatMessage({ id: "x26xq059", defaultMessage: "How a developer does it" })}
    </a>
  ) : null;
  const askAssistant =
    ready && allowBuild && kit.assistantRequest ? (
      <Button variant="secondary" icon="chat" onClick={() => show({ draft: kit.assistantRequest, mode: "build" })}>
        {/* i18n: Forms and Scripts: button that opens the assistant with a request to finish the site kit's set-up. */ intl.formatMessage({ id: "a91s5w3t", defaultMessage: "Ask the assistant to finish it" })}
      </Button>
    ) : null;

  // Nothing set-up can still do: say what's left, and offer the two ways to finish it.
  if (todo.length === 0 && left.length > 0) {
    return (
      <EmptyState
        mark="caret"
        title={intl.formatMessage(words.left)}
        body={
          /* i18n: Forms and Scripts: under “… are nearly set up.”, before the list of parts the set-up left. {count} is
             how many; the colon introduces the list. */ intl.formatMessage(
            { id: "g537yoi7", defaultMessage: "Set-up did everything it could without guessing. {count, plural, one {One part of the site’s code is} other {# parts of the site’s code are}} left:" },
            { count: left.length },
          )
        }
        actions={
          <>
            {askAssistant}
            {docsLink}
          </>
        }
      >
        <StepList steps={left} />
        {!mayBuild && kit.buildAllowed && kit.assistantRequest ? <p className="g-hint">{intl.formatMessage(FINISH_BY_OTHERS)}</p> : null}
        <DeveloperSteps steps={left} />
      </EmptyState>
    );
  }
  if (!kit.buildAllowed) {
    return (
      <EmptyState
        mark="pilcrow"
        title={intl.formatMessage(words.title)}
        /* i18n: Forms and Scripts, on a site whose settings keep build mode off. “Allow build mode” is a switch in Site
           settings › Assistant (a screen and its section). */
        body={intl.formatMessage({ id: "qcrrojcn", defaultMessage: "Setting it up changes the site’s code, and this site’s settings turn that off. Turn on “Allow build mode” in Site settings › Assistant, or have a developer add the site kit by hand." })}
        actions={
          <>
            <SettingsLink route="PUT /api/sites/:siteId/config" className={buttonClass("secondary")} to={`/sites/${siteId}/settings#assistant`}>
              {/* i18n: Forms and Scripts: link to Site settings, at its Assistant section (a screen and its section). */ intl.formatMessage({ id: "j6osxoi4", defaultMessage: "Open Site settings › Assistant" })}
            </SettingsLink>
            {docsLink}
          </>
        }
      />
    );
  }
  // The set-up writes the site's code (build mode): for someone whose role doesn't include that, say who does it instead of offering it.
  if (!mayBuild) {
    return (
      <EmptyState mark="pilcrow" title={intl.formatMessage(words.title)} body={`${intl.formatMessage(words.need)} ${intl.formatMessage(SET_UP_BY_OTHERS)}`} actions={docsLink}>
        <StepList steps={[...todo, ...left]} />
      </EmptyState>
    );
  }
  return (
    <EmptyState
      mark="pilcrow"
      title={intl.formatMessage(words.title)}
      body={intl.formatMessage(words.body)}
      actions={
        <>
          <Button
            variant="secondary"
            icon="plus"
            busy={starting}
            // i18n: Forms and Scripts: the “Set it up for me” button while the set-up starts.
            busyLabel={intl.formatMessage({ id: "gpn9bnuk", defaultMessage: "Starting…" })}
            onClick={() => void run()}
          >
            {/* i18n: Forms and Scripts: button that adds the site kit to the site, as changes waiting in Proof. */ intl.formatMessage({ id: "qy7krxeq", defaultMessage: "Set it up for me" })}
          </Button>
          {docsLink}
        </>
      }
    >
      <StepList steps={[...todo, ...left]} />
      {left.length > 0 ? (
        <p className="g-hint">
          {/* i18n: Forms and Scripts: under the list of the set-up's steps, when some are marked as left. */ intl.formatMessage({ id: "t4w7gopo", defaultMessage: "The parts marked as left need a developer or the assistant afterwards; set-up won’t guess at them." })}
        </p>
      ) : null}
      {feature === "forms" ? (
        <p className="g-hint kit-setup__inbox">
          {kit.inbox.reachable && kit.inbox.address
            ? /* i18n: Forms, before the site kit's set-up: where the live site's forms will send. {address} is this app's inbox address. */ intl.formatMessage(
                { id: "dd80ri98", defaultMessage: "The live site’s forms will send to this app’s inbox at {address}." },
                { address: kit.inbox.address },
              )
            : hosted
              ? kit.inbox.address
                ? /* i18n: Forms, before the site kit's set-up, on a hosted editor whose address isn't public. {address} is the
                     editor's address, such as https://cms.localhost. The Forms screen is this screen once the kit is in. */ intl.formatMessage(
                    { id: "kbbw6ibk", defaultMessage: "Forms in the preview send to this editor’s inbox. This editor’s address, {address}, isn’t one visitors’ browsers can reach, so the Forms screen then asks where the live site should send submissions." },
                    { address: editorAddress(kit.inbox.address) },
                  )
                : /* i18n: Forms, before the site kit's set-up, on a hosted editor whose address isn't public. The Forms screen
                     is this screen once the kit is in. */ intl.formatMessage({
                    id: "raytp9r4",
                    defaultMessage: "Forms in the preview send to this editor’s inbox. This editor’s address isn’t one visitors’ browsers can reach, so the Forms screen then asks where the live site should send submissions.",
                  })
              : /* i18n: Forms, before the site kit's set-up, when this app runs on a computer of one's own. “Where it goes” is
                   the section of each form that says where its submissions are sent. */ intl.formatMessage({
                  id: "lnu19gnm",
                  defaultMessage: "Forms in the preview send to this app’s inbox. Visitors can’t reach it from this computer, so each form’s Where it goes says where else the live site can send.",
                })}
        </p>
      ) : null}
    </EmptyState>
  );
}

/** On a screen that works already: a part of the set-up still left (the scripts in the layout), with the same two ways to finish. */
export function SetupLeftNotice({ step }: { step: SiteKitStep["id"] }) {
  const intl = useIntl();
  const siteId = useSite((s) => s.detail?.id ?? "");
  const status = useKitStatus(siteId);
  const ready = useAssistantReady();
  const allowBuild = useAllowBuild();
  const mayBuild = useMayBuild();
  const show = useAssistantPanel((s) => s.show);
  const left = status.data?.steps.find((candidate) => candidate.id === step && candidate.state === "left");
  if (!left || !status.data) return null;
  return (
    <div className="kit-callout" role="note">
      <ProofMark kind="bang" className="kit-callout__mark" />
      <div className="kit-callout__main">
        <p className="kit-callout__title">
          {/* i18n: Scripts: a notice when one step of the site kit's set-up is still left. {step} is that step's name in lower case, such as “scripts in the layout”. */ intl.formatMessage(
            { id: "zsvm42v0", defaultMessage: "One part of the set-up is left: {step}" },
            { step: left.label.toLowerCase() },
          )}
        </p>
        {left.detail ? (
          <p className="kit-callout__body">
            {left.detail}{" "}
            {/* i18n: Scripts: after the sentence saying what is left of the site kit's set-up. */ intl.formatMessage({ id: "oi5hecx2", defaultMessage: "Until then, nothing here loads on the site’s pages." })}
          </p>
        ) : null}
        <DeveloperSteps steps={[left]} />
        {ready && allowBuild && status.data.assistantRequest ? (
          <div className="kit-callout__actions">
            <Button size="sm" variant="secondary" icon="chat" onClick={() => show({ draft: status.data!.assistantRequest, mode: "build" })}>
              {/* i18n: Scripts: button in the notice of a set-up step left; opens the assistant with a request to finish it. */ intl.formatMessage({ id: "r298h307", defaultMessage: "Ask the assistant to finish it" })}
            </Button>
          </div>
        ) : !mayBuild && status.data.buildAllowed && status.data.assistantRequest ? (
          <p className="kit-callout__body">{intl.formatMessage(FINISH_BY_OTHERS)}</p>
        ) : null}
      </div>
    </div>
  );
}
