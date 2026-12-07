/**
 * "Use your own domain": type the address → a plan in plain words (nothing
 * changes yet) → yes → the host attaches it and Galley waits until it answers
 * over HTTPS → the result, with the offer to compare against it in Proof.
 * When the host needs a DNS record the person creates (Vercel, or a domain
 * outside the account), the record is shown with Copy and "Check again".
 */
import { useEffect, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import type { DeployDomainConfig, DomainPlan, DomainRecord, Job } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { invalidate } from "@/lib/query";
import { useJob, useJobs, useShowingJob } from "@/lib/stores/jobs";
import { notify } from "@/lib/stores/toasts";
import { Button, ConfirmDialog, Dialog, ErrorState, Field, Icon, IconButton, Input, ProofMark, Spinner, buttonClass } from "@/ui";
import { configuredDomains, hostOf } from "./logic";
import { AddressBlock, copyText } from "./parts";
import { applyLiveAddress, deployKeys, useDeployStatus, useDeployUi } from "./useDeploy";
import "./deploy.css";

/** The records the person must create at their DNS provider, each with Copy. */
export function DomainRecords({ records }: { records: DomainRecord[] }) {
  const intl = useIntl();
  return (
    <table className="deploy-records">
      <thead>
        <tr>
          <th scope="col">{/* i18n: Column heading in a table of DNS records to create: the record's type (CNAME, TXT). Use the word DNS providers use in the language. Short. */ intl.formatMessage({ id: "vpuxocfw", defaultMessage: "Type" })}</th>
          <th scope="col">{/* i18n: Column heading in a table of DNS records to create: the record's name (www, @). Use the word DNS providers use in the language. Short. */ intl.formatMessage({ id: "e196yyzn", defaultMessage: "Name" })}</th>
          <th scope="col">{/* i18n: Column heading in a table of DNS records to create: what the record points to. Use the word DNS providers use in the language. Short. */ intl.formatMessage({ id: "citu7cyg", defaultMessage: "Value" })}</th>
          <th scope="col">
            <span className="g-sr">{/* i18n: Screen reader name of the column of Copy buttons in a table of DNS records. */ intl.formatMessage({ id: "azdzir0k", defaultMessage: "Copy" })}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {records.map((record) => (
          <tr key={`${record.type}-${record.name}-${record.value}`}>
            <td className="g-mono">{record.type}</td>
            <td className="g-mono">{record.name}</td>
            <td className="g-mono deploy-records__value">{record.value}</td>
            <td>
              <IconButton
                icon="copy"
                // i18n: Screen reader name and tooltip of the copy button on a DNS record. {type} is the record's type (CNAME, TXT).
                label={intl.formatMessage({ id: "cwgltsxm", defaultMessage: "Copy the {type} value" }, { type: record.type })}
                onClick={() => copyText(record.value, "Value")}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const PLAN_MARK: Record<DomainPlan["status"], "reg" | "bang" | "stet"> = {
  ready: "reg",
  "needs-dns": "stet",
  already: "reg",
  taken: "bang",
  "dns-conflict": "bang",
  "not-in-account": "bang",
  "not-online": "bang",
};

export function DomainDialog({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const open = useDeployUi((s) => s.domain);
  const initialHost = useDeployUi((s) => s.domainHost);
  const setOpen = useDeployUi((s) => s.setDomain);
  const status = useDeployStatus(siteId);
  const [text, setText] = useState("");
  const [plan, setPlan] = useState<DomainPlan | null>(null);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [compared, setCompared] = useState(false);
  const job = useJob(jobId);
  const activeHost = plan?.hostname ?? (initialHost || text.trim().toLowerCase() || status.data?.config?.domain?.hostname || "");
  const records = (activeHost ? status.data?.domainRecordsByHost?.[activeHost] : undefined) ?? status.data?.domainRecords ?? [];

  useShowingJob(jobId, open);
  useEffect(() => {
    if (!open) return;
    setText(initialHost ?? "");
    setPlan(null);
    setError(null);
    setJobId(null);
    setCompared(false);
  }, [open, initialHost]);
  // A finished job changes the status (the live address, records to create).
  useEffect(() => {
    if (job && job.state !== "running") invalidate(deployKeys.status(siteId));
  }, [job?.state]);

  const check = async (event?: FormEvent) => {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setPlan(await api("POST /api/sites/:siteId/deploy/domain/plan", { params: { siteId }, body: { hostname: text } }));
    } catch (caught) {
      setError(errorShape(caught));
    } finally {
      setBusy(false);
    }
  };
  const run = async (call: () => Promise<Job>) => {
    setBusy(true);
    setError(null);
    try {
      const started = await call();
      useJobs.getState().upsert(started);
      setJobId(started.id);
    } catch (caught) {
      setError(errorShape(caught));
    } finally {
      setBusy(false);
    }
  };
  const attach = () => run(() => api("POST /api/sites/:siteId/deploy/domain", { params: { siteId }, body: { hostname: plan!.hostname } }));
  const checkAgain = () => run(() => api("POST /api/sites/:siteId/deploy/domain/check", { params: { siteId }, body: activeHost ? { hostname: activeHost } : {} }));
  const close = () => setOpen(false);

  const working = job?.state === "running";
  const answered = job?.state === "done" && job.url;
  const waitingForDns = job?.state === "done" && !job.url;
  const failed = job?.state === "error";
  const title = answered
    ? /* i18n: Title of the own-domain dialog once the domain shows the site over HTTPS. */ intl.formatMessage({ id: "gpdufedz", defaultMessage: "Your address answers" })
    : working
      ? /* i18n: Title of the own-domain dialog while the host attaches the domain. */ intl.formatMessage({ id: "r020nddx", defaultMessage: "Setting up your address…" })
      : waitingForDns
        ? /* i18n: Title of the own-domain dialog when the person still has to create one DNS record at their DNS provider. */ intl.formatMessage({ id: "vmurm15v", defaultMessage: "One DNS record to go" })
        : failed
          ? /* i18n: Title of the own-domain dialog after attaching the domain failed. */ intl.formatMessage({ id: "xpwp1pza", defaultMessage: "Couldn’t use that address" })
          : /* i18n: Title of the dialog for putting the site at the person's own domain (www.example.com). */ intl.formatMessage({ id: "i62lji5w", defaultMessage: "Use your own domain" });

  let body;
  if (working) {
    body = (
      <div className="deploy-progress" role="status" aria-live="polite">
        <p className="deploy-domain__working">
          <Spinner label={job.detail ?? /* i18n: Screen reader name of the spinner while the host attaches a domain, when it gives no detail. Short. */ intl.formatMessage({ id: "vjcg0pvw", defaultMessage: "Working" })} />
          <span>{job?.detail}</span>
        </p>
        <p className="g-hint">{/* i18n: In the own-domain dialog while the host attaches the domain and sets up its HTTPS certificate. */ intl.formatMessage({ id: "d5qvd2it", defaultMessage: "This can take a few minutes while the certificate is set up. You can close this; it carries on." })}</p>
      </div>
    );
  } else if (answered) {
    body = (
      <div className="deploy-done">
        <AddressBlock
          url={job.url!}
          // i18n: Small heading above the person's own domain once it shows the site.
          caption={intl.formatMessage({ id: "bhv9lu5h", defaultMessage: "The site's live address" })}
        />
        {status.data?.liveAddressSet || compared ? (
          <p className="deploy-setup__note" role="status">
            <Icon name="check" />
            <span>{/* i18n: Note once Proof (the screen of changes waiting to be published) uses the domain as the live address. */ intl.formatMessage({ id: "h54aaemx", defaultMessage: "Proof compares your changes against this address." })}</span>
          </p>
        ) : (
          <div className="deploy-offer">
            <div>
              <p className="deploy-offer__title">{/* i18n: Offer once the person's own domain shows the site: use it in Proof. */ intl.formatMessage({ id: "dfngflbq", defaultMessage: "Compare against this address?" })}</p>
              <p className="deploy-offer__text">{/* i18n: Under “Compare against this address?”. Proof is the screen of changes waiting to be published. {host} is the domain (www.example.com). */ intl.formatMessage({ id: "p5uip2mk", defaultMessage: "Proof can show your changes beside what visitors see at {host}." }, { host: hostOf(job.url!) })}</p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void applyLiveAddress(siteId).then(
                  () => setCompared(true),
                  (caught: unknown) => setError(errorShape(caught))
                )
              }
            >
              {/* i18n: Button that makes the person's own domain the address Proof compares changes against. */ intl.formatMessage({ id: "yakrzh81", defaultMessage: "Use this address" })}
            </Button>
          </div>
        )}
      </div>
    );
  } else if (waitingForDns) {
    body = (
      <div className="deploy-setup">
        <p className="deploy-setup__lede">
          {activeHost
            ? /* i18n: Above the DNS record the person creates for their domain. {host} is the domain (www.example.com). */ intl.formatMessage({ id: "s60ddm1d", defaultMessage: "Create this record where {host}’s DNS is managed. Then check again — it can take a few minutes to be seen." }, { host: activeHost })
            : /* i18n: Above the DNS record the person creates for their domain, when the domain's name isn't known here. */ intl.formatMessage({ id: "v0snstfc", defaultMessage: "Create this record where the domain’s DNS is managed. Then check again — it can take a few minutes to be seen." })}
        </p>
        <DomainRecords records={records} />
      </div>
    );
  } else {
    body = (
      <form id="deploy-domain-form" className="deploy-setup" onSubmit={(event) => void check(event)} noValidate>
        {failed && job ? (
          <div className="deploy-failure" role="alert">
            <ProofMark kind="bang" className="deploy-failure__mark" />
            <p className="deploy-failure__body">{job.detail}</p>
          </div>
        ) : null}
        <p className="deploy-setup__lede">{/* i18n: Opening line of the own-domain dialog. www.example.com is a sample domain: keep it. */ intl.formatMessage({ id: "lhmfq2m6", defaultMessage: "Visitors reach the site at an address of yours, like www.example.com, instead of the host’s own. You’ll see exactly what changes before anything does." })}</p>
        <Field
          // i18n: Label of the field for the person's own domain. Short.
          label={intl.formatMessage({ id: "ghyzv4ef", defaultMessage: "Address" })}
          // i18n: Under the own-domain field. www.example.com and example.com are sample domains: keep them.
          hint={intl.formatMessage({ id: "z68k6akk", defaultMessage: "The full address: www.example.com, or example.com itself." })}
        >
          <Input
            mono
            value={text}
            /* i18n-ignore */ placeholder="www.example.com"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setText(event.target.value);
              setPlan(null);
            }}
            data-autofocus
          />
        </Field>
        {plan ? (
          <div className={`deploy-plan deploy-plan--${plan.canAttach || plan.status === "already" ? "ok" : "no"}`} role="status">
            <ProofMark kind={PLAN_MARK[plan.status]} className="deploy-plan__mark" />
            <div>
              <p className="deploy-plan__text">{plan.summary}</p>
              {plan.records?.length ? <DomainRecords records={plan.records} /> : null}
              {plan.helpUrl ? (
                <a className="g-link" href={plan.helpUrl} target="_blank" rel="noopener noreferrer">
                  {/* i18n: Link under the plan for a domain to the host's (Cloudflare's, Vercel's) own help on the step described. */ intl.formatMessage({ id: "cf29vmws", defaultMessage: "How to do that on the host" })}
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
      </form>
    );
  }

  const footer = working ? (
    <Button variant="secondary" onClick={close}>
      {/* i18n: Button that closes the own-domain dialog while the host attaches the domain; it carries on. */ intl.formatMessage({ id: "d3wl8ahs", defaultMessage: "Keep going in the background" })}
    </Button>
  ) : answered ? (
    <Button variant="primary" onClick={close} data-autofocus>
      {/* i18n: Button that closes the own-domain dialog once the domain shows the site. Short. */ intl.formatMessage({ id: "elf6y9mi", defaultMessage: "Done" })}
    </Button>
  ) : waitingForDns ? (
    <>
      <Button variant="secondary" onClick={close}>
        {/* i18n: Button that closes the own-domain dialog, to create the DNS record and check later. Short. */ intl.formatMessage({ id: "wtan5mrz", defaultMessage: "Later" })}
      </Button>
      <Button
        variant="primary"
        busy={busy}
        // i18n: The Check again button while it checks. Short.
        busyLabel={intl.formatMessage({ id: "d8pub30p", defaultMessage: "Checking…" })}
        onClick={() => void checkAgain()}
      >
        {/* i18n: Button in the own-domain dialog: checks whether the DNS record is seen yet. Short. */ intl.formatMessage({ id: "rfh5rhtn", defaultMessage: "Check again" })}
      </Button>
    </>
  ) : (
    <>
      <Button variant="secondary" onClick={close} disabled={busy}>
        {/* i18n: Button that closes the own-domain dialog without changing anything. Short. */ intl.formatMessage({ id: "motrfvbe", defaultMessage: "Not now" })}
      </Button>
      {plan && (plan.canAttach || plan.status === "already") && plan.hostname === text.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") ? (
        <Button
          variant="primary"
          busy={busy}
          // i18n: The own-domain dialog's main button while attaching the domain starts. Short.
          busyLabel={intl.formatMessage({ id: "a80tj078", defaultMessage: "Starting…" })}
          onClick={() => void attach()}
        >
          {plan.status === "already"
            ? /* i18n: Main button of the own-domain dialog when the domain already shows the site: makes it the live address. Short. */ intl.formatMessage({ id: "rjq7t2am", defaultMessage: "Use it as the live address" })
            : /* i18n: Main button of the own-domain dialog once the plan is shown: attaches the domain. Short. */ intl.formatMessage({ id: "qgpoz73t", defaultMessage: "Use this address" })}
        </Button>
      ) : (
        <Button
          variant="primary"
          type="submit"
          form="deploy-domain-form"
          busy={busy}
          // i18n: The Check button of the own-domain dialog while it checks. Short.
          busyLabel={intl.formatMessage({ id: "t7ahecc8", defaultMessage: "Checking…" })}
          disabled={!text.trim()}
        >
          {/* i18n: Main button of the own-domain dialog: checks the typed domain with the host and shows the plan. Short. */ intl.formatMessage({ id: "oyocb8pi", defaultMessage: "Check" })}
        </Button>
      )}
    </>
  );

  return (
    <Dialog open={open} onClose={close} title={title} size="md" footer={footer} dismissible={!busy}>
      <div className="deploy-setup">
        {body}
        {error ? (
          <ErrorState
            compact
            // i18n: Error in the own-domain dialog; the host's or server's reason follows.
            title={intl.formatMessage({ id: "n42t1ndx", defaultMessage: "Couldn’t check that address" })}
            message={error.message}
            detail={error.detail}
          />
        ) : null}
      </div>
    </Dialog>
  );
}

/** The Online card's own-domain list: each address, its state, Check again, Stop using it — and the way to add another. */
export function DomainSection({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const status = useDeployStatus(siteId);
  const domains = configuredDomains(status.data?.config);
  const [removing, setRemoving] = useState<DeployDomainConfig | null>(null);
  const fallback = status.data?.config?.defaultUrl;

  /** What stopping a domain does: the host forgets one Galley attached; one set up elsewhere stays as it is there. */
  const removalBody = (domain: DeployDomainConfig): string => {
    const values = { host: domain.hostname, fallback: fallback ? hostOf(fallback) : "" };
    const fallsBack = domains.length === 1 && Boolean(fallback);
    if (domain.attached) {
      return fallsBack
        ? /* i18n: Body of the dialog asking before the site stops using its only own domain. {host} is that domain; {fallback} is the host's own address the site goes back to (lowfield.pages.dev). */ intl.formatMessage({ id: "l8zepsmz", defaultMessage: "{host} stops showing this site, and the live address goes back to {fallback}. The domain itself and its other records aren’t touched. You can use the address again later." }, values)
        : /* i18n: Body of the dialog asking before the site stops using one of its own domains. {host} is that domain. */ intl.formatMessage({ id: "z9d0okb3", defaultMessage: "{host} stops showing this site. The domain itself and its other records aren’t touched. You can use the address again later." }, values);
    }
    return fallsBack
      ? /* i18n: Body of the dialog asking before the site stops listing its only own domain, one set up on the host outside Galley. {host} is that domain; {fallback} is the host's own address the site goes back to (lowfield.pages.dev). */ intl.formatMessage({ id: "yyws4kkg", defaultMessage: "{host} was set up outside this app, so it stays as it is on the host. The live address goes back to {fallback}." }, values)
      : /* i18n: Body of the dialog asking before the site stops listing an own domain that was set up on the host outside Galley. {host} is that domain. */ intl.formatMessage({ id: "zl29olp9", defaultMessage: "{host} was set up outside this app, so it stays as it is on the host." }, values);
  };

  if (!status.data?.config) return null;
  if (domains.length === 0) {
    return (
      <Button variant="quiet" size="sm" icon="globe" onClick={() => useDeployUi.getState().setDomain(true)}>
        {/* i18n: Button on the Online screen that opens the dialog for putting the site at the person's own domain (www.example.com). */ intl.formatMessage({ id: "g1qmhhul", defaultMessage: "Use your own domain…" })}
      </Button>
    );
  }
  return (
    <div className="deploy-domain">
      {domains.map((domain, index) => {
        const records = status.data?.domainRecordsByHost?.[domain.hostname] ?? (index === 0 ? status.data?.domainRecords : undefined) ?? [];

        return (
          <div key={domain.hostname} className="deploy-domain__item">
            <p className="deploy-domain__line">
              <span className="g-mono">{domain.hostname}</span>
              <span>
                {" · "}
                {domain.pending
                  ? /* i18n: After one of the person's own domains on the Online screen (“www.example.com · not answering yet”): it doesn't show the site yet. */ intl.formatMessage({ id: "n85csizw", defaultMessage: "not answering yet" })
                  : index === 0 && domains.length > 1
                    ? /* i18n: After the first of several own domains on the Online screen (“www.example.com · primary address”). */ intl.formatMessage({ id: "ozcfat1w", defaultMessage: "primary address" })
                    : /* i18n: After the person's own domain on the Online screen (“www.example.com · your own address”). */ intl.formatMessage({ id: "qemg2h9w", defaultMessage: "your own address" })}
              </span>
            </p>
            {records.length ? <DomainRecords records={records} /> : null}
            <div className="deploy-card__actions">
              {domain.pending ? (
                <Button variant="secondary" size="sm" onClick={() => useDeployUi.getState().setDomain(true, domain.hostname)}>
                  {/* i18n: Button on an own domain that doesn't answer yet, on the Online screen: opens the dialog to check it again. */ intl.formatMessage({ id: "r32lfa0l", defaultMessage: "Check again…" })}
                </Button>
              ) : (
                <a className={buttonClass("quiet", "sm")} href={`https://${domain.hostname}`} target="_blank" rel="noopener noreferrer">
                  <Icon name="external" />
                  {/* i18n: Button on an own domain on the Online screen: opens it in a new tab. Short. */ intl.formatMessage({ id: "x5wfbyds", defaultMessage: "Open" })}
                </a>
              )}
              <Button variant="danger-quiet" size="sm" onClick={() => setRemoving(domain)}>
                {/* i18n: Button on an own domain on the Online screen: asks before the site stops using it. */ intl.formatMessage({ id: "aklg2zm0", defaultMessage: "Stop using this address" })}
              </Button>
            </div>
          </div>
        );
      })}
      <div className="deploy-card__actions">
        <Button variant="quiet" size="sm" icon="globe" onClick={() => useDeployUi.getState().setDomain(true, null)}>
          {/* i18n: Button under the own domains on the Online screen: opens the dialog for one more. */ intl.formatMessage({ id: "y2uw07ac", defaultMessage: "Add another domain…" })}
        </Button>
      </div>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={removing ? /* i18n: Title of the dialog asking before the site stops using one of the person's own domains. {host} is that domain. */ intl.formatMessage({ id: "pz8pdx97", defaultMessage: "Stop using {host}?" }, { host: removing.hostname }) : ""}
        body={removing ? removalBody(removing) : ""}
        // i18n: Confirm button of the dialog asking before the site stops using an own domain.
        confirmLabel={intl.formatMessage({ id: "m7z7hiia", defaultMessage: "Stop using this address" })}
        // i18n: The confirm button of that dialog while it works. Short.
        busyLabel={intl.formatMessage({ id: "lc9mg49s", defaultMessage: "Stopping…" })}
        // i18n: Cancel button of the dialog asking before the site stops using an own domain. Short.
        cancelLabel={intl.formatMessage({ id: "sl86vu5b", defaultMessage: "Keep it" })}
        tone="danger"
        // i18n: Error title in that dialog when the domain couldn't be taken off the site; the reason follows.
        errorTitle={intl.formatMessage({ id: "mu7u7ri5", defaultMessage: "Couldn’t stop using the address" })}
        onConfirm={async () => {
          if (!removing) return;
          await api("DELETE /api/sites/:siteId/deploy/domain", { params: { siteId }, query: { hostname: removing.hostname } });
          invalidate(deployKeys.status(siteId));
          notify({
            tone: "success",
            // i18n: Toast title after the site stopped using one of the person's own domains.
            title: intl.formatMessage({ id: "i66pe0pz", defaultMessage: "Address removed" }),
            // i18n: Under “Address removed”. {host} is the domain.
            body: intl.formatMessage({ id: "m0594iuy", defaultMessage: "{host} is no longer listed for this site." }, { host: removing.hostname }),
          });
        }}
      />
    </div>
  );
}
