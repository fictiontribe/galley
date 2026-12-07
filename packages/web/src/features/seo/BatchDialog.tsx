import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { WriteBatchStatus, WriteKind, WritePlan } from "@galley/core/seo/types";
import { api } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { Badge, Button, buttonClass, Dialog, ErrorState, Field, Input, Skeleton } from "@/ui";
import { message } from "@/lib/intl";
import { useNameOf } from "@/lib/names";
import { AI_OFF_LINE, CLOUD_PRODUCT, WRITE_LABEL } from "./logic";
import { numberText } from "@/lib/format";

export interface BatchDialogProps {
  siteId: string;
  open: boolean;
  onClose: () => void;
  kind: WriteKind | null;
  /** Only these pages (one finding's "Write it for me"); all of the kind when absent. */
  paths?: string[];
  onFinished?: () => void;
}

const STATE = {
  pending: { label: /* i18n: Badge on a page in the assistant's writing batch (Search & AI): not written yet. Keep it short. */ message({ id: "srqzqjcf", defaultMessage: "Waiting" }), tone: "neutral" },
  written: { label: /* i18n: Badge on a page in the assistant's writing batch (Search & AI): the text was written. Keep it short. */ message({ id: "naxjheo6", defaultMessage: "Written" }), tone: "success" },
  skipped: { label: /* i18n: Badge on a page in the assistant's writing batch (Search & AI): the page was left unchanged. Keep it short. */ message({ id: "j14kxq1x", defaultMessage: "Left as it is" }), tone: "warning" },
  failed: { label: /* i18n: Badge on a page in the assistant's writing batch (Search & AI): writing failed. Keep it short. */ message({ id: "ot6lnlsj", defaultMessage: "Couldn't write" }), tone: "danger" },
} as const satisfies Record<string, { label: unknown; tone: "neutral" | "success" | "warning" | "danger" }>;

/**
 * An assistant-written batch: what it will do and how many requests it
 * takes, a cap, then progress page by page. Everything it writes waits in
 * Proof; it never publishes.
 */
export function BatchDialog({ siteId, open, onClose, kind, paths, onFinished }: BatchDialogProps) {
  const intl = useIntl();
  const { managed, disabled: aiDisabled, manageUrl } = useManagedAi();
  const [plan, setPlan] = useState<WritePlan | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [cap, setCap] = useState(0);
  const [status, setStatus] = useState<WriteBatchStatus | null>(null);
  const [starting, setStarting] = useState(false);
  const pathKey = paths?.join("\n") ?? "";

  useEffect(() => {
    if (!open || !kind) return;
    let alive = true;

    setPlan(null);
    setStatus(null);
    setError(null);
    api("POST /api/sites/:siteId/visibility/write/plan", { params: { siteId }, body: { kind, ...(paths ? { paths } : {}) } })
      .then((next) => {
        if (!alive) return;
        setPlan(next);
        setCap(next.requests);
      })
      .catch((reason: unknown) => alive && setError(reason));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paths is compared by its contents
  }, [open, kind, siteId, pathKey]);

  const running = status?.job.state === "running";

  useEffect(() => {
    if (!status || status.job.state !== "running") return;
    const timer = setInterval(() => {
      void api("GET /api/sites/:siteId/visibility/write/:jobId", { params: { siteId, jobId: status.job.id } })
        .then((next) => {
          setStatus(next);
          if (next.job.state !== "running") onFinished?.();
        })
        .catch(() => undefined);
    }, 800);
    return () => clearInterval(timer);
  }, [status, siteId, onFinished]);

  const start = async () => {
    if (!kind || !plan) return;
    setStarting(true);
    try {
      setStatus(await api("POST /api/sites/:siteId/visibility/write", { params: { siteId }, body: { kind, ...(paths ? { paths } : {}), limit: Math.max(1, Math.min(cap, plan.requests)) } }));
    } catch (reason) {
      setError(reason);
    } finally {
      setStarting(false);
    }
  };
  const stop = () => {
    if (status) void api("POST /api/sites/:siteId/visibility/write/:jobId/cancel", { params: { siteId, jobId: status.job.id } });
  };
  const label = kind ? WRITE_LABEL[kind] : null;
  const items = status?.items ?? plan?.items.map((item) => ({ ...item, state: "pending" as const })) ?? [];
  const name = useNameOf();
  const written = status?.items.filter((item) => item.state === "written").length ?? 0;

  let body;
  if (error) body = <ErrorState compact title={/* i18n: Error in the dialog where the assistant writes for several pages (Search & AI). */ intl.formatMessage({ id: "k6x74t6s", defaultMessage: "Couldn’t start writing" })} error={error} />;
  else if (!plan) body = <Skeleton lines={4} />;
  else if (plan.requests === 0)
    body = (
      <p>
        {intl.formatMessage(
          /* i18n: The assistant's writing dialog (Search & AI) when there is nothing to write. {kind} says what
             would have been written: a page's description (shown in search results), the alt text of an
             image, a page's title, its opening paragraph, or its questions and answers. */
          { id: "ntj8kxfr", defaultMessage: "Nothing to write: every page already has its {kind, select, description {description} alt {alt text} title {title} intro {opening} faq {questions and answers} other {}}." },
          { kind: kind ?? "other" },
        )}
      </p>
    );
  else
    body = (
      <div className="seo-batch">
        {!status ? (
          <>
            <p className="seo-batch__lede">{plan.note}</p>
            <dl className="seo-batch__facts">
              <div>
                <dt>{/* i18n: In the assistant's writing dialog (Search & AI): label of how many pages will be written. */ intl.formatMessage({ id: "jpwtc7tg", defaultMessage: "Pages" })}</dt>
                <dd>{numberText(plan.requests)}</dd>
              </div>
              <div>
                <dt>{/* i18n: In the assistant's writing dialog (Search & AI): label of how many requests will be sent to the assistant. */ intl.formatMessage({ id: "fs4qedjk", defaultMessage: "Requests to the assistant" })}</dt>
                <dd>
                  {intl.formatMessage(
                    // i18n: In the assistant's writing dialog (Search & AI): how many requests will be sent to the assistant, one for each page. {count} is how many.
                    { id: "u7pwk0dl", defaultMessage: "{count, plural, one {# request} other {# requests}}, one per page" },
                    { count: Math.min(cap || plan.requests, plan.requests) },
                  )}
                </dd>
              </div>
              <div>
                <dt>{/* i18n: In the assistant's writing dialog (Search & AI): label of the AI model that will write. */ intl.formatMessage({ id: "ute2konv", defaultMessage: "Model" })}</dt>
                <dd className="g-mono">{plan.model}</dd>
              </div>
            </dl>
            {plan.requests > 1 ? (
              <Field
                label={/* i18n: Label of a number field in the assistant's writing dialog (Search & AI): the most pages to write this time. */ intl.formatMessage({ id: "yvr8mkc3", defaultMessage: "Write at most" })}
                hint={intl.formatMessage(
                  // i18n: Hint under “Write at most” in the assistant's writing dialog (Search & AI). {count} is how many pages could be written (always more than one).
                  { id: "u1bvat8f", defaultMessage: "{count, plural, other {Up to # pages. The rest stay on the list for later.}}" },
                  { count: plan.requests },
                )}
              >
                <Input type="number" min={1} max={plan.requests} value={cap} onChange={(event) => setCap(Number(event.target.value))} size="sm" />
              </Field>
            ) : null}
            {!plan.connected || aiDisabled ? (
              <p className="seo-batch__note">
                {managed
                  ? intl.formatMessage(AI_OFF_LINE, {
                      cloud: manageUrl ? (
                        <a key="cloud" className="g-link" href={manageUrl} target="_blank" rel="noopener noreferrer">
                          {CLOUD_PRODUCT}
                        </a>
                      ) : (
                        CLOUD_PRODUCT
                      ),
                    })
                  : /* i18n: In the assistant's writing dialog (Search & AI) when no assistant is connected. App settings is a screen. */ intl.formatMessage({ id: "bk8uclbg", defaultMessage: "Connect the assistant in App settings to write these. Nothing is sent until then." })}
              </p>
            ) : null}
          </>
        ) : (
          <div className="seo-batch__progress" role="status" aria-live="polite">
            <progress max={1} value={status.job.progress ?? 0} aria-label={/* i18n: Screen reader label of the progress bar in the assistant's writing dialog (Search & AI). */ intl.formatMessage({ id: "uuykz7rb", defaultMessage: "Progress" })} />
            <span>{status.job.detail}</span>
          </div>
        )}
        <ol className="seo-batch__items" aria-label={/* i18n: Screen reader label of the list of pages in the assistant's writing dialog (Search & AI). */ intl.formatMessage({ id: "gb4faf47", defaultMessage: "Pages" })}>
          {items.slice(0, status ? items.length : 8).map((item) => (
            <li key={`${item.path}:${item.field.join(".")}`} className="seo-batch__item">
              <span className="seo-batch__page">
                {name(item)}
                <span className="seo-batch__field">{item.fieldLabel}</span>
              </span>
              {status ? <Badge tone={STATE[item.state].tone}>{intl.formatMessage(STATE[item.state].label)}</Badge> : null}
              {"value" in item && item.value ? <q className="seo-batch__value">{item.value}</q> : null}
              {"reason" in item && item.reason ? <span className="seo-batch__reason">{item.reason}</span> : null}
            </li>
          ))}
          {!status && items.length > 8 ? (
            <li className="seo-batch__more">
              {intl.formatMessage(
                // i18n: The last line of the list of pages in the assistant's writing dialog (Search & AI), after the first eight. {count} is how many more pages there are.
                { id: "rojx42op", defaultMessage: "{count, plural, one {and # more page} other {and # more pages}}" },
                { count: items.length - 8 },
              )}
            </li>
          ) : null}
        </ol>
      </div>
    );

  return (
    <Dialog
      open={open}
      onClose={running ? () => undefined : onClose}
      size="lg"
      title={label && plan ? label.many(plan.requests) : /* i18n: Title of the assistant's writing dialog (Search & AI) before it knows what it will write. */ intl.formatMessage({ id: "f3kva1yq", defaultMessage: "Write with the assistant" })}
      description={/* i18n: Under the title of the assistant's writing dialog (Search & AI). Proof is the screen of changes waiting to be published. Glossary term. */ intl.formatMessage({ id: "qqjk8ze3", defaultMessage: "Written only from what each page already says. Everything waits in Proof; nothing is published." })}
      footer={
        status && !running ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              {/* i18n: Button that closes the assistant's writing dialog (Search & AI) when it has finished. */ intl.formatMessage({ id: "pitaiuvx", defaultMessage: "Close" })}
            </Button>
            {written ? (
              <Link className={buttonClass("primary")} to={`/sites/${encodeURIComponent(siteId)}/proof`} onClick={onClose}>
                {intl.formatMessage(
                  // i18n: Button in the assistant's writing dialog (Search & AI) when it has finished: opens Proof, the screen of changes waiting to be published. {count} is how many changes it wrote. Glossary term (Proof).
                  { id: "oplnauhr", defaultMessage: "{count, plural, one {Review # change in Proof} other {Review # changes in Proof}}" },
                  { count: written },
                )}
              </Link>
            ) : null}
          </>
        ) : running ? (
          <Button variant="secondary" onClick={stop}>
            {/* i18n: Button in the assistant's writing dialog (Search & AI) while it writes: stops once the current page is done. */ intl.formatMessage({ id: "txz7md2f", defaultMessage: "Stop after this page" })}
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {/* i18n: Button that closes the assistant's writing dialog (Search & AI) without writing. */ intl.formatMessage({ id: "le4dney3", defaultMessage: "Not now" })}
            </Button>
            <Button
              variant="primary"
              icon="chat"
              busy={starting}
              busyLabel={/* i18n: The assistant's writing dialog's start button while the batch starts (Search & AI). */ intl.formatMessage({ id: "pgih6clf", defaultMessage: "Starting…" })}
              disabled={!plan || !plan.connected || aiDisabled || plan.requests === 0}
              onClick={() => void start()}
            >
              {label && plan ? label.many(Math.min(cap || plan.requests, plan.requests)) : /* i18n: The assistant's writing dialog's start button before it knows what it will write (Search & AI). */ intl.formatMessage({ id: "thib1gfv", defaultMessage: "Write" })}
            </Button>
          </>
        )
      }
    >
      {body}
    </Dialog>
  );
}
