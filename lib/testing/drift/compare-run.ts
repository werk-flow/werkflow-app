import { LAYOUTS, layoutWidths } from './layouts';

// The company run that `bun run compare:screen` starts (scripts/compare-screen.ts). Its grep marks it, so
// the mark reaches a Boat machine with the command, and the run's manifest records it.

const COMPARISON_GREP = '@ACCEPT shk-betrieb (?:';

/** The widths each page of the design archive is drawn at. */
const DESIGN_WIDTHS = [1920, 1280, 375] as const;

/** Selects exactly these captures of the made-up company, and marks the run as a comparison. */
export const comparisonGrep = (captures: readonly string[]): string =>
  `${COMPARISON_GREP}${captures.join('|')})(?:\\s|$)`;

/**
 * True in a comparison: the run captures every width of the design and records drift instead of failing on
 * it, because the command prints it with every other difference and fails.
 */
export const isComparisonRun = (grep: string | null | undefined): boolean =>
  grep?.startsWith(COMPARISON_GREP) ?? false;

/** The widths a comparison takes a capture at: its layout's, or the design's for a capture without one. */
export function comparedWidths(screen: string, view: 'page' | 'dialog'): readonly number[] {
  const layout = LAYOUTS[screen];
  return layout && (view === 'page' || layout.scope === 'layer') ? layoutWidths(layout) : DESIGN_WIDTHS;
}

/** What failed for one of the captures: its own test, or a failure that belongs to none of them. */
export function failuresOf(
  failures: readonly { title: string; message: string }[],
  capture: string,
  captures: readonly string[],
): string[] {
  const names = (title: string, name: string): boolean => title.endsWith(` ${name}`);
  return failures
    .filter(({ title }) => names(title, capture) || !captures.some((name) => names(title, name)))
    .map(({ message }) => `its test failed: ${message.split('\n')[0] ?? ''}`);
}
