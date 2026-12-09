/** Pieces the account screens share: a settings-style section, and a one-time link shown once. */
import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import type { OneTimeLink } from "@galley/core/install/accounts";
import { absoluteTime } from "@/lib/format";
import { Button, ProofMark } from "@/ui";
import { copyText } from "@/features/deploy/parts";
import { timeLeft } from "./logic";

export function Section({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="app-settings__section" id={id} aria-labelledby={`${id}-title`}>
      <header className="app-settings__section-head">
        <h2 className="app-section__title" id={`${id}-title`}>
          {title}
        </h2>
        {description ? <p className="app-settings__section-text">{description}</p> : null}
      </header>
      <div className="app-settings__section-body">{children}</div>
    </section>
  );
}

/**
 * A one-time link, shown the once it exists: the address to send, Copy, when
 * it stops working, and whether it was e-mailed too. The server keeps only
 * its hash, so it is never shown again: `kind` says how to get another. A
 * new-password link the server e-mailed to someone else comes without its
 * address (`url: null`): then only that it was e-mailed, and when it stops
 * working.
 */
export function LinkOnce({ link, who, kind }: { link: OneTimeLink; who: string; kind: "invitation" | "password" }) {
  const intl = useIntl();
  const when = timeLeft(link.expiresAt);
  // A link the server e-mailed to the person it is for, and didn't hand back here: nothing to copy.
  if (link.url === null) {
    return (
      <div className="accounts-link" role="status">
        <p className="accounts-link__lede">
          {intl.formatMessage(
            // i18n: In People, after making a new-password link the server e-mailed to the person it is for. {who} is their name or e-mail.
            { id: "iif4oz6d", defaultMessage: "The link was e-mailed to {who}, and isn’t shown here." },
            { who },
          )}
        </p>
        <p className="accounts-link__note">
          <ProofMark kind="bang" />
          <span title={absoluteTime(link.expiresAt)}>
            {intl.formatMessage(
              // i18n: Under a new-password link the server e-mailed, in People. {when} is how long until it stops working, as Intl says it: “in 7 days”, “in 45 minutes”, or “now”.
              { id: "su1z92qn", defaultMessage: "It works once, and stops working {when}. If it doesn’t arrive, make a new one here." },
              { when },
            )}
          </span>
        </p>
      </div>
    );
  }
  const url = link.url;
  return (
    <div className="accounts-link" role="status">
      <p className="accounts-link__lede">
        {link.emailed
          ? intl.formatMessage(
              // i18n: In People, above a one-time link (an invitation or a new-password link) the server also e-mailed. {who} is the person's name or e-mail. The link follows the colon.
              { id: "ik8ja2pd", defaultMessage: "This link was e-mailed to {who}. You can also send it yourself:" },
              { who },
            )
          : intl.formatMessage(
              // i18n: In People, above a one-time link (an invitation or a new-password link) to send by hand. {who} is the person's name or e-mail. The link follows the colon.
              { id: "sgqcwtlh", defaultMessage: "Send this link to {who} yourself — by e-mail, chat, however you like:" },
              { who },
            )}
      </p>
      <div className="accounts-link__row">
        <input
          className="accounts-link__url g-mono"
          readOnly
          value={url}
          aria-label={/* i18n: Screen-reader label of the box that holds a one-time link's address, in People. */ intl.formatMessage({ id: "gtkwca10", defaultMessage: "The link" })}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button size="sm" variant="secondary" icon="copy" onClick={() => copyText(url, "Link")}>
          {/* i18n: Button beside a one-time link in People: copies its address. Keep it short. */ intl.formatMessage({ id: "nutksjsu", defaultMessage: "Copy link" })}
        </Button>
      </div>
      <p className="accounts-link__note">
        <ProofMark kind="bang" />
        <span title={absoluteTime(link.expiresAt)}>
          {intl.formatMessage(
            /* i18n: Under a one-time link in People, which is shown only this once. {when} is how long until it stops working, as Intl
               says it: “in 7 days”, “in 45 minutes”, or “now”. The last sentence says how to get another: for an invitation, take it
               back and invite the person again; for a new-password link, make a new one. */
            { id: "y88b3ghg", defaultMessage: "It works once, and stops working {when}. It isn’t shown again: {kind, select, invitation {to send a new one, take this invitation back and invite them again.} other {to get another, make a new one here.}}" },
            { when, kind },
          )}
        </span>
      </p>
    </div>
  );
}
