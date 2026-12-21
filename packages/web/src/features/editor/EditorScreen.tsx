import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { clearOffer, offeredFiles } from "@/features/chat/Files";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useTopBar, type TopBarConfig } from "@/app/chrome";
import type { BuilderSource } from "@/features/builder/useArrange";
import { ChatHeadActions } from "@/features/chat/ChatHeadActions";
import { ChatPanel } from "@/features/chat/ChatPanel";
import { useAssistantReady } from "@/features/chat/ready";
import { useChatUi } from "@/features/chat/store";
import { EntryForm } from "@/features/content/EntryForm";
import { PreviewPane } from "@/features/preview/PreviewPane";
import { WidthControl } from "@/features/preview/PreviewToolbar";
import { visibleCollections } from "@/lib/collections";
import { entryName, friendlyLabel } from "@/lib/format";
import { message } from "@/lib/intl";
import { SOURCE_LANGUAGE } from "@/lib/language";
import { useChanges } from "@/lib/stores/changes";
import { useSite } from "@/lib/stores/site";
import { usePreviewStatus } from "@/lib/stores/preview";
import { useMay } from "@/lib/may";
import { EmptyState, ErrorState, IconButton, Skeleton, SplitPane, Toggle, buttonClass, usePaneControls, type PaneSpec } from "@/ui";
import { EditorProvider, useEditor } from "./EditorContext";

/* i18n: Name of the editor's left pane, the form with the page's fields: on its folded rail, its head and
   for screen readers. Form is a glossary term. Keep it short. */
const FORM_NAME = message({ id: "szhevsvp", defaultMessage: "Form" });
/* i18n: Name of the editor's middle pane, the site running with your changes: on its folded rail and for
   screen readers. Preview is a glossary term. Keep it short. */
const PREVIEW_NAME = message({ id: "vpvcqelz", defaultMessage: "Preview" });
/* i18n: Name of the editor's right pane, the chat with the assistant: on its folded rail and for screen
   readers. The assistant is a glossary term. Keep it short. */
const CHAT_NAME = message({ id: "ze6ltlos", defaultMessage: "Assistant" });

const FORM: Omit<PaneSpec, "label"> = { id: "form", size: 380, min: 300, max: 640, collapsible: true };
const PREVIEW: Omit<PaneSpec, "label"> = { id: "preview", min: 320, collapsible: true };
const CHAT: Omit<PaneSpec, "label"> = { id: "chat", size: 360, min: 300, max: 560, collapsible: true };

function CollapseButton({ paneId, side }: { paneId: string; side: "left" | "right" }) {
  const intl = useIntl();
  const controls = usePaneControls(paneId);
  if (!controls) return null;
  return (
    <IconButton
      icon={side === "left" ? "panel-left" : "panel-right"}
      label={intl.formatMessage(
        /* i18n: Button in the head of an editor pane that folds it to a slim rail. One whole phrase per
           pane: the form (the page's fields), the preview, the assistant. {name} is a pane's name as its
           heading shows it, for any other pane. */
        { id: "zlfsjsh8", defaultMessage: "{pane, select, form {Hide form} preview {Hide preview} chat {Hide assistant} other {Hide {name}}}" },
        { pane: paneId, name: controls.label },
      )}
      onClick={controls.toggle}
      tooltipSide={side === "left" ? "right" : "left"}
    />
  );
}

/** A pane's head row; the hide button sits at `buttonAt` so it never crowds the pane's own controls. */
function PaneHead({ children, paneId, side, buttonAt = "end" }: { children: ReactNode; paneId: string; side: "left" | "right"; buttonAt?: "start" | "end" }) {
  const button = <CollapseButton paneId={paneId} side={side} />;
  return (
    <div className="g-pane__head app-pane-head">
      {buttonAt === "start" ? button : null}
      {children}
      {buttonAt === "end" ? button : null}
    </div>
  );
}

/** The entry's header: breadcrumbs + Edited tag in the top bar, kind in the form pane. */
function useEntryHeader(): void {
  const intl = useIntl();
  const { entry, path, collection, siteId } = useEditor();
  // A deleted post whose collection's folder moved is in no collection now: the server's split still counts it a post.
  const waitingPost = useChanges((s) => (entry ? (s.pending?.posts.some((post) => post.entry === entry.path) ?? false) : false));
  const config: TopBarConfig = {
    crumbs: [
      collection
        ? { label: collection.label, to: `/sites/${siteId}/c/${encodeURIComponent(collection.id)}` }
        : {
            // i18n: Breadcrumb (and window title) of the editor when the page open belongs to no collection.
            label: intl.formatMessage({ id: "p9rrauti", defaultMessage: "Editor" }),
          },
      {
        label: entry
          ? entryName(entry.path, entry.title)
          : path
            ? friendlyLabel(path)
            : /* i18n: Last breadcrumb (and window title) of the editor when no page is open yet. */ intl.formatMessage({ id: "ixhih91u", defaultMessage: "Choose a page" }),
      },
    ],
    tag:
      entry?.status === "modified"
        ? {
            // i18n: Tag beside the breadcrumbs: the page open has unpublished changes. Edited is a change state, with New and Deleted. Keep it short.
            label: intl.formatMessage({ id: "lm8d2x9q", defaultMessage: "Edited" }),
            tone: "change",
          }
        : entry?.status === "added"
          ? {
              // i18n: Tag beside the breadcrumbs: the page open is new and not published yet. A change state, with Edited and Deleted. Keep it short.
              label: intl.formatMessage({ id: "lcn76j58", defaultMessage: "New" }),
              tone: "insert",
            }
          : entry?.status === "deleted"
            ? {
                // i18n: Tag beside the breadcrumbs: the page open is deleted, waiting to be published. A change state, with Edited and New. Keep it short.
                label: intl.formatMessage({ id: "gz2zxe5v", defaultMessage: "Deleted" }),
                tone: "delete",
              }
            : undefined,
    // A post publishes from here, on its own: an entry of a collection of entries, as the server splits pending work.
    ...(entry && ((collection?.kind === "entries" && collection.kit !== "forms") || waitingPost) ? { entry: { path: entry.path, url: entry.url ?? null } } : {}),
  };
  useTopBar(config);
}

function FormPane() {
  const intl = useIntl();
  const { siteId, path, entry, entryLoading, entryError, entryStatus, refresh, collection, unmatchedUrl } = useEditor();
  const model = useSite((s) => s.detail?.model);
  const mayPublishPost = useMay()("POST /api/sites/:siteId/entries/publish");
  const first = visibleCollections(model)[0];

  const browse = first ? (
    <Link className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/c/${encodeURIComponent(first.id)}`}>
      {intl.formatMessage(
        /* i18n: Button in the editor's empty form pane that opens the site's first collection.
           {collection} is the collection's name as the site names it, such as Pages or Journal (in lower
           case in English only). */
        { id: "v4d2aiya", defaultMessage: "Browse {collection}" },
        // The site's own name for it: English writes it in lower case mid-sentence ("Browse pages"); other languages keep it as the site wrote it.
        { collection: intl.locale === SOURCE_LANGUAGE ? first.label.toLowerCase() : first.label },
      )}
    </Link>
  ) : null;

  let body: ReactNode;
  if (!path && unmatchedUrl) {
    body = (
      <EmptyState
        compact
        title={/* i18n: Heading in the editor's form pane when the address shown in the preview is no page's content. */ intl.formatMessage({ id: "v1krooa2", defaultMessage: "Nothing to edit at this address." })}
        body={intl.formatMessage(
          /* i18n: Text under “Nothing to edit at this address.”. {address} is that address on the site, such as
             /search/, shown in a code font between the <code> tags. */
          { id: "w5ohnfw1", defaultMessage: "No page’s content lives at <code>{address}</code>, so there’s no form for it. The preview shows that address; follow a link there to a page you can edit." },
          { address: unmatchedUrl, code: (chunks) => <span className="g-mono">{chunks}</span> },
        )}
        actions={browse}
      />
    );
  } else if (!path) {
    body = (
      <EmptyState
        compact
        title={/* i18n: Heading in the editor's form pane when no page is open. */ intl.formatMessage({ id: "iddurugv", defaultMessage: "Choose a page to edit." })}
        body={/* i18n: Text under “Choose a page to edit.”. */ intl.formatMessage({ id: "mnbu8gm8", defaultMessage: "Pick one from the sidebar, or click a link in the preview." })}
        actions={browse}
      />
    );
  } else if (entryLoading) {
    body = (
      <div className="app-form-skeleton" aria-busy="true">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="app-form-skeleton__field">
            <Skeleton width={90 + index * 12} height={12} />
            <Skeleton height={32} />
          </div>
        ))}
      </div>
    );
  } else if (entry?.status === "deleted") {
    // A deletion waiting to be published: what is live, read-only, in the preview. It is published or discarded from the top bar.
    body = (
      <EmptyState
        compact
        title={intl.formatMessage(
          /* i18n: Heading in the editor's form pane when the page open is deleted and the deletion isn't published yet. {one} is what one
             entry is called, from the site's config, such as “page” or “post”. */
          { id: "k1j4v79v", defaultMessage: "This {one} is deleted." },
          { one: collection?.singular ?? entryName(entry.path, entry.title) },
        )}
        body={intl.formatMessage(
          /* i18n: Under “This page is deleted.” in the editor. {publisher} is you when the person may publish, other when an editor or
             owner (roles) has to. The preview beside it shows the page as it is live now. */
          { id: "ka6ohw0v", defaultMessage: "It comes off the site when {publisher, select, you {you publish} other {an editor or owner publishes}}. The preview shows it as it is live now." },
          { publisher: mayPublishPost ? "you" : "other" },
        )}
      />
    );
  } else if (entryStatus === "error" && !entry) {
    body = (
      <ErrorState
        compact
        title={/* i18n: Error title in the editor's form pane when the page's content couldn't be loaded. */ intl.formatMessage({ id: "yn74oruq", defaultMessage: "Couldn’t open this page" })}
        error={entryError}
        onRetry={() => void refresh()}
      />
    );
  } else {
    body = <EntryForm siteId={siteId} path={path} />;
  }

  const formName = intl.formatMessage(FORM_NAME);
  return (
    <section className="g-pane app-pane" aria-label={formName}>
      <PaneHead paneId="form" side="left">
        <span className="g-eyebrow app-pane-head__title">
          {entry ? (collection?.singular ?? /* i18n: Head of the editor's form pane when the page's collection has no name for one of its items. Entry is a glossary term. Keep it short. */ intl.formatMessage({ id: "jgyebmiw", defaultMessage: "Entry" })) : formName}
        </span>
        <span className="g-toolbar__spacer" />
      </PaneHead>
      <div className="app-pane__fill">{body}</div>
    </section>
  );
}

function PreviewPaneShell() {
  const intl = useIntl();
  const { siteId, urlPath, navigate, previewMode, setPreviewMode, setSelection, entry, formStore } = useEditor();
  const hasLive = Boolean(usePreviewStatus(siteId)?.baselineUrl);
  const compare = hasLive && previewMode === "split";
  // A deleted page is only on the live site, so that is what shows.
  const deleted = entry?.status === "deleted";
  const chat = usePaneControls("chat");
  const form = usePaneControls("form");
  // Text (or an image) that is part of the design goes to the assistant, with the selection as its context.
  const ask = (text: string, kind: "text" | "image" = "text") => {
    if (text) setSelection({ text });
    /* i18n: The start of a message to the assistant, put in the chat box after someone clicks text on the
       page in the preview; they type the rest. {text} is the text they clicked. Keep the end open (the
       trailing space included): their words follow it. */
    const change = message({ id: "h9m1atqv", defaultMessage: "Change “{text}” to " });
    /* i18n: The start of a message to the assistant, put in the chat box after someone clicks an image in
       the preview; they type the rest. {text} is the image's description. Keep the end open (the trailing
       space included): their words follow it. */
    const replace = message({ id: "fh73gh7h", defaultMessage: "Replace the image “{text}” with " });
    /* i18n: The start of a message to the assistant, put in the chat box after someone clicks an image
       without a description in the preview; they type the rest. Keep the end open (the trailing space
       included): their words follow it. */
    const replaceClicked = message({ id: "zdn9omk7", defaultMessage: "Replace the image I clicked with " });
    const draft = intl.formatMessage(kind === "image" ? (text ? replace : replaceClicked) : change, { text });
    useChatUi.getState().offerDraft(siteId, draft);
    if (chat?.collapsed) chat.toggle();
  };
  // An image click-to-edit can't place: show the form, at its sections, where section images live.
  const showForm = () => {
    if (form?.collapsed) form.toggle();
    requestAnimationFrame(() => {
      const pane = document.querySelector<HTMLElement>(".app-form");
      const sections = pane?.querySelector<HTMLElement>('[data-path="sections"], [data-path="blocks"]');
      const target = sections ?? pane;
      target?.scrollIntoView({ block: "start", behavior: "smooth" });
      target?.querySelector<HTMLElement>("button, input, textarea")?.focus({ preventScroll: true });
    });
  };
  // Arrange's "Edit content": the section's card in the form, opened and scrolled to.
  const builder = useMemo<BuilderSource>(
    () => ({
      entry,
      store: formStore,
      onEditSection: (field, index) => {
        if (form?.collapsed) form.toggle();
        formStore?.actions.revealField([field, index]);
      },
    }),
    [entry, formStore, form],
  );
  return (
    <section className="g-pane app-pane app-pane--preview" aria-label={intl.formatMessage(PREVIEW_NAME)}>
      <PaneHead paneId="preview" side="right">
        <WidthControl />
        {hasLive && !deleted ? (
          <span className="app-compare" title={/* i18n: Tooltip of the Compare with live site switch above the preview. */ intl.formatMessage({ id: "dnbkxy5c", defaultMessage: "Your changes beside the site visitors see now" })}>
            <Toggle
              label={/* i18n: Switch above the preview that shows the live site beside your changes. Live site is a glossary term. Keep it short. */ intl.formatMessage({ id: "pmi371iy", defaultMessage: "Compare with live site" })}
              checked={compare}
              onChange={(on) => setPreviewMode(on ? "split" : "proposed")}
            />
          </span>
        ) : null}
        <span className="g-toolbar__spacer" />
      </PaneHead>
      <div className="app-pane__fill">
        <PreviewPane siteId={siteId} urlPath={urlPath} onNavigate={navigate} mode={deleted && hasLive ? "live" : compare ? "split" : "proposed"} onSelection={setSelection} onAsk={ask} onShowForm={showForm} builder={builder} widths={false} />
      </div>
    </section>
  );
}

function ChatPane({ initialMessage }: { initialMessage?: string }) {
  const intl = useIntl();
  const { siteId, chatContext } = useEditor();
  const token = useLocation().state?.offer;
  const offer = useRef(offeredFiles(siteId, token));
  useEffect(() => { clearOffer(token); }, [token]);
  return (
    <section className="g-pane app-pane" aria-label={intl.formatMessage(CHAT_NAME)}>
      <PaneHead paneId="chat" side="right" buttonAt="start">
        <ChatHeadActions siteId={siteId} />
      </PaneHead>
      <div className="app-pane__fill">
        <ChatPanel siteId={siteId} context={chatContext} initialMessage={offer.current?.text ?? initialMessage} initialFiles={offer.current?.files} />
      </div>
    </section>
  );
}

function EditorLayout() {
  const intl = useIntl();
  useEntryHeader();
  const ready = useAssistantReady();
  const panes = useMemo<PaneSpec[]>(() => {
    const chat = { ...CHAT, label: intl.formatMessage(CHAT_NAME) };
    // Without a key the assistant can only say how to connect it, so it starts folded to its rail.
    return [{ ...FORM, label: intl.formatMessage(FORM_NAME) }, { ...PREVIEW, label: intl.formatMessage(PREVIEW_NAME) }, ready === false ? { ...chat, collapsed: true } : chat];
  }, [intl, ready]);
  const [params, setParams] = useSearchParams();
  // A request typed on Site home arrives as ?ask=…; hand it to the chat once and drop it from the URL.
  const ask = useRef(params.get("ask") ?? undefined);
  useEffect(() => {
    if (!params.has("ask")) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("ask");
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);

  return (
    <SplitPane id="editor" panes={panes} className="app-editor">
      <FormPane />
      <PreviewPaneShell />
      <ChatPane initialMessage={ask.current} />
    </SplitPane>
  );
}

/** /sites/:siteId/edit?path=… — form · preview · assistant, each resizable and collapsible. */
export function EditorScreen() {
  const { siteId = "" } = useParams();
  return (
    <EditorProvider siteId={siteId}>
      <EditorLayout />
    </EditorProvider>
  );
}
