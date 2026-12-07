/**
 * "Where should the live site send submissions?" — one step on the Forms
 * screen while a form sends to the inbox and the site kit's settings name no
 * address. Visitors' browsers must be able to reach the address, so it is
 * offered only when they can; a hosted editor they can't reach says why. On
 * a computer of one's own there is nothing to set, and each form's Where it
 * goes already says the live site can't reach this app, so the step stays
 * away. (The preview needs none of this: it is handed the address as each
 * page loads.)
 */
import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import type { SiteKitStatus } from "@galley/core/api";
import { errorShape } from "@/lib/api";
import { useHostedInstall, useMeta } from "@/lib/stores/meta";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { Button, ProofMark } from "@/ui";
import { useState } from "react";
import { editorAddress } from "@/features/inbox/reach";
import { docsPage } from "../logic/locate";
import { setInboxAddress, useKitStatus } from "./kit";
import { useMay, useMayBuild } from "@/lib/may";

const code = (chunks: ReactNode[]) => <span className="g-mono">{chunks}</span>;

/** Whether the step is needed: a form uses the inbox, the kit is there, and its settings name no address. */
export function needsInboxAddress(status: SiteKitStatus | undefined): boolean {
  return Boolean(status?.kit && status.inbox.used && !status.inbox.endpoint);
}

export function InboxAddressStep() {
  const intl = useIntl();
  const siteId = useSite((s) => s.detail?.id ?? "");
  const docsUrl = useMeta((s) => s.meta?.brand.docsUrl);
  const status = useKitStatus(siteId);
  const hosted = useHostedInstall();
  const publisher = useMay()("POST /api/sites/:siteId/publish") ? "you" : "other";
  // Setting it writes the site kit's own settings, which are part of the site's code (build mode).
  const mayBuild = useMayBuild();
  const [busy, setBusy] = useState(false);
  const kit = status.data;
  if (!kit || !needsInboxAddress(kit)) return null;
  const { inbox } = kit;
  if (!hosted && inbox.settable && !(inbox.reachable && inbox.address)) return null;
  const docs = docsPage(docsUrl, "forms");
  const use = async () => {
    setBusy(true);
    try {
      await setInboxAddress(siteId);
      notify({
        tone: "neutral",
        // i18n: Forms: toast title after “Send them to this inbox” set the address the live site's forms send to.
        title: intl.formatMessage({ id: "gn847g7i", defaultMessage: "The inbox address is set" }),
        /* i18n: Forms: toast body after the inbox address was set. Proof is the screen of changes waiting to be published.
           {publisher} is you for someone who may publish, other for a Contributor; editor and owner are roles. */
        body: intl.formatMessage(
          { id: "dtwfdmbm", defaultMessage: "The live site sends its forms here once {publisher, select, you {you publish} other {an editor or owner publishes}}. It’s waiting in Proof." },
          { publisher },
        ),
      });
    } catch (error) {
      notify({ tone: "danger", title: /* i18n: Forms: toast title when setting the inbox address failed; the body is the server's reason. */ intl.formatMessage({ id: "h3jh899h", defaultMessage: "Couldn’t set the inbox address" }), body: errorShape(error).message });
    } finally {
      setBusy(false);
    }
  };
  let body;
  if (!inbox.settable) {
    body = (
      <p className="kit-callout__body">
        {intl.formatMessage(
          /* i18n: Forms: where the live site should send submissions, on a site that uses the site kit as a package. astro.config
             (a file) and forms.endpoint (a setting) are code names, shown in code type: copy them exactly. {address} is
             this app's inbox address. */
          { id: "e54wvn9s", defaultMessage: "This site uses the site kit as a package, so the address goes in its <code>astro.config</code>: set the kit’s <code>forms.endpoint</code> to <code>{address}</code>." },
          { address: inbox.address, code },
        )}
      </p>
    );
  } else if (inbox.reachable && inbox.address) {
    body = (
      <>
        <p className="kit-callout__body">
          {intl.formatMessage(
            /* i18n: Forms: offering this app's inbox as the place the live site's forms send to. {address} is its address,
               shown in code type. {publisher} is you for someone who may publish, other for a Contributor; editor and owner
               are roles. */
            { id: "ljr8t3iy", defaultMessage: "Visitors’ browsers can reach this app’s inbox at <code>{address}</code>. Set it, and the live site sends its forms there once {publisher, select, you {you publish} other {an editor or owner publishes}}." },
            { address: inbox.address, publisher, code },
          )}
        </p>
        {mayBuild ? (
          <div className="kit-callout__actions">
            <Button
              size="sm"
              variant="secondary"
              busy={busy}
              // i18n: Forms: the “Send them to this inbox” button while it works.
              busyLabel={intl.formatMessage({ id: "aso241qs", defaultMessage: "Setting…" })}
              onClick={() => void use()}
            >
              {/* i18n: Forms: button that sets this app's inbox as where the live site's forms send. */ intl.formatMessage({ id: "gnd0eyea", defaultMessage: "Send them to this inbox" })}
            </Button>
          </div>
        ) : (
          <p className="kit-callout__body">
            {/* i18n: Forms: in place of “Send them to this inbox”, for a Contributor (whose role doesn't include build mode). Editor and owner are roles. */ intl.formatMessage({ id: "frb22y8p", defaultMessage: "An editor or owner can set it." })}
          </p>
        )}
      </>
    );
  } else {
    body = (
      <>
        <p className="kit-callout__body">
          {hosted
            ? inbox.address
              ? intl.formatMessage(
                  /* i18n: Forms: on a hosted editor whose address isn't public. {address} is the editor's address, such as
                     https://cms.localhost, shown in code type. “Where it goes” is the section of each form that says where
                     its submissions are sent. */
                  { id: "gudy31ca", defaultMessage: "This editor’s address, <code>{address}</code>, isn’t one visitors’ browsers can reach, so the live site can’t send its forms here. In the preview, forms still send here, so you can test them. For the live site, give the editor a public address, or send each form somewhere else under “Where it goes” — a webhook, HubSpot or another service." },
                  { address: editorAddress(inbox.address), code },
                )
              : /* i18n: Forms: on a hosted editor whose address isn't public. “Where it goes” is the section of each form that says where its submissions are sent. */ intl.formatMessage({
                  id: "c3ajll7e",
                  defaultMessage: "This editor’s address isn’t one visitors’ browsers can reach, so the live site can’t send its forms here. In the preview, forms still send here, so you can test them. For the live site, give the editor a public address, or send each form somewhere else under “Where it goes” — a webhook, HubSpot or another service.",
                })
            : /* i18n: Forms: when this app runs on a computer of one's own. “Where it goes” is the section of each form that says where its submissions are sent. */ intl.formatMessage({
                id: "gy8pcor7",
                defaultMessage: "This app runs on this computer, so visitors’ browsers can’t reach its inbox. In the preview, forms still send here, so you can test them. For the live site, run this app on a server with a public address, or send each form somewhere else under “Where it goes” — a webhook, HubSpot or another service.",
              })}
        </p>
        {docs ? (
          <div className="kit-callout__actions">
            <a className="g-link" href={docs} target="_blank" rel="noreferrer">
              {/* i18n: Forms: link to the documentation on how the live site's forms reach this app's inbox. */ intl.formatMessage({ id: "og2ddhmo", defaultMessage: "How the inbox reaches the live site" })}
            </a>
          </div>
        ) : null}
      </>
    );
  }
  return (
    <div className="kit-callout" role="note">
      <ProofMark kind="bang" className="kit-callout__mark" />
      <div className="kit-callout__main">
        <p className="kit-callout__title">{/* i18n: Forms: the title of a step above the list of forms, while no address is set for the live site's forms. */ intl.formatMessage({ id: "fyq9k942", defaultMessage: "Where should the live site send submissions?" })}</p>
        {body}
      </div>
    </div>
  );
}
