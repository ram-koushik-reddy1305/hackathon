"use client";

import type { UIMessage } from "ai";

/**
 * Genie's conversation, saved in this browser so it survives a reload.
 * Kept free of AI SDK code so the header (on every page) can clear it on logout.
 */
const PREFIX = "twiggy:genie:";

export function readSavedConversation(userId: string): UIMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + userId) ?? "null");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function saveConversation(userId: string, messages: UIMessage[]): void {
  if (messages.length === 0) return;
  try {
    localStorage.setItem(PREFIX + userId, JSON.stringify(messages.slice(-80)));
  } catch {
    // Storage full or blocked: the conversation still lives in memory for this tab.
  }
}

export function forgetConversation(userId: string): void {
  try {
    localStorage.removeItem(PREFIX + userId);
  } catch {}
}

/** On logout, so the next person on this browser doesn't find the last one's chat. */
export function forgetAllConversations(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch {}
}
