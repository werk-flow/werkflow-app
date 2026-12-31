import { expect, type Page } from '@playwright/test';

import { z } from '../zod';
import references from './journey-clicks.json';

/**
 * Click counts of the daily journeys (docs/technical/standards-audit.md, "Task
 * flow"). The lab test that drives a journey (lib/testing/journeys.ts) starts
 * the count on the journey's start screen and finishes it on the usable
 * result. A probe in the page counts what the user does in between:
 *
 * - every primary pointer press: a click, a tap, the start of a drag;
 * - every browser back or forward: a trusted `popstate`, or a full document
 *   reached by history traversal; the app's own back controls are links, so
 *   no press also moves through history;
 * - every text field typed into that neither a press nor the app focused: a
 *   person clicks into it first, while the test only focuses it.
 *
 * Typing itself and keyboard presses count nothing. `journey-clicks.json`
 * holds each journey's reference, which only falls
 * (lib/testing/publication/shrink-only-lists.ts): a count above it fails, and
 * a count below it fails until the reference is lowered with the change. A new
 * journey joins with its first count, but under any name the lowest count of a
 * role's flow never rises (lib/testing/journey-successors.ts).
 *
 * The probe also flags a dead end: a screen whose only way forward is back. It
 * reads the screen each time the user leaves it by a back control or the
 * browser's back, and the usable result: the topmost open dialog, else `main`.
 * A screen without one visible, enabled control that is not a back control
 * fails the journey, unless it still shows a loading skeleton: a back can reach
 * the next page's skeleton before its controls. The start screen is not read:
 * the test may start before it finished loading, and the user leaves it forward.
 *
 * The probe only reads the DOM, keeps its tally in `sessionStorage` (so a full
 * document load keeps it) and wraps `focus` without changing it: it makes no
 * request, renders nothing and mutates no node, so the lab counts stay the same.
 */

/** What the page functions share. Playwright serializes each one, so it reaches nothing outside itself. */
type ProbeInput = {
  /** The `sessionStorage` prefix and the name of the event that asks for a screen read. */
  readonly key: string;
  readonly control: string;
};

const PROBE: ProbeInput = {
  key: 'werkflow.journey-clicks',
  control:
    'a[href], button, input:not([type="hidden"]), textarea, select, [contenteditable="true"], [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"], [role="combobox"], [role="slider"]',
};

const tallySchema = z
  .object({
    presses: z.number().int().nonnegative(),
    fields: z.number().int().nonnegative(),
    backs: z.number().int().nonnegative(),
    /** One `<path> <screen>` per dead end the user stood on. */
    deadEnds: z.array(z.string()),
  })
  .strict();
export type JourneyTally = z.infer<typeof tallySchema>;

const JOURNEY_CLICK_REFERENCES: Readonly<Record<string, number>> = references;

/**
 * Reads the screen when the user leaves it, on a `<key>:leave` event. Its
 * detail is the pressed control, `null` for a same-document back and the end,
 * or for a full document load: `unload` keeps the departing screen's dead end
 * pending, `traversed` records it because the user went back or forward, and
 * `loaded` drops it. A press on a control that does not lead back leaves
 * forward, so it reads nothing.
 */
function installScreenRead({ key, control }: ProbeInput): void {
  const BACK_CONTROL = '[data-slot$="-close"], nav[aria-label="Pfad"] a';
  const BACK_NAME = /^(?:zurück|schließen|abbrechen)(?:\s|$)/i;
  const visible = (element: Element): boolean =>
    !element.closest('[hidden], [inert]') &&
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const shown = (element: Element): boolean => !element.closest('[aria-hidden="true"]') && visible(element);
  const label = (element: Element): string =>
    [element.getAttribute('aria-label'), element.getAttribute('title'), element.textContent]
      .map((text) => (text ?? '').replace(/\s+/g, ' ').trim())
      .find(Boolean) ?? '';
  const leadsBack = (element: Element): boolean =>
    element.matches(BACK_CONTROL) || BACK_NAME.test(label(element));
  /** The screen shown now as `<path> <screen>` when it has loaded and nothing on it leads forward, else null. */
  const deadEnd = (): string | null => {
    const dialog = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'))
      .filter((candidate) => candidate.getAttribute('data-state') !== 'closed' && shown(candidate))
      .at(-1);
    const scope = dialog ?? Array.from(document.querySelectorAll('main')).find(shown);
    const forward = Array.from(scope?.querySelectorAll(control) ?? []).some(
      (candidate) =>
        !candidate.matches(':disabled, [aria-disabled="true"]') && shown(candidate) && !leadsBack(candidate),
    );
    // `Skeleton` is always `aria-hidden`, so `shown` would miss it.
    const loading = Array.from(scope?.querySelectorAll('[data-slot="skeleton"]') ?? []).some(visible);
    if (forward || loading) return null;
    const titleId = dialog?.getAttribute('aria-labelledby');
    const title = titleId ? document.getElementById(titleId) : null;
    return `${location.pathname} ${dialog ? `dialog „${title ? label(title) : label(dialog).slice(0, 40)}“` : 'main'}`;
  };
  const record = (entry: string): void => {
    const stored: unknown = JSON.parse(sessionStorage.getItem(`${key}:deadEnds`) ?? '[]');
    const deadEnds = Array.isArray(stored) ? stored.map(String) : [];
    if (!deadEnds.includes(entry))
      sessionStorage.setItem(`${key}:deadEnds`, JSON.stringify([...deadEnds, entry]));
  };

  window.addEventListener(`${key}:leave`, (event) => {
    const detail: unknown = event instanceof CustomEvent ? event.detail : null;
    if (sessionStorage.getItem(`${key}:started`) === null) return;
    if (detail === 'traversed' || detail === 'loaded') {
      const pending = sessionStorage.getItem(`${key}:pending`);
      sessionStorage.removeItem(`${key}:pending`);
      if (detail === 'traversed' && pending) record(pending);
      return;
    }
    if (detail instanceof Element && !leadsBack(detail)) return;
    const entry = deadEnd();
    if (detail !== 'unload') {
      if (entry) record(entry);
    } else if (entry) sessionStorage.setItem(`${key}:pending`, entry);
    else sessionStorage.removeItem(`${key}:pending`);
  });
}

/**
 * Counts a back or forward across a full document load, which fires no
 * `popstate`: a document reached by history traversal, or one the browser
 * restored from its back-forward cache.
 */
function installTraversal({ key }: ProbeInput): void {
  const leave = (detail: 'unload' | 'traversed' | 'loaded'): void => {
    window.dispatchEvent(new CustomEvent(`${key}:leave`, { detail }));
  };
  const traversed = (): void => {
    if (sessionStorage.getItem(`${key}:started`) === null) return;
    sessionStorage.setItem(`${key}:backs`, String(Number(sessionStorage.getItem(`${key}:backs`) ?? 0) + 1));
    leave('traversed');
  };
  const [navigation] = performance.getEntriesByType('navigation');
  if (navigation instanceof PerformanceNavigationTiming && navigation.type === 'back_forward') traversed();
  else leave('loaded');
  window.addEventListener('pagehide', () => leave('unload'));
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) traversed();
  });
}

/** Counts presses and browser backs, and asks for a screen read on leaving. */
function installCounting({ key, control }: ProbeInput): void {
  const add = (name: 'presses' | 'backs'): void => {
    if (sessionStorage.getItem(`${key}:started`) === null) return;
    sessionStorage.setItem(
      `${key}:${name}`,
      String(Number(sessionStorage.getItem(`${key}:${name}`) ?? 0) + 1),
    );
  };
  const leave = (pressed: Element | null): void => {
    window.dispatchEvent(new CustomEvent(`${key}:leave`, { detail: pressed }));
  };
  const capture = { capture: true };
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isTrusted || !event.isPrimary || event.button !== 0) return;
      add('presses');
      const pressed = event.target instanceof Element ? event.target.closest(control) : null;
      if (pressed) leave(pressed);
    },
    capture,
  );
  window.addEventListener(
    'popstate',
    (event) => {
      if (!event.isTrusted) return;
      leave(null);
      add('backs');
    },
    capture,
  );
}

/** Counts the text fields typed into that neither a press, a key, a label, the app nor `autofocus` focused. */
function installFieldCounting({ key }: ProbeInput): void {
  /** Whether a field's last focus came from a person or the app; false when the test alone moved it. */
  const userFocused = new WeakMap<EventTarget, boolean>();
  let appFocusDepth = 0;
  /**
   * Open from a press or a key until its own events end: a mouse press and a key move focus as
   * their default action, a tap at its compatibility mousedown, which a cancelled touch never
   * sends. A timer would close it out of order: a loaded renderer runs timer tasks after the
   * next protocol command, such as the test's focus.
   */
  let inputWindow = false;
  /**
   * A pressed label's click and its control, which the label focuses after the click's dispatch,
   * when the window has closed, unless the page cancelled the click. Seen in capture, as a
   * handler that stops the click still lets the label act.
   */
  let labelled: { click: Event; control: Element } | null = null;
  const openInputWindow = (event: Event): void => {
    if (!event.isTrusted || (event instanceof MouseEvent && event.button !== 0)) return;
    if (event instanceof PointerEvent && (!event.isPrimary || event.pointerType === 'touch')) return;
    inputWindow = true;
    labelled = null;
  };
  const closeInputWindow = (event: Event): void => {
    if (!event.isTrusted) return;
    inputWindow = false;
    const control =
      event.type === 'click' && event.target instanceof Element
        ? event.target.closest('label')?.control
        : null;
    labelled = control ? { click: event, control } : null;
  };
  // The app focuses through these prototypes; Playwright's own focus runs in its isolated world.
  for (const prototype of [HTMLElement.prototype, SVGElement.prototype]) {
    const focus = prototype.focus;
    Reflect.set(prototype, 'focus', function focusFromApp(this: unknown, options?: FocusOptions) {
      appFocusDepth += 1;
      try {
        Reflect.apply(focus, this, [options]);
      } finally {
        appFocusDepth -= 1;
      }
    });
  }

  const capture = { capture: true };
  for (const type of ['pointerdown', 'mousedown', 'keydown'])
    window.addEventListener(type, openInputWindow, capture);
  for (const type of ['pointerup', 'pointercancel', 'mouseup', 'click', 'dragstart', 'keyup'])
    window.addEventListener(type, closeInputWindow, capture);
  window.addEventListener(
    'focusin',
    (event) => {
      // The browser focuses an `autofocus` field itself, past the wrapped `focus`.
      const autofocus = event.target instanceof Element && event.target.hasAttribute('autofocus');
      const viaLabel = event.target === labelled?.control && !labelled.click.defaultPrevented;
      labelled = null;
      if (event.target)
        userFocused.set(event.target, appFocusDepth > 0 || inputWindow || autofocus || viaLabel);
    },
    capture,
  );
  window.addEventListener(
    'beforeinput',
    (event) => {
      const field = event.target;
      if (!event.isTrusted || !(field instanceof Element) || userFocused.get(field) !== false) return;
      if (!field.matches('input, textarea, [contenteditable="true"]')) return;
      userFocused.set(field, true);
      if (sessionStorage.getItem(`${key}:started`) === null) return;
      sessionStorage.setItem(
        `${key}:fields`,
        String(Number(sessionStorage.getItem(`${key}:fields`) ?? 0) + 1),
      );
    },
    capture,
  );
}

/** Installs the probe in a document once. */
function installProbe(input: ProbeInput): void {
  if (Reflect.get(window, input.key)) return;
  Reflect.set(window, input.key, true);
  installScreenRead(input);
  installCounting(input);
  installFieldCounting(input);
  installTraversal(input);
}

function startTally({ key }: ProbeInput): void {
  for (const name of ['presses', 'fields', 'backs', 'deadEnds', 'pending'])
    sessionStorage.removeItem(`${key}:${name}`);
  sessionStorage.setItem(`${key}:started`, 'true');
}

/** Reads the screen shown now, ends the count and returns the tally as JSON. */
function finishTally({ key }: ProbeInput): string {
  window.dispatchEvent(new CustomEvent(`${key}:leave`, { detail: null }));
  const count = (name: string): number => Number(sessionStorage.getItem(`${key}:${name}`) ?? 0);
  const deadEnds: unknown = JSON.parse(sessionStorage.getItem(`${key}:deadEnds`) ?? '[]');
  const tally = {
    presses: count('presses'),
    fields: count('fields'),
    backs: count('backs'),
    deadEnds,
  };
  for (const name of ['started', 'presses', 'fields', 'backs', 'deadEnds', 'pending'])
    sessionStorage.removeItem(`${key}:${name}`);
  return JSON.stringify(tally);
}

/**
 * Starts counting on the screen the page shows now. `read` ends the count,
 * reads the screen shown then, and returns the tally.
 */
export async function startJourneyTally(page: Page): Promise<{ read: () => Promise<JourneyTally> }> {
  // installProbe calls the other page functions, so each document receives them all.
  const script = `(() => {\n${installScreenRead}\n${installCounting}\n${installFieldCounting}\n${installTraversal}\n(${installProbe})(${JSON.stringify(PROBE)});\n})()`;
  await page.addInitScript(script);
  await page.evaluate(script);
  await page.evaluate(startTally, PROBE);
  return {
    read: async () => tallySchema.parse(JSON.parse(await page.evaluate(finishTally, PROBE))),
  };
}

/**
 * Counts one daily journey's clicks from the screen the page shows now.
 * `finish`, called on the journey's usable result, holds the count to the
 * journey's reference and fails on a dead end.
 */
export async function countJourneyClicks(
  page: Page,
  journeyId: string,
): Promise<{ finish: () => Promise<void> }> {
  const reference = JOURNEY_CLICK_REFERENCES[journeyId];
  if (reference === undefined)
    throw new Error(`${journeyId} has no click reference in lib/testing/journey-clicks.json.`);
  const tally = await startJourneyTally(page);
  return {
    finish: async () => {
      const { presses, fields, backs, deadEnds } = await tally.read();
      const clicks = presses + fields + backs;
      const counted = `${presses} presses, ${fields} fields clicked into, ${backs} browser backs`;
      expect.soft(deadEnds, `${journeyId}: screens whose only way forward is back (N9)`).toEqual([]);
      expect(
        clicks,
        clicks > reference
          ? `${journeyId} takes ${clicks} clicks (${counted}); its reference is ${reference}. Cut the clicks (N9), never raise the reference.`
          : `${journeyId} takes ${clicks} clicks (${counted}); lower its reference in lib/testing/journey-clicks.json to ${clicks}.`,
      ).toBe(reference);
    },
  };
}
