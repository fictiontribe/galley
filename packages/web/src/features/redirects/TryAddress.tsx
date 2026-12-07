/** "Try an address": type an old address, see where a visitor ends up and through which redirects. */
import { useState, type FormEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { RedirectTrace } from "@galley/core/redirects-info";
import { api, errorShape } from "@/lib/api";
import { Button, Input, ProofMark } from "@/ui";
import { kindWord } from "./words";

const code = (chunks: ReactNode) => <span className="g-mono">{chunks}</span>;

function Outcome({ trace }: { trace: RedirectTrace }) {
  const intl = useIntl();

  if (trace.otherDomain) {
    return (
      <p className="redir-try__line">
        <span>
          {/* i18n: Try an address: the address typed is on another domain. {domain} is that domain, in code type. */ intl.formatMessage(
            { id: "s5vthtlb", defaultMessage: "<code>{domain}</code> isn’t this site’s address, so this site’s redirects never see it." },
            { domain: trace.otherDomain, code },
          )}
        </span>
      </p>
    );
  }
  if (trace.hops.length === 0) {
    return (
      <div className="redir-try__result">
        <p className="redir-try__line">
          {trace.finalKind === "page" ? (
            <span>
              {/* i18n: Try an address: no redirect applies and the address is a page. {path} is the address, in code type; {title} the page's title. */ intl.formatMessage(
                { id: "jepr0hq4", defaultMessage: "No redirect: <code>{path}</code> is the page “{title}”." },
                { path: trace.path, title: trace.finalTitle ?? "", code },
              )}
            </span>
          ) : trace.finalKind === "file" ? (
            <span>
              {/* i18n: Try an address: no redirect applies and the address is a file (an image, a PDF). {path} is the address, in code type. */ intl.formatMessage(
                { id: "ubpc5g4y", defaultMessage: "No redirect: <code>{path}</code> is a file on the site." },
                { path: trace.path, code },
              )}
            </span>
          ) : (
            <span>
              {/* i18n: Try an address: no redirect applies and nothing is at the address, so the site's not-found page shows. {path} is the address, in code type. */ intl.formatMessage(
                { id: "bil3imx7", defaultMessage: "No redirect, and nothing is at <code>{path}</code>: visitors see the missing-page page." },
                { path: trace.path, code },
              )}
            </span>
          )}
        </p>
        {trace.nearMiss ? (
          <p className="redir-try__note">
            {/* i18n: Try an address: a redirect exists for an address that differs only in its last slash or capital letters. {address} is that redirect's old address, in code type. */ intl.formatMessage(
              { id: "obti8rem", defaultMessage: "There is one for <code>{address}</code>, which differs only by the trailing slash or capitals. Most hosts treat those as different addresses." },
              { address: trace.nearMiss, code },
            )}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="redir-try__result">
      <ol className="redir-try__hops">
        {trace.hops.map((hop, index) => (
          <li key={`${index}:${hop.from}`}>
            <span className="g-mono">{hop.from}</span>
            <span className="redir-arrow" aria-label={/* i18n: Try an address: screen reader words for the arrow between an old address and its new one. */ intl.formatMessage({ id: "zy00zuo8", defaultMessage: "goes to" })}>
              →
            </span>
            <span className="g-mono">{hop.to}</span>
            <span className="redir-kind">
              {kindWord(hop.status)} <span className="redir-kind__code g-mono">{hop.status}</span>
            </span>
          </li>
        ))}
      </ol>
      {trace.loop ? (
        <p className="redir-try__line redir-try__line--danger">
          <ProofMark kind="bang" /> <span>{/* i18n: Try an address: the redirects lead back to where they started. */ intl.formatMessage({ id: "a7gmsswt", defaultMessage: "This goes round in a circle: visitors never arrive anywhere." })}</span>
        </p>
      ) : trace.finalKind === "external" ? (
        <p className="redir-try__line">
          <span>
            {/* i18n: Try an address: the redirects end on another website. {address} is where, in code type. */ intl.formatMessage(
              { id: "dio9j8jg", defaultMessage: "Ends on another site: <code>{address}</code>." },
              { address: trace.final, code },
            )}
          </span>
        </p>
      ) : trace.finalKind === "page" ? (
        <p className="redir-try__line redir-try__line--ok">
          <ProofMark kind="reg" />
          <span>
            {trace.hops.length > 1
              ? /* i18n: Try an address: the redirects end on a page of the site after more than one redirect. {title} is the page's title, {address} its address in code type, {count} the number of redirects (two or more). */ intl.formatMessage(
                  { id: "nv9yyzy7", defaultMessage: "Ends on “{title}”, <code>{address}</code>, after {count, plural, one {# step} other {# steps}}." },
                  { title: trace.finalTitle ?? "", address: trace.final, count: trace.hops.length, code },
                )
              : /* i18n: Try an address: one redirect leads to a page of the site. {title} is the page's title, {address} its address in code type. */ intl.formatMessage(
                  { id: "chntqe4f", defaultMessage: "Ends on “{title}”, <code>{address}</code>." },
                  { title: trace.finalTitle ?? "", address: trace.final, code },
                )}
          </span>
        </p>
      ) : trace.finalKind === "file" ? (
        <p className="redir-try__line redir-try__line--ok">
          <span>
            {/* i18n: Try an address: the redirects end on a file of the site (an image, a PDF). {address} is its address, in code type. */ intl.formatMessage(
              { id: "x90v0myy", defaultMessage: "Ends on the file <code>{address}</code>." },
              { address: trace.final, code },
            )}
          </span>
        </p>
      ) : (
        <p className="redir-try__line redir-try__line--danger">
          <ProofMark kind="bang" />
          <span>
            {/* i18n: Try an address: the redirects end where nothing is, so the site's not-found page shows. {address} is that address, in code type. */ intl.formatMessage(
              { id: "b27co1qo", defaultMessage: "Ends at <code>{address}</code>, where nothing is: visitors see the missing-page page." },
              { address: trace.final, code },
            )}
          </span>
        </p>
      )}
    </div>
  );
}

export function TryAddress({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const [address, setAddress] = useState("");
  const [trace, setTrace] = useState<RedirectTrace | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!address.trim()) return;
    setBusy(true);
    try {
      setTrace(await api("POST /api/sites/:siteId/redirects/try", { params: { siteId }, body: { address } }));
      setProblem(null);
    } catch (error) {
      setProblem(errorShape(error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="app-card app-card--pad redir-panel" aria-labelledby="redir-try-title">
      <h2 id="redir-try-title" className="app-section__title">
        {/* i18n: Redirects: heading of the card where you type an old address and see where a visitor ends up. */ intl.formatMessage({ id: "srkwy448", defaultMessage: "Try an address" })}
      </h2>
      <form className="redir-try__form" onSubmit={(event) => void submit(event)}>
        <Input
          size="sm"
          mono
          value={address}
          placeholder={/* i18n-ignore: a sample page address */ "/an-old-page/"}
          // i18n: Try an address: screen reader label of the address input.
          aria-label={intl.formatMessage({ id: "f9wei4x7", defaultMessage: "An old address" })}
          onChange={(event) => setAddress(event.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          type="submit"
          busy={busy}
          // i18n: Try an address: the Try button while it works out where the address leads. Short.
          busyLabel={intl.formatMessage({ id: "jf340nh3", defaultMessage: "Trying…" })}
        >
          {/* i18n: Try an address: button that works out where the typed address leads. Short. */ intl.formatMessage({ id: "ajq0nnrq", defaultMessage: "Try" })}
        </Button>
      </form>
      {problem ? (
        <p className="redir-try__line redir-try__line--danger">{problem}</p>
      ) : trace ? (
        <Outcome trace={trace} />
      ) : (
        <p className="g-hint">{/* i18n: Try an address: under the input before anything is tried. “It” is an old address. */ intl.formatMessage({ id: "lu5fdfas", defaultMessage: "See exactly where a visitor who types it ends up." })}</p>
      )}
    </section>
  );
}
