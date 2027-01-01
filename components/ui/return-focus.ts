'use client';

import { useRef } from 'react';
import { isKeyboardReachable, isShown, KEYBOARD_CONTROL } from '@/components/ui/keyboard-controls';
import { isTextField } from '@/lib/ui/interaction-hold';

/**
 * Focus goes back to the control that opened a layer when the layer closes.
 * Radix returns focus only to its own `DialogTrigger`; most WerkFlow dialogs
 * open from state (a header button, a row menu item, a card, a button in a
 * picker's popup), so without this Escape left focus on the page body and a
 * keyboard user lost their place (rendered audit, every controlled dialog).
 *
 * The opener can be gone, busy or replaced when the layer closes: a menu item
 * or a popup's button unmounts with its menu before the layer opens, a submit
 * is disabled while its request runs (the browser then moves focus to the body
 * without a focusout event, and Radix's trap on to the layer container), and a calendar card renders anew after a move is
 * taken back. So every focusin records its opening chain: the focused control,
 * the controls that opened the containers around it (the button whose
 * `aria-controls` names a dialog, a popover, a menu or an option list, or that
 * labels a menu) and their `data-focus-key`, a stable name a component gives a control it may render
 * anew (a popover on a virtual anchor names its anchor's key in
 * `data-focus-return`). A layer that opens while focus sits on the body takes the last record;
 * on close it focuses the first control of the chain still shown on the page, or
 * the shown control that now carries a remembered key, waiting for a disabled one
 * to be enabled again and for a re-rendered one to appear. A tab or the button of
 * an expanded section names its panel in `aria-controls` too, but opened no layer:
 * the panel stays, so its next control is the way on. A control that CSS
 * hides doesn't count: a list that turned from table to stacked rows meanwhile
 * keeps the table's button in the document.
 *
 * A refresh that failed behind the layer leaves the control shown but inert
 * (`StaleRegion`). Then the retry that makes it usable again takes the focus,
 * and what loads later doesn't pull it on to the control.
 *
 * A dialog can take the place of another one: a form replaces the window that
 * showed while it downloaded. When the focused control went with that window,
 * the form takes over the window's own way back. A press after the window closed
 * ends that: the next dialog opens from somewhere else.
 *
 * What the dialog deleted or moved out of view has no control left. Then the
 * next control on the same page takes the focus, else the one before it. In a
 * popover that closed too, that is the control next to its button or card. Also
 * when the control disappears only with the refresh that follows the close. A
 * field to type in is passed over: focusing it opens a phone's keyboard.
 *
 * A press after the close means the user has moved on, also on an empty spot,
 * which leaves the focus on the body as a removed control does. Nothing takes
 * the focus back after it.
 *
 * The focus moves without scrolling after a press or a turn of the wheel: the
 * page stays where the user scrolled it. After a key it scrolls to its control,
 * because the keyboard's place is where the focus is.
 */

type Origin = { controls: HTMLElement[]; keys: string[] };

const EMPTY_ORIGIN: Origin = { controls: [], keys: [] };

/** A layer's way back: its opening chain, the controls around the chain, nearest first, and the press count when the layer closed. */
type ReturnPath = Origin & { neighbours: HTMLElement[]; pathname: string; pressesAtClose: number | null };

/** What a control opens and what closes again, told by its role: a dialog or popover, a menu, an option list. */
const CLOSING_LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

function originOf(focused: HTMLElement): Origin {
  const controls: HTMLElement[] = [focused];
  const add = (control: HTMLElement | null): void => {
    if (control && !controls.includes(control)) controls.push(control);
  };
  for (let element: HTMLElement | null = focused.parentElement; element; element = element.parentElement) {
    if (element.id && element.matches(CLOSING_LAYER))
      add(document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(element.id)}"]`));
    const labelledBy =
      element.getAttribute('role') === 'menu' ? element.getAttribute('aria-labelledby') : null;
    if (labelledBy) add(document.getElementById(labelledBy));
  }
  const keys = controls.flatMap((control) => {
    const own = control.closest<HTMLElement>('[data-focus-key]')?.dataset.focusKey;
    // A popover anchored to a control without a trigger names that control's key.
    const anchor = control.closest<HTMLElement>('[data-focus-return]')?.dataset.focusReturn;
    return [own, anchor].filter((key): key is string => Boolean(key));
  });
  return { controls, keys };
}

/** A layer's own container: it takes focus when the control inside it lost focus. */
function isLayerContainer(element: Element): boolean {
  return element.matches('[role="dialog"], [role="alertdialog"]');
}

/** The opening chain of the last focused control (never a layer's own container). */
let lastFocusOrigin: Origin = EMPTY_ORIGIN;
/** Counted, not timed: a press in the same millisecond as a return's start still comes after it. */
let presses = 0;
/** The last input was a key, not a press or the wheel. */
let usesKeyboard = true;

if (typeof document !== 'undefined') {
  document.addEventListener(
    'focusin',
    (event) => {
      if (event.target instanceof HTMLElement && !isLayerContainer(event.target))
        lastFocusOrigin = originOf(event.target);
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    () => {
      presses += 1;
      usesKeyboard = false;
    },
    true,
  );
  document.addEventListener('wheel', () => (usesKeyboard = false), { capture: true, passive: true });
  document.addEventListener('keydown', () => (usesKeyboard = true), true);
}

/**
 * The opening chain at the moment a layer opens. Focus on the body or on a
 * layer's container means the control lost focus (Radix's focus trap moves
 * focus to its container when the focused control is disabled), so the last
 * focused control is the opener.
 */
function openingControls(): Origin {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body && !isLayerContainer(active))
    return originOf(active);
  return lastFocusOrigin;
}

/** The way back of each layer that has opened, for the one that takes its place. */
const pathOfLayer = new WeakMap<Element, ReturnPath>();

/** The way back of the layer that left the page together with the focused control. */
function pathOfReplacedLayer({ controls }: Origin): ReturnPath | undefined {
  const layer = controls[0]?.closest('[role="dialog"], [role="alertdialog"]');
  const path = layer && !layer.isConnected ? pathOfLayer.get(layer) : undefined;
  if (!path || (path.pressesAtClose !== null && presses !== path.pressesAtClose)) return undefined;
  return { ...path, pressesAtClose: null };
}

/** The shown controls that carry a remembered focus key now. */
function keyedControls(keys: string[]): HTMLElement[] {
  return keys.flatMap((key) =>
    [...document.querySelectorAll<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)].filter(isShown),
  );
}

/** The controls after the opener on its page or in its dialog, then those before it. */
function neighboursOf(opener: HTMLElement): HTMLElement[] {
  const scope = opener.closest('main, [role="dialog"], [role="alertdialog"]');
  if (!scope) return [];
  const others = [...scope.querySelectorAll<HTMLElement>(KEYBOARD_CONTROL)].filter(
    (control) => control !== opener && !opener.contains(control),
  );
  const follows = (control: HTMLElement): boolean =>
    Boolean(opener.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING);
  return [...others.filter(follows), ...others.filter((control) => !follows(control)).reverse()];
}

/**
 * The neighbours of the whole opening chain, those of the focused control first:
 * a popover closes with its own controls, and the page around its button or
 * around the card it is anchored to stays.
 */
function neighboursOfChain({ controls, keys }: Origin): HTMLElement[] {
  return [...new Set([...controls, ...keyedControls(keys)])].flatMap(neighboursOf);
}

/** The first remembered control shown on the page, or the shown control that now carries a remembered focus key. */
function returnTarget({ controls, keys }: Origin): HTMLElement | null {
  return controls.find(isShown) ?? keyedControls(keys)[0] ?? null;
}

/** The nearest control that can take the focus; none once the page changed, whose shell is no neighbour. */
function neighbourTarget({ neighbours, pathname }: ReturnPath): HTMLElement | null {
  if (window.location.pathname !== pathname) return null;
  return neighbours.find((control) => isKeyboardReachable(control) && !isTextField(control)) ?? null;
}

/**
 * For a control in a stale region, the retry of that region. A region without one leaves it to the region
 * before it, a record's header to the one below.
 */
function retryFor(control: HTMLElement): HTMLElement | null {
  if (!control.closest('[data-stale] [inert]')) return null;
  const retries = [...document.querySelectorAll<HTMLElement>('[data-stale] > [role="status"] button')].filter(
    (retry) => isShown(retry) && !retry.closest('[inert]'),
  );
  const before = retries.filter(
    (retry) => control.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_PRECEDING,
  );
  return before.at(-1) ?? retries[0] ?? null;
}

const RESTORE_DEADLINE_MS = 10_000;
const STABLE_FRAMES = 3;
/** A card that renders anew after a move is taken back appears well within this time. */
const MISSING_BEFORE_NEIGHBOUR_MS = 1_000;

/** When a return started, and how many presses there had been. */
type ReturnStart = { at: number; pressesBefore: number };

function startReturn(): ReturnStart {
  return { at: performance.now(), pressesBefore: presses };
}

/** The return started too long ago, or the user has pressed somewhere since. */
function movedOnSince({ at, pressesBefore }: ReturnStart): boolean {
  return presses !== pressesBefore || performance.now() - at > RESTORE_DEADLINE_MS;
}

/**
 * The refresh after a deletion or a move takes the focused control away only
 * after the layer closed; the browser then drops the focus without an event.
 * Watching ends when the user moves on, or after ten seconds.
 */
function returnAgainWhenRemoved(path: ReturnPath, focused: HTMLElement): void {
  const start = startReturn();
  const observer = new MutationObserver(() => {
    const active = document.activeElement;
    const waiting = !movedOnSince(start);
    if (active === focused && waiting) return;
    observer.disconnect();
    // In an open dialog, its focus trap has moved the lost focus on to the dialog itself.
    if (waiting && !focused.isConnected && active && (active === document.body || isLayerContainer(active)))
      restoreFocus(path, { closing: null, start: startReturn() });
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * Focuses the return target frame by frame until it holds focus for a few
 * frames: it waits while the target is missing (a card renders anew) or
 * disabled (its request still ends), finds the replacement by key when the
 * focused target is removed, takes a neighbour when the target stays
 * missing, and the retry while the target's data is stale. It stops when the
 * user moved focus to another control outside the closing layer or pressed
 * anywhere, or after ten seconds.
 */
function restoreFocus(
  path: ReturnPath,
  wait: { closing: Element | null; start: ReturnStart; stableFrames?: number; missingSince?: number | null },
): void {
  const { closing, start, stableFrames = 0 } = wait;
  if (movedOnSince(start)) return;
  const now = performance.now();
  const opener = returnTarget(path);
  const missingSince = opener ? null : (wait.missingSince ?? now);
  const stayedMissing = missingSince !== null && now - missingSince >= MISSING_BEFORE_NEIGHBOUR_MS;
  const retry = opener && retryFor(opener);
  const target = retry ?? opener ?? (stayedMissing ? neighbourTarget(path) : null);
  const active = document.activeElement;
  const next = (frames: number): void => {
    requestAnimationFrame(() => restoreFocus(path, { closing, start, stableFrames: frames, missingSince }));
  };
  if (target && active === target) {
    if (stableFrames < STABLE_FRAMES) next(stableFrames + 1);
    else if (!retry) returnAgainWhenRemoved(path, target);
    return;
  }
  if (active instanceof HTMLElement && active !== document.body) {
    // Focus on a control outside the closing layer is the user's move, also in
    // the dialog that holds the target: taking it back would close a picker
    // opened there right after a quick-create. Only the closing layer, or the
    // container of a layer that holds the target, where Radix's trap parks
    // focus that lost its control, still waits for the target. A layer that
    // does not hold the target opened since (its own trap wins).
    const activeLayer = active.closest('[role="dialog"], [role="alertdialog"]');
    const inClosingLayer = activeLayer !== null && activeLayer === closing;
    const parkedInHolder = active === activeLayer && (target === null || activeLayer.contains(target));
    if (!inClosingLayer && !parkedInHolder) return;
  }
  if (target && !target.matches(':disabled')) target.focus({ preventScroll: !usesKeyboard });
  next(0);
}

type AutoFocusHandler = (event: Event) => void;

/** Wraps a layer's auto-focus handlers so that closing it focuses the control that opened it. */
export function useReturnFocus(handlers: {
  onOpenAutoFocus: AutoFocusHandler | undefined;
  onCloseAutoFocus: AutoFocusHandler | undefined;
}): { onOpenAutoFocus: AutoFocusHandler; onCloseAutoFocus: AutoFocusHandler } {
  const { onOpenAutoFocus, onCloseAutoFocus } = handlers;
  const path = useRef<ReturnPath | null>(null);
  return {
    onOpenAutoFocus: (event) => {
      const origin = openingControls();
      path.current = pathOfReplacedLayer(origin) ?? {
        ...origin,
        neighbours: neighboursOfChain(origin),
        pathname: window.location.pathname,
        pressesAtClose: null,
      };
      if (event.currentTarget instanceof Element) pathOfLayer.set(event.currentTarget, path.current);
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus: (event) => {
      if (path.current) path.current.pressesAtClose = presses;
      onCloseAutoFocus?.(event);
      if (event.defaultPrevented) return;
      const remembered = path.current;
      path.current = null;
      if (!remembered || (remembered.controls.length === 0 && remembered.keys.length === 0)) return;
      event.preventDefault();
      const closing = event.currentTarget instanceof Element ? event.currentTarget : null;
      restoreFocus(remembered, { closing, start: startReturn() });
    },
  };
}
