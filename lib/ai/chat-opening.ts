// A search hit on a chat with WerkFlow KI opens it in place when the chat page is on screen: a link to
// `/ki?chat=<id>` would make the page read everything again before the chat shows, and the mounted page
// keeps the chat it shows (components/ki/use-shown-thread.ts). The page answers this event; anywhere
// else nothing does, and the hit navigates.

const ASK_EVENT = 'werkflow:open-ki-chat';

/** Asks a chat page on screen to open the thread; false when none is, so the caller navigates. */
export function openChatInPlace(threadId: string): boolean {
  return !window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: threadId, cancelable: true }));
}

/** The chat page's side: opens each thread a search asks for. Returns the unsubscribe. */
export function answerChatOpenings(open: (threadId: string) => void): () => void {
  const listener = (event: Event): void => {
    if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return;
    event.preventDefault();
    open(event.detail);
  };
  window.addEventListener(ASK_EVENT, listener);
  return () => window.removeEventListener(ASK_EVENT, listener);
}
