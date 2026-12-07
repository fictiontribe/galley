import { useIntl } from "react-intl";
import type { PreviewStatus } from "@galley/core/types";
import { PreviewActions } from "@/components/PreviewControls";
import { errorShape } from "@/lib/api";
import { usePreview } from "@/lib/stores/preview";
import { notify } from "@/lib/stores/toasts";
import type { PageFailure } from "@/features/builder/usePageFailure";
import { Button, EmptyState, ErrorState, Spinner, buttonClass } from "@/ui";
import { SettingsLink } from "@/features/accounts/SettingsLink";

function LogTail({ log, open }: { log: string[]; open?: boolean }) {
  const intl = useIntl();
  if (log.length === 0) return null;
  return (
    <details className="app-details preview-log" open={open}>
      <summary>{/* i18n: Fold-out under the starting preview that shows the last lines of the site's own log. */ intl.formatMessage({ id: "xxrn3pwr", defaultMessage: "What it’s doing" })}</summary>
      <pre className="app-error__detail preview-log__lines" aria-live="off">
        {log.slice(-14).join("\n")}
      </pre>
    </details>
  );
}

/** The preview before it's running: preparing, starting, stopped, or stopped by a problem. */
export function PreviewStates({ siteId, status }: { siteId: string; status: PreviewStatus | null }) {
  const intl = useIntl();
  const run = usePreview((s) => s.run);
  const state = status?.state ?? "idle";

  if (state === "error") {
    return (
      <div className="app-preview-state">
        <ErrorState
          compact
          // i18n: Heading in the preview pane when the site's preview (its own dev server) stopped with an error.
          title={intl.formatMessage({ id: "b3onqtt4", defaultMessage: "The preview stopped" })}
          message={status?.detail ?? /* i18n: Under “The preview stopped” when the site's preview gave no reason of its own. */ intl.formatMessage({ id: "jkdwyfur", defaultMessage: "The site’s own build reported a problem." })}
          detail={status?.log.slice(-40).join("\n") || undefined}
          // i18n: Button under “The preview stopped” that starts the site's preview again. Short.
          retryLabel={intl.formatMessage({ id: "xtt80kjo", defaultMessage: "Restart preview" })}
          onRetry={() =>
            void run(siteId, "restart").catch((error: unknown) =>
              notify({
                tone: "danger",
                title: /* i18n: Toast title when restarting the site's preview fails. */ intl.formatMessage({ id: "pydgfnsx", defaultMessage: "Couldn’t restart the preview" }),
                body: errorShape(error).message,
                detail: errorShape(error).detail,
              }),
            )
          }
          actions={
            <SettingsLink route="PUT /api/sites/:siteId/config" className={buttonClass("quiet", "sm")} to={`/sites/${siteId}/settings#preview`} fallback={null}>
              {/* i18n: Button under “The preview stopped” that opens Site settings at its Preview section. */ intl.formatMessage({ id: "qiodoqa0", defaultMessage: "Open site settings" })}
            </SettingsLink>
          }
        />
      </div>
    );
  }
  if (state === "installing" || state === "starting" || state === "idle") {
    const installing = state === "installing";
    return (
      <div className="app-preview-state" aria-busy="true">
        <EmptyState
          compact
          mark="reg"
          title={
            installing
              ? /* i18n: Heading in the preview pane while the site's packages are installed, before its preview starts. */ intl.formatMessage({ id: "saetcxnp", defaultMessage: "Preparing the preview…" })
              : /* i18n: Heading in the preview pane while the site's own preview (its dev server) starts. */ intl.formatMessage({ id: "mf1oc8xa", defaultMessage: "Starting the preview…" })
          }
          body={
            status?.detail ??
            (installing
              ? /* i18n: Under “Preparing the preview…” in the preview pane. */ intl.formatMessage({ id: "xafnl64d", defaultMessage: "Installing what the site needs. The first time can take a few minutes." })
              : /* i18n: Under “Starting the preview…” in the preview pane. */ intl.formatMessage({ id: "m6j4oq78", defaultMessage: "The site’s own preview is starting. This can take a moment the first time." }))
          }
          actions={
            <Spinner
              label={
                installing
                  ? /* i18n: Screen reader name of the spinner while the site's packages are installed for its preview. */ intl.formatMessage({ id: "cmghpmjy", defaultMessage: "Preparing the preview" })
                  : /* i18n: Screen reader name of the spinner while the site's preview starts. */ intl.formatMessage({ id: "mx7sh3ab", defaultMessage: "Starting the preview" })
              }
            />
          }
        >
          <LogTail log={status?.log ?? []} />
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="app-preview-state">
      <EmptyState
        compact
        mark="reg"
        // i18n: Heading in the preview pane when the site's preview isn't running. A start button follows.
        title={intl.formatMessage({ id: "neyae3he", defaultMessage: "The preview is off." })}
        // i18n: Under “The preview is off.” in the preview pane.
        body={intl.formatMessage({ id: "q6cmuxco", defaultMessage: "Start it to see your pages as visitors will, with your changes." })}
        actions={<PreviewActions siteId={siteId} size="md" />}
      />
    </div>
  );
}

/** Live or side by side, with no deployed site to show. */
export function NoLiveSite({ siteId }: { siteId: string }) {
  const intl = useIntl();
  return (
    <div className="app-preview-state">
      <EmptyState
        compact
        mark="transpose"
        // i18n: Heading where the live site would show in the preview, when the site has no live or staging address set.
        title={intl.formatMessage({ id: "sdirnsi5", defaultMessage: "No live site to compare with." })}
        // i18n: Under “No live site to compare with.” in the preview. Staging and production are the site's two kinds of address.
        body={intl.formatMessage({ id: "o038p7ru", defaultMessage: "Add the site’s staging or production address in its settings to see what visitors see now beside your changes." })}
        actions={
          <SettingsLink route="PUT /api/sites/:siteId/config" className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/settings`}>
            {/* i18n: Button under “No live site to compare with.” that opens Site settings. */ intl.formatMessage({ id: "t06ioc9t", defaultMessage: "Open site settings" })}
          </SettingsLink>
        }
      />
    </div>
  );
}

/**
 * Over a proposed page that couldn't be drawn: what happened in plain words,
 * the framework's own line under Technical details, the way back when the
 * failure began with a change made here, and the site's error page itself
 * one click away (`onReveal`) for whoever wants the whole of it. Set calmly,
 * like the preview's other states: the person's work is safe. In Arrange
 * (`actions` false) the panel beside the page carries the words and the way
 * back, so this only names what happened.
 */
export function PageFailedState({ failure, onReveal, actions = true }: { failure: PageFailure; onReveal: () => void; actions?: boolean }) {
  const intl = useIntl();
  return (
    <EmptyState
      compact
      mark="bang"
      title={failure.words.title}
      body={actions ? failure.words.body : undefined}
      actions={
        <>
          {actions && (failure.undo || failure.undoing) ? (
            <Button size="sm" variant="secondary" onClick={failure.undo ?? undefined} disabled={failure.undoing}>
              {failure.undoing
                ? /* i18n: The Undo button over a page that couldn't be drawn, while the undo works. Short. */ intl.formatMessage({ id: "fjjng9ur", defaultMessage: "Undoing…" })
                : /* i18n: Button over a page that couldn't be drawn: takes back the change it stopped drawing after. Short. */ intl.formatMessage({ id: "mh74u1p5", defaultMessage: "Undo" })}
            </Button>
          ) : null}
          {actions && failure.showForm ? (
            <Button size="sm" variant="secondary" onClick={failure.showForm}>
              {/* i18n: Button over a page that couldn't be drawn: shows the page's form beside the preview. Short. */ intl.formatMessage({ id: "qpe77usb", defaultMessage: "Show the form" })}
            </Button>
          ) : null}
          <Button size="sm" variant="quiet" onClick={onReveal}>
            {/* i18n: Button over a page that couldn't be drawn: uncovers the site's own error page underneath. */ intl.formatMessage({ id: "ldcsezsv", defaultMessage: "Show the site’s error" })}
          </Button>
        </>
      }
    >
      {failure.detail ? (
        <details className="app-details preview-log">
          <summary>{/* i18n: Fold-out over a page that couldn't be drawn, holding the framework's own error line. */ intl.formatMessage({ id: "mmw5jx0f", defaultMessage: "Technical details" })}</summary>
          <pre className="app-error__detail">{failure.detail}</pre>
        </details>
      ) : null}
    </EmptyState>
  );
}
