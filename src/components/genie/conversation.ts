"use client";

import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses, type UIMessage } from "ai";
import { readSavedConversation, saveConversation } from "@/lib/genie-storage";

const transport = new DefaultChatTransport({ api: "/api/chat" });
const conversations = new Map<string, Chat<UIMessage>>();
const restored = new WeakSet<Chat<UIMessage>>();

/**
 * Genie's conversation for this user, shared by every visit to /genie in this tab.
 *
 * It lives here, outside the page, on purpose. Next.js hides a page you leave
 * instead of destroying it, and re-runs its effects when you come back. A chat
 * owned by the page was stopped mid-reply when you left (useChat stops chats it
 * owns on cleanup) and re-initialised on the way back. Owned here, it keeps
 * streaming while you look at your orders and is exactly as you left it.
 */
export function conversationFor(userId: string): Chat<UIMessage> {
  const create = () =>
    new Chat<UIMessage>({
      id: `genie-${userId}`,
      transport,
      sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
      // Runs even when the reply finishes while you're on another page.
      onFinish: ({ messages }) => saveConversation(userId, messages),
    });
  if (typeof window === "undefined") return create(); // server render: never shared between users
  let chat = conversations.get(userId);
  if (!chat) {
    chat = create();
    conversations.set(userId, chat);
  }
  return chat;
}

/** After a full page load, put back the conversation saved in this browser: once, and never over a live one. */
export function restoreOnce(userId: string, chat: Chat<UIMessage>): void {
  if (restored.has(chat)) return;
  restored.add(chat);
  if (chat.messages.length > 0) return;
  const saved = readSavedConversation(userId);
  if (saved.length) chat.messages = saved;
}

export function isRestored(chat: Chat<UIMessage>): boolean {
  return restored.has(chat);
}

/** What's safe to save mid-reply: everything up to and including the user's latest message. */
export function settledMessages(messages: UIMessage[], replying: boolean): UIMessage[] {
  if (!replying) return messages;
  const lastUser = messages.findLastIndex((m) => m.role === "user");
  return messages.slice(0, lastUser + 1);
}
