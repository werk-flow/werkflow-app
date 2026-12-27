import { useEffect, useRef } from 'react';

/**
 * Another person's realtime change never moves what the user drags or types
 * (realtime-and-caching.md, "Feedback and stability"). While the user drags,
 * or types in a text field that keeps the focus, the live views queue their
 * event reads as they do behind an open dialog, and read once when the hold
 * ends. A held read still shows on `<html data-live-read-held>`.
 *
 * A drag is a captured pointer: every drag that captures one holds by itself,
 * until the browser reports the capture lost. A drag that follows the pointer
 * on `window` without capturing it calls `holdLiveUpdates`
 * (lib/conventions/live-update-holds.test.ts).
 *
 * Typing starts with the first input in a text field and ends when the field
 * loses the focus or leaves the page. A focused field nobody typed in holds
 * nothing. A search field (components/ui/search-input.tsx) holds nothing even
 * while typed in: it filters the live list and keeps the focus while the user
 * watches the result, so a hold would freeze that list until they click away.
 */
const holders = new Set<symbol>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** Starts or ends one hold; the live views stay held while any hold stands. */
export function holdLiveUpdates(holder: symbol, held: boolean): void {
  if (held === holders.has(holder)) return;
  if (held) holders.add(holder);
  else holders.delete(holder);
  notify();
}

const TYPING = Symbol('typing');
const POINTER_CAPTURE = Symbol('pointer capture');
/** Spread on a text field whose typing holds no live updates: the search field. */
export const HOLDS_NO_LIVE_UPDATES = { 'data-holds-no-live-updates': '' } as const;
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'tel', 'url', 'number', 'password']);

/** A field that takes typed text: focusing it opens a phone's keyboard. */
export function isTextField(target: EventTarget | null): target is HTMLElement {
  if (target instanceof HTMLTextAreaElement) return !target.readOnly;
  if (target instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(target.type) && !target.readOnly;
  return target instanceof HTMLElement && target.isContentEditable;
}

let typingIn: HTMLElement | null = null;
// A field that leaves the page while focused may fire no focusout; any DOM change re-checks it.
let removalWatch: MutationObserver | null = null;

function endTyping(): void {
  typingIn = null;
  removalWatch?.disconnect();
  removalWatch = null;
  holdLiveUpdates(TYPING, false);
}

function recheckTyping(): void {
  if (typingIn && (!typingIn.isConnected || document.activeElement !== typingIn)) endTyping();
}

function onInput(event: Event): void {
  if (!isTextField(event.target) || typingIn === event.target) return;
  if ('holdsNoLiveUpdates' in event.target.dataset) return;
  typingIn = event.target;
  removalWatch ??= new MutationObserver(recheckTyping);
  removalWatch.observe(document.body, { childList: true, subtree: true });
  holdLiveUpdates(TYPING, true);
}

function onFocusOut(event: FocusEvent): void {
  if (event.target === typingIn) endTyping();
}

const capturedPointers = new Set<number>();

function onPointerCapture(event: PointerEvent): void {
  if (event.type === 'gotpointercapture') capturedPointers.add(event.pointerId);
  else capturedPointers.delete(event.pointerId);
  holdLiveUpdates(POINTER_CAPTURE, capturedPointers.size > 0);
}

let installed = false;

function install(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('input', onInput, true);
  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('focusin', recheckTyping, true);
  document.addEventListener('gotpointercapture', onPointerCapture, true);
  document.addEventListener('lostpointercapture', onPointerCapture, true);
}

/** True while the user drags or types: the live primitives hold their event reads meanwhile. */
export function liveUpdatesHeld(): boolean {
  return holders.size > 0;
}

/**
 * Calls `onChange` when the hold starts or ends, outside React: a hold renders
 * nothing, so a keystroke or a press costs the live views no render.
 */
export function useLiveUpdateHoldChanges(onChange: (held: boolean) => void): void {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    install();
    const listener = (): void => latest.current(liveUpdatesHeld());
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}
