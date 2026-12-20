import type { MouseEvent } from 'react';

// A search hit on a chat with WerkFlow KI opens it in place when the chat page is on screen: a link to
// `/ki?chat=<id>` would make the page read everything again before the chat shows, and the mounted page
// keeps the chat it shows (components/ki/use-shown-thread.ts). The page answers this event; anywhere
// else nothing does, and the hit navigates. The hit carries its title, since the found chat may lie
// beyond the history the page has read.

const ASK_EVENT = 'werkflow:open-ki-chat';

export type FoundChat = { id: string; title: string };

/** A plain press opens in place; one that asks for a new tab or window keeps the browser's default. */
export function opensInPlace(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Asks a chat page on screen to open the chat; false when none is, so the caller navigates. */
export function openChatInPlace(chat: FoundChat): boolean {
  return !window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: chat, cancelable: true }));
}

/** The chat page's side: opens each chat a search asks for. Returns the unsubscribe. */
export function answerChatOpenings(open: (chat: FoundChat) => void): () => void {
  const listener = (event: Event): void => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (typeof detail !== 'object' || detail === null) return;
    if (!('id' in detail) || typeof detail.id !== 'string') return;
    if (!('title' in detail) || typeof detail.title !== 'string') return;
    event.preventDefault();
    open({ id: detail.id, title: detail.title });
  };
  window.addEventListener(ASK_EVENT, listener);
  return () => window.removeEventListener(ASK_EVENT, listener);
}
