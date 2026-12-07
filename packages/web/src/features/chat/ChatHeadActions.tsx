import { useEffect, useRef, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import type { ChatThreadSummary } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { getQueryState, invalidate, setQueryData, useQuery } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { ConfirmDialog, Icon, IconButton, Menu, type MenuItem } from "@/ui";
import { useAssistantReady } from "./ready";
import { useChatUi } from "./store";

/** The conversations of a site, most recent first. */
export function useThreads(siteId: string) {
  return useQuery(keys.threads(siteId), async () => {
    const { threads } = await api("GET /api/sites/:siteId/threads", { params: { siteId } });
    return [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
  });
}

const RECENT = 8;

/** The chat's name, retyped in place. Enter or leaving the field saves; Escape keeps the old name. */
function RenameField({ siteId, thread, onDone }: { siteId: string; thread: ChatThreadSummary; onDone: () => void }) {
  const intl = useIntl();
  const [value, setValue] = useState(thread.title);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    if (settled.current) return;
    const title = value.trim().replace(/\s+/g, " ");
    if (!title || title === thread.title) {
      settled.current = true;
      onDone();
      return;
    }
    settled.current = true;
    setBusy(true);
    try {
      const updated = await api("PATCH /api/sites/:siteId/threads/:threadId", { params: { siteId, threadId: thread.id }, body: { title } });
      const list = getQueryState<ChatThreadSummary[]>(keys.threads(siteId)).data;
      if (list) setQueryData(keys.threads(siteId), list.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
      invalidate(keys.threads(siteId));
    } catch (error) {
      notify({ tone: "danger", title: /* i18n: Toast title when renaming a chat conversation fails. */ intl.formatMessage({ id: "pfy6biko", defaultMessage: "Couldn’t rename the chat" }), body: errorShape(error).message });
    } finally {
      setBusy(false);
      onDone();
    }
  };

  return (
    <form className="chat-head__rename" onSubmit={(event) => void save(event)}>
      <input
        ref={input}
        className="g-input g-input--sm chat-head__rename-input"
        aria-label={/* i18n: Screen reader name of the field where a chat conversation is renamed. */ intl.formatMessage({ id: "n702agh2", defaultMessage: "Chat name" })}
        value={value}
        maxLength={120}
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            settled.current = true;
            onDone();
          }
        }}
      />
    </form>
  );
}

/** In the assistant pane's head: which conversation this is, a new one, recent ones, delete. */
export function ChatHeadActions({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const threads = useThreads(siteId);
  const current = useChatUi((s) => s.threadBySite[siteId] ?? null);
  const setThread = useChatUi((s) => s.setThread);
  const [deleting, setDeleting] = useState<ChatThreadSummary | null>(null);
  const [renaming, setRenaming] = useState(false);
  const menuButton = useRef<HTMLButtonElement | null>(null);
  const ready = useAssistantReady();
  const list = threads.data ?? [];
  const open = list.find((thread) => thread.id === current) ?? null;

  const items: MenuItem[] = [
    { id: "new", label: /* i18n: Item in the chat panel's conversations menu that starts a new conversation. */ intl.formatMessage({ id: "nzehygr1", defaultMessage: "New chat" }), icon: "plus", onSelect: () => setThread(siteId, null) },
    ...(list.length > 0 ? [{ kind: "heading" as const, id: "recent", label: /* i18n: Heading in the chat panel's conversations menu, above the latest conversations. */ intl.formatMessage({ id: "nqqr9dz3", defaultMessage: "Recent chats" }) }] : []),
    ...list.slice(0, RECENT).map(
      (thread): MenuItem => ({
        id: thread.id,
        label: thread.title,
        hint: relativeTime(thread.updatedAt),
        current: thread.id === current,
        onSelect: () => setThread(siteId, thread.id),
      }),
    ),
    ...(open
      ? [
          { kind: "separator" as const, id: "sep" },
          { id: "rename", label: /* i18n: Item in the chat panel's conversations menu. */ intl.formatMessage({ id: "embtvsqg", defaultMessage: "Rename this chat…" }), onSelect: () => setRenaming(true) },
          { id: "delete", label: /* i18n: Item in the chat panel's conversations menu; it asks first. */ intl.formatMessage({ id: "k06dodnf", defaultMessage: "Delete this chat…" }), icon: "trash" as const, tone: "danger" as const, onSelect: () => setDeleting(open) },
        ]
      : []),
  ];

  return (
    <>
      {renaming && open ? (
        <RenameField
          siteId={siteId}
          thread={open}
          onDone={() => {
            setRenaming(false);
            requestAnimationFrame(() => menuButton.current?.focus());
          }}
        />
      ) : (
        <span className="chat-head__title" title={open?.title}>
          {open?.title ?? /* i18n: Chat panel heading when no conversation is open: the AI assistant. */ intl.formatMessage({ id: "uj9bdz3i", defaultMessage: "Assistant" })}
        </span>
      )}
      {renaming ? null : <span className="g-toolbar__spacer" />}
      {ready === false ? null : <IconButton icon="plus" label={/* i18n: Tooltip of the + button in the chat panel's head that starts a new conversation. */ intl.formatMessage({ id: "mg5jwan1", defaultMessage: "New chat" })} disabled={current === null} onClick={() => setThread(siteId, null)} tooltipSide="bottom" />}
      {ready === false && list.length === 0 ? null : (
        <Menu
          // i18n: Screen reader name of the chat panel's conversations menu.
          label={intl.formatMessage({ id: "qfb1flhw", defaultMessage: "Chats" })}
          placement="bottom-end"
          items={items}
          trigger={(props) => (
            <button
              type="button"
              className="g-btn g-btn--quiet g-btn--sm g-btn--icon"
              aria-label={/* i18n: Screen reader name of the button that opens the chat panel's conversations menu. */ intl.formatMessage({ id: "weagk48i", defaultMessage: "Chats" })}
              {...props}
              ref={(node) => {
                menuButton.current = node;
                props.ref.current = node;
              }}
            >
              <Icon name="history" />
            </button>
          )}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={
          deleting
            ? /* i18n: Title of the dialog that deletes a chat conversation. {title} is the conversation's title. */ intl.formatMessage({ id: "eitrj3nf", defaultMessage: "Delete “{title}”?" }, { title: deleting.title })
            : /* i18n: Title of the dialog that deletes a chat conversation, while it closes. */ intl.formatMessage({ id: "xoqit3vz", defaultMessage: "Delete “this chat”?" })
        }
        // i18n: Body of the dialog that deletes a chat conversation. Proof is the screen of changes waiting to be published.
        body={intl.formatMessage({ id: "w0t84m95", defaultMessage: "The conversation goes away. Changes it made stay where they are — in Proof, or published." })}
        // i18n: Confirm button of the dialog that deletes a chat conversation.
        confirmLabel={intl.formatMessage({ id: "fcq0jhn6", defaultMessage: "Delete chat" })}
        // i18n: The confirm button of the delete-chat dialog while it works.
        busyLabel={intl.formatMessage({ id: "kpe9dm3n", defaultMessage: "Deleting…" })}
        // i18n: Error title in the delete-chat dialog when deleting fails.
        errorTitle={intl.formatMessage({ id: "y0ujbzro", defaultMessage: "Couldn’t delete the chat" })}
        onConfirm={async () => {
          if (!deleting) return;
          await api("DELETE /api/sites/:siteId/threads/:threadId", { params: { siteId, threadId: deleting.id } });
          if (current === deleting.id) setThread(siteId, null);
          invalidate(keys.threads(siteId));
        }}
      />
    </>
  );
}
