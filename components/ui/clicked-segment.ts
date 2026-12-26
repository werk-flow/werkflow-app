import { cn } from '@/lib/utils';

/**
 * One segment of a segmented field (date, time). Its digits never wrap: a dialog may break words
 * anywhere, and a narrow field would otherwise set two digits on two lines.
 */
export function segmentClassName(active: boolean): string {
  return cn(
    'cursor-pointer rounded-sm py-0.5 leading-5 whitespace-nowrap transition-colors select-none',
    active ? 'bg-foreground text-background' : 'hover:bg-hover',
  );
}

/** The segment of a segmented field (date, time) under a click, read from its `data-segment`. */
export function clickedSegment<Segment extends string>(
  target: EventTarget,
  segments: readonly Segment[],
): Segment | undefined {
  const name =
    target instanceof Element ? target.closest<HTMLElement>('[data-segment]')?.dataset.segment : undefined;
  return segments.find((segment) => segment === name);
}
