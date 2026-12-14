/**
 * The wait ladder of a running action
 * (docs/technical/realtime-and-caching.md#feedback-and-stability). The
 * pressed and busy state shows at once (`Button pending`, `aria-busy`); the
 * spinner's one-second step is CSS (the spin animation in app/globals.css), so
 * it costs no render; this module owns the five-second step: a line that
 * says what is happening. A failure ends the ladder at once.
 */
const WAIT_LINE_AFTER_MS = 5000;

/** The line when the flow names no better one: still running, nothing lost. */
export const DEFAULT_WAIT_LINE = 'Das dauert gerade länger. WerkFlow arbeitet noch daran …';

/** Runs `callback` after `ms` and returns its cancel. Tests pass a fake clock. */
export type WaitSchedule = (callback: () => void, ms: number) => () => void;

const realSchedule: WaitSchedule = (callback, ms) => {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
};

/**
 * Starts the wait line of one running action. `show` runs once the action
 * has run `WAIT_LINE_AFTER_MS` and returns how to remove the line; the
 * returned `end` cancels the step or removes the line, whichever applies.
 */
export function startWaitLine(show: () => () => void, schedule: WaitSchedule = realSchedule): () => void {
  let hide: (() => void) | undefined;
  let ended = false;
  const cancel = schedule(() => {
    if (!ended) hide = show();
  }, WAIT_LINE_AFTER_MS);
  return () => {
    ended = true;
    cancel();
    hide?.();
    hide = undefined;
  };
}
