/**
 * "Also set them on Cloudflare": what it does and why, what the access key
 * needs, the plan before anything changes ("add 412, change 3, remove 9"),
 * progress while Cloudflare works through the list, the result, and a
 * re-check at any time. The key itself never reaches this screen — only
 * whether one is stored.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { CloudflareCheck, CloudflarePlan, CloudflareRedirectItem, RedirectsOverview } from "@galley/core/redirects-info";
import { CLOUDFLARE_KEY_URL } from "@galley/core/redirects-info";
import { api, errorShape } from "@/lib/api";
import { joinWords } from "@/lib/format";
import { message } from "@/lib/intl";
import { useJob, useJobs, useShowingJob } from "@/lib/stores/jobs";
import { notify } from "@/lib/stores/toasts";
import { Button, ConfirmDialog, Dialog, ErrorState, Field, Icon, Input, ProofMark, Spinner } from "@/ui";
import { redirectKeys, setOverview } from "./data";
import { cloudflareKeySteps } from "./words";
import { invalidate } from "@/lib/query";
import { useMaySiteSettings, useShows } from "@/lib/may";

/* i18n: Set the redirects on Cloudflare dialog: under the account ID and domains, for someone whose role doesn't
   include the site's settings, where they are kept. Owner is a role; “this editor” is this app, not the Editor role. */
export const CLOUDFLARE_SETTINGS_BY_OTHERS = message({ id: "kuxosxo4", defaultMessage: "They’re kept in the site’s settings: an owner of this editor can change them." });

type Step = "setup" | "plan" | "applying" | "done";

function ItemLine({ item }: { item: CloudflareRedirectItem }) {
  const intl = useIntl();

  return (
    <li className="g-mono">
      {item.subpath_matching
        ? /* i18n: Set the redirects on Cloudflare dialog: a redirect on Cloudflare's list that covers every address under {address} too. Its new address follows. */ intl.formatMessage(
            { id: "kxfpp1z7", defaultMessage: "{address} (and below)" },
            { address: item.source_url },
          )
        : item.source_url}{" "}
      → {item.target_url} <span className="g-faint">{item.status_code}</span>
    </li>
  );
}

/** Which of add, change and remove the plan has, for the headline's select. */
function steps(plan: CloudflarePlan): string {
  const key = [plan.add ? "add" : "", plan.change ? "change" : "", plan.remove ? "remove" : ""].filter(Boolean).join("_");
  return key || "none";
}

function PlanView({ plan }: { plan: CloudflarePlan }) {
  const intl = useIntl();
  const nothing = plan.list === "none" && plan.rule === "none";

  return (
    <div className="redir-plan">
      <p className="redir-plan__headline">
        {nothing
          ? /* i18n: Set the redirects on Cloudflare dialog: the plan's headline when Cloudflare already has the list. */ intl.formatMessage({ id: "scsr5l5j", defaultMessage: "Cloudflare already matches the list. Nothing to change." })
          : /* i18n: Set the redirects on Cloudflare dialog: the plan's headline, what applying it does to the redirects on Cloudflare. {steps} says which of adding, changing and removing it does; {add}, {change} and {remove} are how many redirects. */ intl.formatMessage(
              {
                id: "e5oq1l3q",
                defaultMessage:
                  "{steps, select, add {Add {add, number} on Cloudflare.} change {Change {change, number} on Cloudflare.} remove {Remove {remove, number} on Cloudflare.} add_change {Add {add, number}, change {change, number} on Cloudflare.} add_remove {Add {add, number}, remove {remove, number} on Cloudflare.} change_remove {Change {change, number}, remove {remove, number} on Cloudflare.} add_change_remove {Add {add, number}, change {change, number}, remove {remove, number} on Cloudflare.} other {No redirects to change on Cloudflare.}}",
              },
              { steps: steps(plan), add: plan.add, change: plan.change, remove: plan.remove },
            )}
      </p>
      <ul className="redir-plan__facts">
        <li>
          {plan.list === "create"
            ? /* i18n: Set the redirects on Cloudflare dialog, the plan: the redirect list it makes on Cloudflare. {name} is the list's name. */ intl.formatMessage(
                { id: "yolg8poa", defaultMessage: "A new redirect list, “{name}”, made by this app." },
                { name: plan.listName },
              )
            : plan.unchanged
              ? /* i18n: Set the redirects on Cloudflare dialog, the plan: the redirect list already on Cloudflare. {name} is its name; {count} how many of its redirects don't change. */ intl.formatMessage(
                  { id: "gf0hs3g8", defaultMessage: "The list “{name}”, made by this app: {count, plural, one {# stay as they are} other {# stay as they are}}." },
                  { name: plan.listName, count: plan.unchanged },
                )
              : /* i18n: Set the redirects on Cloudflare dialog, the plan: the redirect list already on Cloudflare. {name} is its name. */ intl.formatMessage(
                  { id: "i4fjkn19", defaultMessage: "The list “{name}”, made by this app." },
                  { name: plan.listName },
                )}
        </li>
        <li>
          {plan.rule === "create"
            ? /* i18n: Set the redirects on Cloudflare dialog, the plan: the Cloudflare rule it makes so the redirect list takes effect. */ intl.formatMessage({ id: "oqko42yr", defaultMessage: "One rule that turns the list on, for your account." })
            : plan.rule === "update"
              ? /* i18n: Set the redirects on Cloudflare dialog, the plan: the Cloudflare rule was changed outside this app and is restored. */ intl.formatMessage({ id: "iumxrb99", defaultMessage: "The rule that turns the list on is put back the way this app set it." })
              : /* i18n: Set the redirects on Cloudflare dialog, the plan: the Cloudflare rule needs no change. */ intl.formatMessage({ id: "fmsm2c1v", defaultMessage: "The rule that turns the list on is already there." })}
        </li>
        <li>
          {/* i18n: Set the redirects on Cloudflare dialog, the plan: the domains it applies to. {hostnames} is a list of domains (example.com and www.example.com). */ intl.formatMessage(
            { id: "j1m3olqp", defaultMessage: "For {hostnames}. Lists and rules this app didn’t make aren’t touched." },
            { hostnames: joinWords(plan.hostnames) },
          )}
        </li>
      </ul>
      {plan.examples.add.length ? (
        <details className="redir-plan__list" open={plan.add <= 5}>
          <summary>{/* i18n: Set the redirects on Cloudflare dialog, the plan: opens the redirects it adds. {count} is how many. Short. */ intl.formatMessage({ id: "z6wcjck1", defaultMessage: "Added ({count, number})" }, { count: plan.add })}</summary>
          <ul>{plan.examples.add.map((item) => <ItemLine key={item.source_url} item={item} />)}</ul>
        </details>
      ) : null}
      {plan.examples.change.length ? (
        <details className="redir-plan__list">
          <summary>{/* i18n: Set the redirects on Cloudflare dialog, the plan: opens the redirects it changes. {count} is how many. Short. */ intl.formatMessage({ id: "yqme4q2o", defaultMessage: "Changed ({count, number})" }, { count: plan.change })}</summary>
          <ul>{plan.examples.change.map((pair) => <ItemLine key={pair.after.source_url} item={pair.after} />)}</ul>
        </details>
      ) : null}
      {plan.examples.remove.length ? (
        <details className="redir-plan__list">
          <summary>{/* i18n: Set the redirects on Cloudflare dialog, the plan: opens the redirects it removes. {count} is how many. Short. */ intl.formatMessage({ id: "m0h4vqwo", defaultMessage: "Removed ({count, number})" }, { count: plan.remove })}</summary>
          <ul>{plan.examples.remove.map((item) => <ItemLine key={item.source_url} item={item} />)}</ul>
        </details>
      ) : null}
      {plan.skipped.length ? (
        <details className="redir-plan__list">
          <summary>
            {/* i18n: Set the redirects on Cloudflare dialog, the plan: opens the redirects Cloudflare can't take, each with why. {count} is how many. Short. */ intl.formatMessage(
              { id: "mwn37203", defaultMessage: "Can’t go on Cloudflare ({count, number})" },
              { count: plan.skipped.length },
            )}
          </summary>
          <ul>
            {plan.skipped.slice(0, 20).map((item) => (
              <li key={item.from}>
                <span className="g-mono">{item.from}</span> — {item.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {plan.notes.map((note) => (
        <p key={note} className="redir-plan__note">
          <Icon name="warning" /> {note}
        </p>
      ))}
    </div>
  );
}

function KeySteps() {
  const intl = useIntl();

  return (
    <div className="redir-key">
      <ol className="redir-key__steps">
        {cloudflareKeySteps().map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <a className="app-link-button" href={CLOUDFLARE_KEY_URL} target="_blank" rel="noopener noreferrer">
        {/* i18n: Set the redirects on Cloudflare dialog: link to Cloudflare's dashboard page for access keys. API Tokens is that page's name on Cloudflare: use the name Cloudflare shows in your language. */ intl.formatMessage({ id: "iwz5krp0", defaultMessage: "Open Cloudflare’s API Tokens page" })} <Icon name="external" />
      </a>
    </div>
  );
}

export function CloudflareDialog({ siteId, open, onClose, overview }: { siteId: string; open: boolean; onClose: () => void; overview: RedirectsOverview }) {
  const intl = useIntl();
  const summary = overview.cloudflare!;
  // The account and domains are kept in the site's settings file: shown, not changed, by someone whose role doesn't include it.
  const maySettings = useMaySiteSettings();
  const showsOnline = useShows()("online");
  const [step, setStep] = useState<Step>("setup");
  const [account, setAccount] = useState(summary.account ?? "");
  const [hostnames, setHostnames] = useState(summary.hostnames.join(", "));
  const [plan, setPlan] = useState<CloudflarePlan | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState<string | null>(summary.jobId);
  const [check, setCheck] = useState<CloudflareCheck | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const job = useJob(jobId);
  const permission = Boolean(error) && errorShape(error).code === "forbidden";

  useShowingJob(jobId, open && step === "applying");
  useEffect(() => {
    if (!open) return;
    setStep(summary.jobId && useJobs.getState().jobs.find((candidate) => candidate.id === summary.jobId)?.state === "running" ? "applying" : "setup");
    setAccount(summary.account ?? "");
    setHostnames(summary.hostnames.join(", "));
    setPlan(null);
    setError(null);
    setCheck(null);
  }, [open]);
  useEffect(() => {
    if (step === "applying" && job && job.state !== "running") {
      setStep("done");
      invalidate(redirectKeys.all(siteId));
    }
  }, [job, step, siteId]);

  const domains = hostnames
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean);
  const changed = (summary.accountFrom !== "deploy" && account.trim() !== (summary.account ?? "")) || domains.join(",") !== summary.hostnames.join(",");

  const seePlan = async () => {
    setBusy(true);
    setError(null);
    try {
      if (changed) {
        setOverview(
          siteId,
          await api("PUT /api/sites/:siteId/redirects/settings", {
            params: { siteId },
            body: { cloudflare: { ...(summary.accountFrom !== "deploy" ? { account: account.trim() || null } : {}), hostnames: domains } },
          })
        );
      }
      setPlan(await api("POST /api/sites/:siteId/redirects/cloudflare/plan", { params: { siteId } }));
      setStep("plan");
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const started = await api("POST /api/sites/:siteId/redirects/cloudflare/apply", { params: { siteId }, body: { planId: plan.id } });

      useJobs.getState().upsert(started);
      setJobId(started.id);
      setStep("applying");
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  const recheck = async () => {
    setBusy(true);
    try {
      setCheck(await api("POST /api/sites/:siteId/redirects/cloudflare/check", { params: { siteId } }));
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const footer =
    step === "setup" ? (
      <>
        <Button variant="secondary" onClick={onClose}>
          {/* i18n: Set the redirects on Cloudflare dialog: closes it without doing anything. */ intl.formatMessage({ id: "ufxlu3f4", defaultMessage: "Not now" })}
        </Button>
        <Button
          variant="primary"
          busy={busy}
          // i18n: Set the redirects on Cloudflare dialog: the See the plan button while Cloudflare is asked what would change. Short.
          busyLabel={intl.formatMessage({ id: "r8x8r68w", defaultMessage: "Asking Cloudflare…" })}
          disabled={!summary.keyConfigured || !domains.length || !account.trim()}
          onClick={() => void seePlan()}
        >
          {/* i18n: Set the redirects on Cloudflare dialog: button that works out what would change on Cloudflare, before anything does. In the app, “plan” means the steps it will take. */ intl.formatMessage({ id: "t6a4czox", defaultMessage: "See the plan" })}
        </Button>
      </>
    ) : step === "plan" ? (
      <>
        <Button variant="secondary" onClick={() => setStep("setup")}>
          {/* i18n: Set the redirects on Cloudflare dialog: back from the plan to the account and domains. Short. */ intl.formatMessage({ id: "rzapt3ow", defaultMessage: "Back" })}
        </Button>
        <Button
          variant="primary"
          busy={busy}
          // i18n: Set the redirects on Cloudflare dialog: the Apply on Cloudflare button while it starts. Short.
          busyLabel={intl.formatMessage({ id: "djvnt2rl", defaultMessage: "Starting…" })}
          disabled={!plan || (plan.list === "none" && plan.rule === "none")}
          onClick={() => void apply()}
        >
          {/* i18n: Set the redirects on Cloudflare dialog: button that carries out the plan on Cloudflare. This changes the live site. */ intl.formatMessage({ id: "e2m4qsbk", defaultMessage: "Apply on Cloudflare" })}
        </Button>
      </>
    ) : step === "done" ? (
      <>
        <Button
          variant="secondary"
          busy={busy}
          // i18n: Set the redirects on Cloudflare dialog: the Check Cloudflare matches button while it checks. Short.
          busyLabel={intl.formatMessage({ id: "xqy0a29b", defaultMessage: "Checking…" })}
          onClick={() => void recheck()}
        >
          {/* i18n: Set the redirects on Cloudflare dialog: button that checks the redirects on Cloudflare are the list's. */ intl.formatMessage({ id: "yxvfchg5", defaultMessage: "Check Cloudflare matches" })}
        </Button>
        <Button variant="primary" onClick={onClose}>
          {/* i18n: Set the redirects on Cloudflare dialog: closes it once it is done. Short. */ intl.formatMessage({ id: "jsklqo2a", defaultMessage: "Done" })}
        </Button>
      </>
    ) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      dismissible={step !== "applying"}
      // i18n: Title of the dialog that puts the site's redirects on Cloudflare itself (its Bulk Redirects), in front of the site.
      title={intl.formatMessage({ id: "goixj4hz", defaultMessage: "Set the redirects on Cloudflare" })}
      // i18n: Under the title of the Set the redirects on Cloudflare dialog. “The file” is the host's redirect file that travels with the site.
      description={intl.formatMessage({ id: "gtw50c7i", defaultMessage: "Cloudflare then answers the old addresses itself, in front of the site, with room for far more redirects than the file takes." })}
      footer={footer}
    >
      {step === "setup" ? (
        <div className="redir-cfd">
          <ul className="redir-cfd__facts">
            <li>
              {/* i18n: Set the redirects on Cloudflare dialog: when it works. The orange cloud is Cloudflare's proxy switch; workers.dev is a Cloudflare address. */ intl.formatMessage({
                id: "rbjtu4ji",
                defaultMessage: "Only once the site is on its own domain in this Cloudflare account, with its traffic going through Cloudflare (the orange cloud). Not on a workers.dev address.",
              })}
            </li>
            <li>{/* i18n: Set the redirects on Cloudflare dialog: what it changes on Cloudflare. */ intl.formatMessage({ id: "s3150fgy", defaultMessage: "This app makes one redirect list and one rule, named for this site, and changes nothing else on Cloudflare." })}</li>
            <li>{/* i18n: Set the redirects on Cloudflare dialog: the host's redirect file stays too. */ intl.formatMessage({ id: "s9yh6hjf", defaultMessage: "The file that travels with the site stays as well. Where both have a redirect, Cloudflare’s comes first." })}</li>
          </ul>
          {summary.accountFrom === "deploy" ? (
            <p className="g-hint">{/* i18n: Set the redirects on Cloudflare dialog: the Cloudflare account is the one set on the Online screen. */ intl.formatMessage({ id: "uap9sepv", defaultMessage: "Account: the one this site is put online with." })}</p>
          ) : (
            <Field
              // i18n: Set the redirects on Cloudflare dialog: label of the Cloudflare account ID field.
              label={intl.formatMessage({ id: "fwrens66", defaultMessage: "Cloudflare account ID" })}
              // i18n: Set the redirects on Cloudflare dialog: under the account ID field. Account ID is the label Cloudflare's dashboard shows: use the one it shows in your language.
              hint={intl.formatMessage({ id: "s8ei4qg2", defaultMessage: "On the account’s home page in the Cloudflare dashboard, under Account ID." })}
            >
              <Input mono value={account} readOnly={!maySettings} onChange={(event) => setAccount(event.target.value)} placeholder={/* i18n-ignore: a sample account ID */ "0123456789abcdef0123456789abcdef"} />
            </Field>
          )}
          <Field
            // i18n: Set the redirects on Cloudflare dialog: label of the field for the site's domains.
            label={intl.formatMessage({ id: "ujwypzwr", defaultMessage: "The site’s domains" })}
            // i18n: Set the redirects on Cloudflare dialog: under the domains field. example.com and www.example.com are sample domains.
            hint={intl.formatMessage({ id: "fld80faj", defaultMessage: "Separate several with commas, like example.com, www.example.com." })}
          >
            <Input mono value={hostnames} readOnly={!maySettings} onChange={(event) => setHostnames(event.target.value)} placeholder={/* i18n-ignore: a sample domain */ "www.example.com"} />
          </Field>
          {maySettings ? null : <p className="g-hint">{intl.formatMessage(CLOUDFLARE_SETTINGS_BY_OTHERS)}</p>}
          {!summary.keyConfigured ? (
            <p className="redir-cfd__key">
              <ProofMark kind="bang" />{" "}
              {/* i18n: Set the redirects on Cloudflare dialog: when no Cloudflare access key is stored. <link> opens the Online screen's settings (Online is a screen name). The permissions follow. */ intl.formatMessage(
                { id: "lhbkberg", defaultMessage: "Add a Cloudflare access key first, in the site’s <link>Online settings</link>. Then give it these permissions:" },
                { link: (chunks: ReactNode) => (showsOnline ? <Link to={`/sites/${siteId}/online`}>{chunks}</Link> : chunks) },
              )}
            </p>
          ) : null}
          <details className="redir-cfd__perm" open={!summary.keyConfigured || permission}>
            <summary>
              {/* i18n: Set the redirects on Cloudflare dialog: opens the steps to make the access key. {permissions} lists Cloudflare's permission names, as Cloudflare shows them. */ intl.formatMessage(
                { id: "m65tabbh", defaultMessage: "The access key needs {permissions}" },
                { permissions: joinWords(summary.permissions) },
              )}
            </summary>
            <KeySteps />
          </details>
          {error ? (
            <ErrorState
              compact
              title={
                permission
                  ? /* i18n: Set the redirects on Cloudflare dialog: error title when the access key lacks the permission. Bulk Redirects is a Cloudflare product name. */ intl.formatMessage({ id: "x5a2i6w1", defaultMessage: "The access key can’t change Bulk Redirects yet" })
                  : /* i18n: Set the redirects on Cloudflare dialog: error title when working out the plan failed. The reason follows. */ intl.formatMessage({ id: "fl9bpq0z", defaultMessage: "Couldn’t make the plan" })
              }
              error={error}
            />
          ) : null}
          {summary.last ? (
            <button type="button" className="app-link-button redir-cfd__remove" onClick={() => setRemoveOpen(true)}>
              {/* i18n: Set the redirects on Cloudflare dialog: link-style button that asks before removing the redirects this app set on Cloudflare. */ intl.formatMessage({ id: "ds8xttfq", defaultMessage: "Take them off Cloudflare…" })}
            </button>
          ) : null}
        </div>
      ) : step === "plan" && plan ? (
        <>
          <PlanView plan={plan} />
          {error ? (
            <ErrorState
              compact
              // i18n: Set the redirects on Cloudflare dialog: error title when applying the plan failed to start. The reason follows.
              title={intl.formatMessage({ id: "p5d49dxl", defaultMessage: "Couldn’t start" })}
              error={error}
            />
          ) : null}
        </>
      ) : step === "applying" ? (
        <div className="redir-cfd__progress" aria-live="polite">
          <Spinner label={/* i18n: Set the redirects on Cloudflare dialog: screen reader label of the spinner while Cloudflare works. */ intl.formatMessage({ id: "mspdjlbe", defaultMessage: "Working" })} />
          <p>{job?.detail ?? /* i18n: Set the redirects on Cloudflare dialog: progress before Cloudflare reports any. */ intl.formatMessage({ id: "fn9d8ine", defaultMessage: "Starting…" })}</p>
          <span className="redir-meter__bar" aria-hidden="true">
            <span style={{ inlineSize: `${Math.round((job?.progress ?? 0.05) * 100)}%` }} />
          </span>
          <p className="g-hint">
            {/* i18n: Set the redirects on Cloudflare dialog: under the progress. Redirects is a screen name. */ intl.formatMessage({
              id: "gv9btaw1",
              defaultMessage: "Cloudflare works through long lists in the background. You can close this; the result shows here and on the Redirects screen.",
            })}
          </p>
        </div>
      ) : (
        <div className="redir-cfd__done" aria-live="polite">
          {job?.state === "done" ? (
            <p className="redir-cfd__ok">
              <ProofMark kind="reg" /> {job.detail}
            </p>
          ) : (
            <ErrorState
              compact
              // i18n: Set the redirects on Cloudflare dialog: error title when applying the plan failed. The reason follows.
              title={intl.formatMessage({ id: "zf1dhu50", defaultMessage: "Couldn’t set them on Cloudflare" })}
              message={job?.detail ?? /* i18n: Set the redirects on Cloudflare dialog: the reason when Cloudflare stopped without one. */ intl.formatMessage({ id: "al5ib5wx", defaultMessage: "Cloudflare didn’t finish." })}
              detail={job?.output}
            />
          )}
          {check ? (
            check.matches ? (
              <p className="redir-cfd__ok">
                <ProofMark kind="reg" /> {/* i18n: Set the redirects on Cloudflare dialog: after Check Cloudflare matches, when it does. */ intl.formatMessage({ id: "r134v9un", defaultMessage: "Cloudflare matches the list." })}
              </p>
            ) : (
              <ul className="redir-cfd__diff">
                {check.differences.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )
          ) : null}
          {error ? (
            <ErrorState
              compact
              // i18n: Set the redirects on Cloudflare dialog: error title when Check Cloudflare matches failed. The reason follows.
              title={intl.formatMessage({ id: "f0n8v8ef", defaultMessage: "Couldn’t check Cloudflare" })}
              error={error}
            />
          ) : null}
        </div>
      )}
      <ConfirmDialog
        open={removeOpen}
        onClose={() => setRemoveOpen(false)}
        // i18n: Title of the dialog that asks before removing the redirects this app set on Cloudflare.
        title={intl.formatMessage({ id: "xgwhvqs6", defaultMessage: "Take the redirects off Cloudflare?" })}
        // i18n: In the dialog that asks before removing the redirects from Cloudflare.
        body={intl.formatMessage({ id: "gasq12vp", defaultMessage: "This removes the redirect list and the rule this app made. The site’s own redirect file stays, so redirects within its limits keep working." })}
        // i18n: Confirms removing the redirects from Cloudflare. Short.
        confirmLabel={intl.formatMessage({ id: "ezo41ml5", defaultMessage: "Take them off" })}
        // i18n: Keeps the redirects on Cloudflare. Short.
        cancelLabel={intl.formatMessage({ id: "n8wktmpl", defaultMessage: "Keep them" })}
        tone="danger"
        // i18n: Error title when removing the redirects from Cloudflare failed. The reason follows.
        errorTitle={intl.formatMessage({ id: "t63ydm8x", defaultMessage: "Couldn’t take them off Cloudflare" })}
        onConfirm={async () => {
          setOverview(siteId, await api("POST /api/sites/:siteId/redirects/cloudflare/remove", { params: { siteId } }));
          notify({
            tone: "success",
            // i18n: Toast title after the redirects were removed from Cloudflare. Short.
            title: intl.formatMessage({ id: "tyopx0u8", defaultMessage: "Taken off Cloudflare" }),
          });
          onClose();
        }}
      />
    </Dialog>
  );
}
