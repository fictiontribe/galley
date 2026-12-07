import { useCallback, useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { RouteResponse } from "@galley/core/api";
import { api, isApiFailure } from "@/lib/api";
import { loginUrl } from "@/lib/session";
import { useMeta } from "@/lib/stores/meta";
import { useSites } from "@/lib/stores/sites";
import { Button, ErrorState, Logo, Spinner, buttonClass } from "@/ui";
import { editorAddress } from "./address";

type Answer = RouteResponse<"GET /api/open">;

type State =
  | { kind: "loading" }
  | { kind: "unregistered"; name: string; root: string }
  | { kind: "signed-out" }
  | { kind: "invalid" }
  | { kind: "error"; error: unknown };

/**
 * /open?root=<folder>&url=<page> — the site's own dev toolbar links here.
 * Opens the editor at that page, asks before adding a folder that isn't in
 * the list yet, and explains plainly when the link can't be followed.
 */
export function OpenScreen() {
  const intl = useIntl();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const root = params.get("root") ?? "";
  const url = params.get("url");
  const meta = useMeta((s) => s.meta);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [opening, setOpening] = useState(false);
  const product = meta?.brand.productName ?? "";

  const go = useCallback(
    async (answer: Extract<Answer, { state: "ready" }>) => {
      // A session made since this page loaded (the printed link opened meanwhile) has to be known first.
      if (!useMeta.getState().meta?.authenticated) await useMeta.getState().load();
      navigate(editorAddress(answer.siteId, answer.entry, url), { replace: true });
    },
    [navigate, url],
  );

  const resolve = useCallback(async () => {
    if (!root) {
      setState({ kind: "invalid" });
      return;
    }
    setState({ kind: "loading" });
    try {
      const answer = await api("GET /api/open", { query: { root, ...(url ? { url } : {}) } });
      if (answer.state === "ready") await go(answer);
      else setState({ kind: "unregistered", name: answer.name, root: answer.root });
    } catch (error) {
      if (isApiFailure(error) && (error.status === 401 || error.shape.code === "unauthorized")) {
        if (useMeta.getState().meta?.mode === "hosted") navigate(loginUrl(window.location.pathname + window.location.search), { replace: true });
        else setState({ kind: "signed-out" });
      } else if (isApiFailure(error) && (error.status === 400 || error.shape.code === "invalid")) setState({ kind: "invalid" });
      else setState({ kind: "error", error });
    }
  }, [root, url, go, navigate]);

  // i18n: Window title of the screen a site's own preview links to, to open one of its pages in this app. The product name follows it.
  const title = intl.formatMessage({ id: "lkipok0x", defaultMessage: "Open a site" });
  useEffect(() => {
    document.title = product ? `${title} · ${product}` : "";
    void resolve();
  }, [resolve, product, title]);

  const openSite = async () => {
    if (state.kind !== "unregistered") return;
    setOpening(true);
    try {
      await api("POST /api/sites/open", { body: { path: state.root } });
      void useSites.getState().load();
      await resolve();
    } catch (error) {
      setState({ kind: "error", error });
    } finally {
      setOpening(false);
    }
  };

  let body;
  switch (state.kind) {
    case "loading":
      body = (
        <p className="app-login__body app-open__working" role="status">
          <Spinner label={/* i18n: Screen reader label of the spinner while a page of the site is being opened. */ intl.formatMessage({ id: "cfgq3fed", defaultMessage: "Opening" })} />
          {/* i18n: Shown while the app opens a page of the site that the site's own preview linked to. */ intl.formatMessage({ id: "m4pu9exr", defaultMessage: "Opening the page…" })}
        </p>
      );
      break;
    case "unregistered":
      body = (
        <>
          <h1 className="app-login__title">
            {intl.formatMessage(
              /* i18n: Heading when a link asks to open a site that isn't in this app's list of sites yet. {name}
                 is the site's name; {product} is the name of this app. */
              { id: "hwp0c51y", defaultMessage: "Open “{name}” in {product}?" },
              { name: state.name, product },
            )}
          </h1>
          <p className="app-login__body">
            {/* i18n: Text under the heading that asks to open a site not in the list yet: the site's folder on this computer is shown below it. */ intl.formatMessage({
              id: "huy3sagf",
              defaultMessage: "It isn’t in your list of sites yet. Opening it adds it to the list; nothing in the folder changes until you publish.",
            })}
          </p>
          <p className="app-open__folder g-mono" title={state.root}>
            {state.root}
          </p>
          <div className="app-open__actions">
            <Link className={buttonClass("quiet", "md")} to="/">
              {/* i18n: Button that leaves a site not in the list unopened and goes to Sites. Keep it short. */ intl.formatMessage({ id: "jwfuk1tz", defaultMessage: "Not now" })}
            </Link>
            <Button
              variant="primary"
              busy={opening}
              busyLabel={/* i18n: The Open site button's label while it adds the site to the list. Keep it short. */ intl.formatMessage({ id: "dtndtv38", defaultMessage: "Opening…" })}
              onClick={() => void openSite()}
              data-autofocus
              autoFocus
            >
              {/* i18n: Button that adds a site to this app's list of sites and opens it. Keep it short. */ intl.formatMessage({ id: "z383dcgj", defaultMessage: "Open site" })}
            </Button>
          </div>
        </>
      );
      break;
    case "signed-out":
      body = (
        <>
          <h1 className="app-login__title">
            {/* i18n: Heading when a link from a site's preview reaches this app before the person has opened it from the link it printed (in the terminal) when it started. */ intl.formatMessage({
              id: "klt9hvox",
              defaultMessage: "Open the app from its link first.",
            })}
          </h1>
          <p className="app-login__body">
            {/* i18n: Text under “Open the app from its link first.”. The link is the one this app printed (in the terminal) when it started. */ intl.formatMessage({
              id: "aymp1c7s",
              defaultMessage: "For safety, this app only opens from the link it printed when it started. Open that link in this browser, then try again.",
            })}
          </p>
          <div className="app-open__actions">
            <Button variant="primary" onClick={() => void resolve()} autoFocus>
              {/* i18n: Button that tries to open the page again. Keep it short. */ intl.formatMessage({ id: "ez68hpzk", defaultMessage: "Try again" })}
            </Button>
          </div>
        </>
      );
      break;
    case "invalid":
      body = (
        <>
          <h1 className="app-login__title">
            {/* i18n: Heading when a link meant to open a page of a site has no site folder in it, or a wrong one. */ intl.formatMessage({ id: "ouuw4ugb", defaultMessage: "That link isn’t one this app can open." })}
          </h1>
          <p className="app-login__body">
            {/* i18n: Text under “That link isn’t one this app can open.”. */ intl.formatMessage({ id: "qv6z0xff", defaultMessage: "It needs the folder of a site on this computer. Choose the site from your list instead." })}
          </p>
          <div className="app-open__actions">
            <Link className={buttonClass("primary", "md")} to="/">
              {/* i18n: Button that opens Sites, the list of sites this app looks after. Keep it short. */ intl.formatMessage({ id: "mp6ovq0z", defaultMessage: "Go to your sites" })}
            </Link>
          </div>
        </>
      );
      break;
    case "error":
      body = (
        <ErrorState
          compact
          title={/* i18n: Error title when a page a site's preview linked to couldn't be opened. */ intl.formatMessage({ id: "m7b42tk1", defaultMessage: "Couldn’t open that page" })}
          error={state.error}
          onRetry={() => void resolve()}
        />
      );
      break;
  }

  return (
    <main className="app-login">
      <div className="g-sheet g-crop app-login__sheet app-open" aria-busy={state.kind === "loading"}>
        <div className="app-login__brand">
          <Logo />
          <span className="g-brand__name">{product}</span>
        </div>
        {body}
      </div>
    </main>
  );
}
