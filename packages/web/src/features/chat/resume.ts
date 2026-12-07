/**
 * Picking up where the person left off. The pane remembers the open
 * conversation per site; once that is none (a new conversation was started
 * and left empty, or the open one was deleted), reopening the editor showed
 * an empty pane while the earlier conversation sat under Chats, as if lost.
 * The empty pane now offers the most recent conversation in one line.
 */
import type { ChatThreadSummary } from "@galley/core/types";
import { relativeTime } from "@/lib/format";
import { currentIntl } from "@/lib/intl";

/** The conversation to offer: the most recently active one with something in it, other than the one open. */
export function lastConversation(threads: readonly ChatThreadSummary[] | undefined, openId: string | null): ChatThreadSummary | null {
  let best: ChatThreadSummary | null = null;
  for (const thread of threads ?? []) {
    if (thread.id === openId || thread.messageCount === 0) continue;
    if (!best || thread.updatedAt > best.updatedAt) best = thread;
  }
  return best;
}

/** "Continue your last conversation: “Shorten the heading” · 5 min ago". */
export function continueLine(thread: ChatThreadSummary, now: number = Date.now()): { label: string; detail: string } {
  const intl = currentIntl();
  const when = relativeTime(thread.updatedAt, now);
  const title = thread.title.trim() || /* i18n: Stands for a chat conversation with no title, in “{title}” below. */ intl.formatMessage({ id: "nh8xnf1o", defaultMessage: "Untitled" });
  return {
    // i18n: Link in an empty chat pane that reopens the most recent conversation; its title and time follow on the next line.
    label: intl.formatMessage({ id: "ezdtxkpg", defaultMessage: "Continue your last conversation" }),
    detail: when
      ? /* i18n: Under “Continue your last conversation”: {title} is the conversation's title, {when} how long ago it was active (“5 min ago”, “yesterday”, or a date). */ intl.formatMessage({ id: "ksd3cwuk", defaultMessage: "“{title}” · {when}" }, { title, when })
      : /* i18n: Under “Continue your last conversation”: {title} is the conversation's title. */ intl.formatMessage({ id: "viryifwp", defaultMessage: "“{title}”" }, { title }),
  };
}
