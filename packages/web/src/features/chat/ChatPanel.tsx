import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { useIntl } from "react-intl";
import type { AgentMode, ChatContext, SendMessageRequest } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { currentIntl, message, type Descriptor } from "@/lib/intl";
import { invalidate, useQuery } from "@/lib/query";
import { useSite } from "@/lib/stores/site";
import { useHostedInstall } from "@/lib/stores/meta";
import { keys } from "@/lib/sync";
import { ConfirmDialog, EmptyState, ErrorState, Icon, IconButton, ProofMark, SegmentedControl, Skeleton, buttonClass } from "@/ui";
import { checkAttachments } from "./attachments";
import { useAssistantReady } from "./ready";
import { useThreads } from "./ChatHeadActions";
import { Composer, type PendingAttachment } from "./Composer";
import { MessageView } from "./MessageView";
import { useChatUi } from "./store";
import { promptHistory, quickReplies } from "./threadState";
import { useThread } from "./useThread";
import { continueLine, lastConversation } from "./resume";
import "./chat.css";
import { SettingsLink } from "@/features/accounts/SettingsLink";
import { useMay, useMayBuild } from "@/lib/may";

export interface ChatPanelProps {
  siteId: string;
  /** What the person is looking at: entry, page, selection. */
  context?: ChatContext;
  /** A request typed elsewhere (Site home), to send or place in the composer on open. */
  initialMessage?: string;
}

const MODES: ReadonlyArray<{ value: AgentMode; label: Descriptor; title: Descriptor }> = [
  {
    value: "content",
    // i18n: Chat mode switch option: the assistant edits content only. Short.
    label: message({ id: "gfdl733r", defaultMessage: "Content" }),
    // i18n: Tooltip of the Content option of the chat mode switch.
    title: message({ id: "luke6kb7", defaultMessage: "Changes pages, posts and images" }),
  },
  {
    value: "build",
    // i18n: Chat mode switch option: the assistant may also change the site's design and code. Short.
    label: message({ id: "ibvkhenj", defaultMessage: "Build" }),
    // i18n: Tooltip of the Build option of the chat mode switch.
    title: message({ id: "s5pq4ihh", defaultMessage: "Can also change the site’s design and code" }),
  },
];
const MODE_LINE: Record<AgentMode, Descriptor> = {
  // i18n: Beside the chat mode switch when Content is chosen.
  content: message({ id: "xwyav5x0", defaultMessage: "Changes pages, posts and images." }),
  // i18n: Beside the chat mode switch when Build is chosen.
  build: message({ id: "owxkhwb1", defaultMessage: "Can also change the site’s design and code, and check the build." }),
};
const STARTERS = [
  // i18n: A suggested request under an empty chat; a click puts it in the text box. Addressed to the assistant.
  message({ id: "s4nfwpke", defaultMessage: "Make this page’s heading shorter" }),
  // i18n: A suggested request under an empty chat; a click puts it in the text box. Addressed to the assistant.
  message({ id: "zy5pjyne", defaultMessage: "Fix any typos on this page" }),
  // i18n: A suggested request under an empty chat; a click puts it in the text box. Addressed to the assistant.
  message({ id: "ixrkmdh9", defaultMessage: "Suggest a clearer introduction" }),
];

let attachmentId = 0;
const readFile = (file: File) =>
  new Promise<PendingAttachment>((resolve, reject) => {
    const reader = new FileReader();
    const name = file.name || /* i18n: The name given to an image attached in chat that has no file name; shows in the list of attached images. */ currentIntl().formatMessage({ id: "prlhmp62", defaultMessage: "image" });
    reader.onload = () => resolve({ id: `a${++attachmentId}`, name, mime: file.type, dataUrl: String(reader.result) });
    reader.onerror = () => reject(reader.error ?? new Error(/* i18n: Why an image attached in chat couldn't be used, after “An image couldn’t be read.” */ currentIntl().formatMessage({ id: "xnf8tna3", defaultMessage: "The file couldn’t be read." })));
    reader.readAsDataURL(file);
  });

function NoKey() {
  const intl = useIntl();
  const hosted = useHostedInstall();
  const { managed, disabled, manageUrl } = useManagedAi();

  if (managed) {
    // Switched off, or on with no assistant key here yet: two different things to tell someone.
    return (
      <div className="chat-nokey">
        <ProofMark kind="reg" className="chat-nokey__mark" />
        <h3 className="chat-nokey__title">
          {disabled
            ? /* i18n: Chat panel heading on a Galley Cloud site whose AI a workspace manager switched off. */ intl.formatMessage({ id: "wf6aueyv", defaultMessage: "AI is switched off for this site." })
            : /* i18n: Chat panel heading on a Galley Cloud site with no assistant connected yet. */ intl.formatMessage({ id: "z8gzjh7d", defaultMessage: "The assistant isn't connected for this site yet." })}
        </h3>
        <p className="chat-nokey__body">
          {disabled
            ? /* i18n: Under “AI is switched off for this site.” Galley Cloud is a product name; a workspace manager is a Cloud role. */ intl.formatMessage({ id: "vs30egtq", defaultMessage: "A workspace manager can turn it on in Galley Cloud." })
            : /* i18n: Under “The assistant isn't connected for this site yet.” Galley Cloud is a product name; a workspace manager is a Cloud role. */ intl.formatMessage({ id: "viqswhnl", defaultMessage: "A workspace manager can connect it in Galley Cloud." })}
        </p>
        {manageUrl ? (
          <a className={buttonClass("secondary", "sm")} href={manageUrl} target="_blank" rel="noopener noreferrer">
            {/* i18n: Button in the chat panel that opens the Galley Cloud dashboard in a new tab. Galley Cloud is a product name. */ intl.formatMessage({ id: "m5igx8gt", defaultMessage: "Open Galley Cloud" })}
          </a>
        ) : null}
      </div>
    );
  }
  return (
    <div className="chat-nokey">
      <ProofMark kind="reg" className="chat-nokey__mark" />
      <h3 className="chat-nokey__title">{/* i18n: Chat panel heading when no AI key is set. */ intl.formatMessage({ id: "knm7c35q", defaultMessage: "Connect the assistant." })}</h3>
      <p className="chat-nokey__body">
        {intl.formatMessage(
          /* i18n: Under “Connect the assistant.” in the chat panel. Settings is App settings. {place} is
             hosted when this editor runs on a server (the key is stored there), other on a person's own computer. */
          {
            id: "p4p6m04z",
            defaultMessage:
              "Paste an API key in Settings. It’s stored {place, select, hosted {on the server, in this editor’s own data} other {on this computer only}}. Until then you can still edit in the form and on the page.",
          },
          { place: hosted ? "hosted" : "other" },
        )}
      </p>
      <SettingsLink
        route="PUT /api/secrets/:name"
        className={buttonClass("secondary", "sm")}
        to="/settings"
        // i18n: In the chat panel, in place of Open settings for someone who may not change the AI key. An owner is a role; this editor is this Galley app.
        fallback={intl.formatMessage({ id: "m12ib3dd", defaultMessage: "An owner of this editor can connect it." })}
      >
        {/* i18n: Button in the chat panel that opens App settings, where the AI key goes. */ intl.formatMessage({ id: "ixe39e3d", defaultMessage: "Open settings" })}
      </SettingsLink>
    </div>
  );
}

/** The assistant: a conversation per request, streamed, with every change left in Proof and one click from undone. */
export function ChatPanel({ siteId, context, initialMessage }: ChatPanelProps) {
  const intl = useIntl();
  const chosen = useChatUi((s) => s.threadBySite[siteId]);
  const setThread = useChatUi((s) => s.setThread);
  const buildConfirmed = useChatUi((s) => Boolean(s.buildConfirmed[siteId]));
  const confirmBuild = useChatUi((s) => s.confirmBuild);
  const draftOffer = useChatUi((s) => (s.draft?.siteId === siteId ? s.draft : null));
  // Build mode is offered only when the site allows it AND the person's role includes it; otherwise there is no toggle and no switch to it at all.
  const mayBuild = useMayBuild();
  const allowBuild = useSite((s) => s.detail?.model.ai.allowBuild ?? false) && mayBuild;
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");
  const threads = useThreads(siteId);
  const settings = useQuery(keys.settings(), () => api("GET /api/settings"));
  const keyReady = useAssistantReady();

  // The first time a site's assistant opens, it continues the most recent conversation.
  useEffect(() => {
    if (chosen === undefined && threads.data) setThread(siteId, threads.data[0]?.id ?? null);
  }, [chosen, threads.data, siteId, setThread]);
  const threadId = chosen ?? null;
  const forget = useCallback(() => setThread(siteId, null), [siteId, setThread]);
  const { thread, status, error, adopt, retry } = useThread(siteId, threadId, forget);

  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [mode, setMode] = useState<AgentMode>("content");
  const [askBuild, setAskBuild] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [dropped, setDropped] = useState<{ page: boolean; selection: string | null }>({ page: false, selection: null });
  const composer = useRef<HTMLTextAreaElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [announce, setAnnounce] = useState("");

  useEffect(() => {
    if (thread) setMode(thread.mode === "build" && allowBuild ? "build" : "content");
  }, [thread?.id]);
  // Build mode turned off for the site, or the role changed while the panel was open: the next request goes in content mode.
  useEffect(() => {
    if (!allowBuild && mode === "build") setMode("content");
  }, [allowBuild, mode]);

  const busy = Boolean(thread?.busy);
  const effective: ChatContext = {
    entryPath: context?.entryPath,
    urlPath: dropped.page ? undefined : context?.urlPath,
    selection: context?.selection && dropped.selection !== context.selection.text ? context.selection : undefined,
  };

  const send = useCallback(
    async (text: string, options: { fresh?: boolean; fromComposer?: boolean } = {}) => {
      const words = text.trim();
      if (!words && attachments.length === 0) return;
      if (keyReady === false) return;
      setSending(true);
      setSendError(null);
      try {
        let id = options.fresh ? null : threadId;
        if (!id) {
          const created = await api("POST /api/sites/:siteId/threads", { params: { siteId }, body: { mode } });
          adopt(created);
          setThread(siteId, created.id);
          invalidate(keys.threads(siteId));
          id = created.id;
        }
        const request: SendMessageRequest = {
          text: words || /* i18n: Sent as the person's own message to the assistant when they attach images without writing anything; it shows in the conversation as theirs. */ intl.formatMessage({ id: "m88n83j1", defaultMessage: "Here are some images." }),
          mode,
          context: effective,
          ...(attachments.length ? { attachments: attachments.map(({ name, mime, dataUrl }) => ({ name, mime, dataUrl })) } : {}),
        };
        await api("POST /api/sites/:siteId/threads/:threadId/messages", { params: { siteId, threadId: id }, body: request });
        stick.current = true;
        if (options.fromComposer) setDraft("");
        setAttachments([]);
        setProblems([]);
      } catch (failure) {
        const shape = errorShape(failure);
        if (shape.code === "unconfigured") void settings.refetch();
        setSendError(shape.message);
        if (!options.fromComposer) setDraft(words);
      } finally {
        setSending(false);
      }
    },
    [attachments, keyReady, threadId, siteId, mode, effective, adopt, setThread, settings, intl],
  );

  // A request typed on Site home: sent once in a fresh conversation (or left in the box until the assistant is connected).
  const initialDone = useRef(false);
  useEffect(() => {
    if (initialDone.current || !initialMessage || keyReady === null) return;
    initialDone.current = true;
    if (keyReady) void send(initialMessage, { fresh: true });
    else setDraft(initialMessage);
  }, [initialMessage, keyReady, send]);

  // "Ask the assistant to change it" from the page.
  useEffect(() => {
    if (!draftOffer) return;
    setDraft(draftOffer.text);
    // A request that needs the site's code switches to build mode — after the usual question, the first time.
    if (draftOffer.mode === "build" && allowBuild) {
      if (buildConfirmed) setMode("build");
      else setAskBuild(true);
    }
    useChatUi.getState().clearDraft();
    requestAnimationFrame(() => {
      const area = composer.current;
      if (!area) return;
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    });
  }, [draftOffer]);

  // Follow the reply as it streams, unless the person scrolled up to read.
  useLayoutEffect(() => {
    if (stick.current && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [thread?.messages]);
  const lastMessage = thread?.messages[thread.messages.length - 1];
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) {
      setAnnounce(
        lastMessage?.error
          ? /* i18n: Read out by screen readers when the assistant stops with an error. */ intl.formatMessage({ id: "o031q4cd", defaultMessage: "The assistant stopped." })
          : /* i18n: Read out by screen readers when the assistant finishes its reply. */ intl.formatMessage({ id: "f9bv58ny", defaultMessage: "The assistant replied." }),
      );
    }
    wasBusy.current = busy;
  }, [busy, lastMessage?.error]);

  const addFiles = async (files: File[]) => {
    const { accepted, problems: refused } = checkAttachments(files, attachments.length);
    setProblems(refused);
    try {
      const read = await Promise.all(accepted.map(readFile));
      setAttachments((current) => [...current, ...read]);
    } catch (failure) {
      setProblems((current) => [...current, /* i18n: Under the chat's text box when an attached image can't be read. {reason} is why, a sentence of its own. */ intl.formatMessage({ id: "t6i5n0c6", defaultMessage: "An image couldn’t be read. {reason}" }, { reason: errorShape(failure).message })]);
    }
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDropping(false);
    void addFiles([...event.dataTransfer.files]);
  };

  const options = quickReplies(thread);
  const stop = () => void (threadId ? api("POST /api/sites/:siteId/threads/:threadId/cancel", { params: { siteId, threadId } }).catch(() => undefined) : undefined);

  let content;
  if (keyReady === false && !thread) content = <NoKey />;
  else if (threadId && status === "loading" && !thread) {
    content = (
      <div className="g-chat" aria-busy="true">
        <Skeleton width="70%" height={40} />
        <Skeleton lines={3} />
      </div>
    );
  } else if (status === "error" && !thread) content = <ErrorState compact title={/* i18n: Error in the chat panel when a conversation can't be loaded. */ intl.formatMessage({ id: "ep8cimq4", defaultMessage: "Couldn’t open this chat" })} error={error} onRetry={() => void retry()} />;
  else if (!thread || thread.messages.length === 0) {
    const earlier = lastConversation(threads.data, threadId);
    const line = earlier ? continueLine(earlier) : null;
    content = (
      <EmptyState
        compact
        mark="caret"
        // i18n: Heading of an empty chat.
        title={intl.formatMessage({ id: "mf9j5w6m", defaultMessage: "Ask for a change." })}
        // i18n: Under “Ask for a change.” in an empty chat. Proof is the screen of changes waiting to be published.
        body={intl.formatMessage({ id: "z8mdh9x7", defaultMessage: "Say it in plain words. The assistant reads the page, makes the change, and leaves it in Proof for you to check." })}
      >
        {earlier && line ? (
          <button type="button" className="chat-continue" onClick={() => setThread(siteId, earlier.id)}>
            <span className="chat-continue__label">{line.label}</span>
            <span className="chat-continue__detail">{line.detail}</span>
          </button>
        ) : null}
        {keyReady ? (
          <div className="g-quick-replies chat-starters">
            {STARTERS.map((descriptor) => {
              const starter = intl.formatMessage(descriptor);
              return (
                <button key={starter} type="button" className="g-chip" onClick={() => setDraft(starter)}>
                  {starter}
                </button>
              );
            })}
          </div>
        ) : null}
      </EmptyState>
    );
  } else {
    content = (
      <div className="g-chat" role="log" aria-label={/* i18n: Screen reader name of the list of chat messages. */ intl.formatMessage({ id: "c4l8fywk", defaultMessage: "Conversation" })} aria-busy={busy}>
        {keyReady === false ? <NoKey /> : null}
        {thread.messages.map((message) => (
          <MessageView key={message.id} siteId={siteId} threadId={thread.id} message={message} options={message === lastMessage ? options : []} onReply={(text) => void send(text)} disabled={busy || sending} />
        ))}
      </div>
    );
  }

  const chips = (
    <>
      {effective.urlPath ? (
        <span className="chat-chip" title={/* i18n: Tooltip of the chip above the chat's text box naming the page on screen. */ intl.formatMessage({ id: "dulrulk6", defaultMessage: "The assistant will be told which page you’re looking at" })}>
          <ProofMark kind="reg" />
          <span className="chat-chip__text">
            {/* i18n: Chip above the chat's text box. {path} is the address of the page on screen, such as /about. Short. */ intl.formatMessage({ id: "b1yta4x7", defaultMessage: "Looking at {path}" }, { path: effective.urlPath })}
          </span>
          <IconButton
            icon="close"
            // i18n: Screen reader name of the × on the “Looking at …” chip above the chat's text box.
            label={intl.formatMessage({ id: "m9ka2cdm", defaultMessage: "Don’t mention this page" })}
            size="sm"
            tooltip={false}
            onClick={() => setDropped((current) => ({ ...current, page: true }))}
          />
        </span>
      ) : null}
      {effective.selection ? (
        <span className="chat-chip" title={/* i18n: Tooltip of the chip above the chat's text box quoting the text selected on the page. */ intl.formatMessage({ id: "gf6wstur", defaultMessage: "The text you picked on the page" })}>
          <Icon name="quote" />
          <span className="chat-chip__text">“{effective.selection.text}”</span>
          <IconButton
            icon="close"
            // i18n: Screen reader name of the × on the chip quoting the selected text, above the chat's text box.
            label={intl.formatMessage({ id: "h02eqf2i", defaultMessage: "Don’t mention the selected text" })}
            size="sm"
            tooltip={false}
            onClick={() => setDropped((current) => ({ ...current, selection: effective.selection?.text ?? null }))}
          />
        </span>
      ) : null}
    </>
  );

  return (
    <div
      className={dropping ? "chat chat--dropping" : "chat"}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDropping(false);
      }}
      onDrop={onDrop}
    >
      <div
        ref={body}
        className="g-pane__body chat-body"
        onScroll={(event) => {
          const element = event.currentTarget;
          stick.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        }}
      >
        {content}
      </div>
      <p className="g-sr" role="status" aria-live="polite">
        {announce}
      </p>
      {keyReady === false ? null : (
        <div className="g-pane__foot chat-foot">
          {allowBuild ? (
            <div className="chat-mode">
              <SegmentedControl
                // i18n: Screen reader name of the chat's Content / Build switch.
                label={intl.formatMessage({ id: "cbhqzz5b", defaultMessage: "What the assistant may change" })}
                options={MODES.map(({ value, label, title }) => ({ value, label: intl.formatMessage(label), title: intl.formatMessage(title) }))}
                value={mode}
                onChange={(next) => {
                  if (next === "build" && !buildConfirmed) setAskBuild(true);
                  else setMode(next);
                }}
              />
              <span className="chat-mode__line">{intl.formatMessage(MODE_LINE[mode])}</span>
            </div>
          ) : null}
          {sendError ? (
            <p className="g-error-text chat-send-error" role="alert">
              <ProofMark kind="bang" />
              <span>{sendError}</span>
            </p>
          ) : null}
          {problems.map((problem) => (
            <p key={problem} className="g-error-text" role="alert">
              <ProofMark kind="bang" />
              <span>{problem}</span>
            </p>
          ))}
          <Composer
            textareaRef={composer}
            value={draft}
            onChange={setDraft}
            onSend={() => void send(draft, { fromComposer: true })}
            onStop={stop}
            busy={busy}
            disabled={sending}
            placeholder={
              busy
                ? /* i18n: Placeholder of the chat's text box while the assistant works. */ intl.formatMessage({ id: "zgnyvku8", defaultMessage: "Working… you can type the next request" })
                : /* i18n: Placeholder of the chat's text box. */ intl.formatMessage({ id: "f89ar1ns", defaultMessage: "Ask for a change…" })
            }
            history={promptHistory(thread)}
            attachments={attachments}
            onAttach={(files) => void addFiles(files)}
            onRemoveAttachment={(id) => setAttachments((current) => current.filter((file) => file.id !== id))}
            top={effective.urlPath || effective.selection ? chips : undefined}
          />
        </div>
      )}
      <ConfirmDialog
        open={askBuild}
        onClose={() => setAskBuild(false)}
        tone="primary"
        // i18n: Title of the dialog shown the first time someone switches chat to Build mode.
        title={intl.formatMessage({ id: "ffnlhnnn", defaultMessage: "Let the assistant change the site’s code?" })}
        body={intl.formatMessage(
          /* i18n: Body of the dialog shown the first time someone switches chat to Build mode. Proof is the
             screen of changes waiting to be published. {publisher} is you when the person may publish,
             other when an editor or owner (roles) publishes for them. */
          {
            id: "gx431h5l",
            defaultMessage:
              "In build mode the assistant can also change the site’s design — its layouts, components and styles — and run the site’s build to check its work. Every change still waits in Proof until {publisher, select, you {you publish} other {an editor or owner publishes}}.",
          },
          { publisher: mayPublish ? "you" : "other" },
        )}
        // i18n: Confirm button of the Build mode dialog.
        confirmLabel={intl.formatMessage({ id: "u5x6u2vz", defaultMessage: "Use build mode" })}
        // i18n: Cancel button of the Build mode dialog.
        cancelLabel={intl.formatMessage({ id: "o5urtnrk", defaultMessage: "Keep content mode" })}
        onConfirm={() => {
          confirmBuild(siteId);
          setMode("build");
        }}
      />
    </div>
  );
}
