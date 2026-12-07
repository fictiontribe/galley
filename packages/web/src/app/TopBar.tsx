import { lazy, Suspense, useEffect, useState } from "react";
import { useIntl, type IntlShape } from "react-intl";
import { useMatch, useNavigate } from "react-router-dom";
import type { FileChange } from "@galley/core/types";
import { message } from "@/lib/intl";
import { useNameOf } from "@/lib/names";
import { useChanges, usePendingCount } from "@/lib/stores/changes";
import { notify } from "@/lib/stores/toasts";
import { useMay } from "@/lib/may";
import { Badge, Breadcrumbs, Button, ConfirmDialog, Count, IconButton, keyName } from "@/ui";
import { AccountMenu } from "@/features/accounts/AccountMenu";
import { TopBarAdditions } from "@/additions/places";
import { useChrome } from "./chrome";

// The publish dialog (and Proof's helpers it brings) loads the first time it's wanted.
const loadPublishDialog = () => import("@/features/proof/PublishDialog");
const PublishDialog = lazy(() => loadPublishDialog().then((m) => ({ default: m.PublishDialog })));

/** Inside a site (`siteHome` set) its name is never a crumb: the sidebar's header carries it, so crumbs show only depth. */
function Crumbs({ siteHome }: { siteHome?: string }) {
  const { crumbs, tag } = useChrome((s) => s.topBar);
  return (
    <>
      <Breadcrumbs items={siteHome ? crumbs.filter((crumb) => crumb.to !== siteHome) : crumbs} />
      {tag ? (
        <Badge tone={tag.tone} className="app-hide-narrow">
          {tag.label}
        </Badge>
      ) : null}
    </>
  );
}

/** Top bar outside a site: breadcrumbs and the search shortcut. */
export function HomeTopBar() {
  const intl = useIntl();
  const openPalette = useChrome((s) => s.setPaletteOpen);
  return (
    <header className="g-toolbar app-toolbar">
      <Crumbs />
      <span className="g-toolbar__spacer" />
      <IconButton
        icon="search"
        label={intl.formatMessage(
          { id: "ypxh5m0x", defaultMessage: "Search and jump ({shortcut})", description: "Top bar button that opens the command palette. {shortcut} is its keyboard shortcut, such as ⌘ K." },
          { shortcut: `${keyName("mod")} K` },
        )}
        onClick={() => openPalette(true)}
      />
      <TopBarAdditions />
      <AccountMenu />
    </header>
  );
}

const NO_FILES: FileChange[] = [];

/** "Home page, About page, and 2 more" for confirmations, as a list in the app's language. */
function describeFiles(names: string[], intl: IntlShape): string {
  if (names.length <= 3) return intl.formatList(names);
  const more = intl.formatMessage(
    { id: "mwtmpte1", defaultMessage: "{count, plural, one {# more} other {# more}}", description: "Last item of a list of page names that was cut short, as in “Home page, About page, and 2 more”." },
    { count: names.length - 2 },
  );
  return intl.formatList([...names.slice(0, 2), more]);
}

/**
 * Said where the Publish button would be, to someone whose role doesn't
 * publish. The bar has room for a few words beside Proof, so it shows the
 * short line; the whole sentence is its tooltip and what a screen reader
 * reads, and Proof's own page says it in full too.
 */
export const NO_PUBLISH_LINE = message({
  id: "igcjse92",
  defaultMessage: "You can change the site and see Proof. An editor or owner publishes.",
  description: "Where the Publish button would be, for a Contributor (who may not publish): tooltip and screen reader text. Proof is the screen listing changes waiting to be published; Publish puts them live. Editor and owner are roles.",
});
export const NO_PUBLISH_SHORT = message({
  id: "lt3mh738",
  defaultMessage: "An editor or owner publishes.",
  description: "Short form of the note shown where the Publish button would be, for a Contributor. Editor and owner are roles.",
});

/**
 * Top bar inside a site: breadcrumbs, status tag, then Proof n · Publish. The
 * pending count lives here, beside Publish; on Proof itself the button would
 * lead where you are, so it goes. Discarding everything is Proof's "Discard
 * all"; its confirmation lives here with the other site-wide dialog.
 */
export function SiteTopBar({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const onProof = useMatch("/sites/:siteId/proof") !== null;
  const pending = usePendingCount();
  const files = useChanges((s) => s.changes?.files) ?? NO_FILES;
  const discard = useChanges((s) => s.discard);
  const { publishOpen, setPublishOpen, discardOpen, setDiscardOpen } = useChrome();
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");

  const [publishMounted, setPublishMounted] = useState(false);
  useEffect(() => {
    if (publishOpen) setPublishMounted(true);
  }, [publishOpen]);
  const name = useNameOf();
  const names = files.map((file) => name(file));
  const noPublishLine = intl.formatMessage(NO_PUBLISH_LINE);

  return (
    <header className="g-toolbar app-toolbar">
      <Crumbs siteHome={`/sites/${siteId}`} />
      <span className="g-toolbar__spacer" />
      {onProof ? null : (
        <Button variant="secondary" size="sm" onClick={() => navigate(`/sites/${siteId}/proof`)}>
          {intl.formatMessage({ id: "bwgi2iwh", defaultMessage: "Proof", description: "Top bar button that opens Proof, the screen listing every change waiting to be published. Proof is a Galley feature name (glossary term)." })}{" "}
          <Count
            value={pending}
            quiet
            label={intl.formatMessage(
              { id: "zbw01jra", defaultMessage: "{count, plural, one {# change to proof} other {# changes to proof}}", description: "Screen reader label of the count on the Proof button in the top bar: changes waiting to be checked in Proof." },
              { count: pending },
            )}
          />
        </Button>
      )}
      {mayPublish ? (
        <Button
          variant="primary"
          size="sm"
          disabled={pending === 0}
          title={pending === 0 ? intl.formatMessage({ id: "e5qntlq0", defaultMessage: "Nothing to publish", description: "Tooltip of the disabled Publish button in the top bar when no change is waiting." }) : undefined}
          onPointerEnter={() => void loadPublishDialog()}
          onFocus={() => void loadPublishDialog()}
          onClick={() => setPublishOpen(true)}
        >
          {intl.formatMessage({ id: "xcf1mzdy", defaultMessage: "Publish", description: "Top bar button (a verb) that opens the publish dialog, which puts the waiting changes live. Publish is a Galley feature name (glossary term)." })}
        </Button>
      ) : (
        <span className="accounts-no-publish" title={noPublishLine}>
          <span aria-hidden="true">{intl.formatMessage(NO_PUBLISH_SHORT)}</span>
          <span className="g-sr">{noPublishLine}</span>
        </span>
      )}
      <TopBarAdditions />
      <AccountMenu />

      {mayPublish && (publishMounted || publishOpen) ? (
        <Suspense fallback={null}>
          <PublishDialog siteId={siteId} open={publishOpen} onClose={() => setPublishOpen(false)} />
        </Suspense>
      ) : null}
      <ConfirmDialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title={intl.formatMessage(
          { id: "a1rsir9h", defaultMessage: "{count, plural, one {Discard # change?} other {Discard # changes?}}", description: "Title of the dialog confirming Proof's Discard all: throws away every unpublished change." },
          { count: pending },
        )}
        body={intl.formatMessage(
          {
            id: "d9le4hzx",
            defaultMessage: "This removes your unpublished edits to {pages}. What’s already published stays as it is.",
            description: "Body of the dialog confirming Discard all. {pages} is a list of page names, such as “Home page, About page, and 2 more”.",
          },
          { pages: describeFiles(names, intl) },
        )}
        confirmLabel={intl.formatMessage(
          { id: "eeub2ofq", defaultMessage: "{count, plural, one {Discard # change} other {Discard # changes}}", description: "Confirm button of the Discard all dialog." },
          { count: pending },
        )}
        busyLabel={intl.formatMessage({ id: "uabpncmr", defaultMessage: "Discarding…", description: "The Discard all dialog's button while the changes are being thrown away." })}
        errorTitle={intl.formatMessage({ id: "p41o91fa", defaultMessage: "Couldn’t discard", description: "Title of the error in the Discard all dialog when discarding fails." })}
        onConfirm={async () => {
          await discard();
          notify({
            tone: "neutral",
            title: intl.formatMessage({ id: "yjb9bm2f", defaultMessage: "Changes discarded", description: "Toast title after Discard all." }),
            body: intl.formatMessage({ id: "n68m9b36", defaultMessage: "The site is back to its last published version.", description: "Toast body after Discard all." }),
          });
        }}
      />
    </header>
  );
}
