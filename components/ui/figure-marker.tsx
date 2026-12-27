import { familyColor, type StatusFamily } from '@/components/auftraege/status-classes';
import { cn } from '@/lib/utils';

const lines = {
  open: 'var(--neutral-line)',
  planned: 'var(--info-line)',
  running: 'var(--ongoing-line)',
  waiting: 'var(--warning-line)',
  done: 'var(--success-line)',
  parked: 'var(--parked-line)',
  problem: 'var(--destructive-line)',
} satisfies Record<StatusFamily, string>;

/**
 * The figure's label supplies the meaning. The mark keeps just the family's fill and line. It stands apart from
 * `marker.tsx`, so a list with figures does not load the signs of the records.
 */
export function FigureMarker({ family, bar }: { family: StatusFamily; bar?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        bar ? 'h-2 rounded-xs' : 'size-2.5 shrink-0 rounded-full',
        'border',
        familyColor(family, ''),
      )}
      style={{ borderColor: lines[family], width: bar ? 22 : undefined }}
    />
  );
}
