import type { ReactNode } from 'react';

import type { EntryStatus } from '@/components/kalender/entry-details-labels';
import { StatusPill } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** Facts of a recorded time under each other, a hairline between them. */
export function EntryFacts({ children }: { children: ReactNode }) {
  return <dl className="divide-y">{children}</dl>;
}

/** One fact: its name above its value, its state at the right end, what qualifies it below. */
export function EntryFact({
  label,
  status,
  strong = false,
  notes = [],
  children,
}: {
  label: string;
  status?: EntryStatus | undefined;
  /** A total: it stands out from the times it adds up. */
  strong?: boolean;
  notes?: ReadonlyArray<string | false>;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-3 first:pt-0 last:pb-0">
      <dt className="col-start-1 text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('col-start-1 text-action wrap-anywhere', strong && 'font-semibold')}>{children}</dd>
      {status && (
        <dd className="col-start-2 row-span-2 row-start-1">
          <StatusPill domain="timeEntry" state={status.state} size="sm">
            {status.label}
          </StatusPill>
        </dd>
      )}
      {notes.map(
        (note) =>
          note && (
            <dd key={note} className="col-span-2 mt-1 text-xs text-muted-foreground">
              {note}
            </dd>
          ),
      )}
    </div>
  );
}
