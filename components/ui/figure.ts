import { cn } from '@/lib/utils';

const FIGURE_STEPS = {
  /** The time in a calendar entry. */
  entry: 'text-figure-entry',
  /** The time in a visit of the week grid. */
  week: 'text-figure-entry 2xl:text-figure-row',
  /** A time that leads a row or a card. */
  row: 'text-figure-row',
  /** A key figure: the number a card is about. */
  key: 'text-figure-key',
  /** A key figure in a row of tiles: one line beside its label on the phone. */
  tile: 'text-figure-row sm:text-figure-key',
  /** The running time. */
  running: 'text-figure-running',
} as const;

/**
 * The one way to the figure font: a running time, a key figure, or the time of a calendar entry.
 * It draws numbers and the words that stand with them (FIGURES in fonts/build.py); a name beside the
 * time stays outside. Numbers in a sentence, a list or a table stay in the text font with
 * `tabular-nums`, so columns align. Classes instead of a component, so a calendar of entries renders
 * no component more.
 */
export function figureClass(step: keyof typeof FIGURE_STEPS, className?: string): string {
  return cn('font-figure font-semibold', FIGURE_STEPS[step], className);
}
