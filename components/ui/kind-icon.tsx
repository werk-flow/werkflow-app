import type * as React from 'react';
import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

// The closed list of kinds, one glyph each. A screen that names a new kind adds it here. The glyphs are
// drawn by `app/globals.css`.
const KINDS = {
  vacation: 'glyph-vacation',
  sickness: 'glyph-sickness',
  onCall: 'glyph-on-call',
  job: 'glyph-job',
  workTime: 'glyph-work-time',
  organization: 'glyph-organization',
} as const;

export type KindName = keyof typeof KINDS;

const ROUND = 'grid size-8 shrink-0 place-items-center rounded-full';
const GLYPH_ROUND = cn(ROUND, 'glyph before:size-4');

/**
 * The round sign in front of an item that names its kind: grey, because a kind is no state. A `StatusPill`
 * or a `Marker` beside it carries the state.
 */
export function KindIcon(
  props: { kind: KindName; selected?: boolean } | { action: LucideIcon },
): React.ReactNode {
  // A next step repeats the glyph of its action. A record's file brings its own (shared/record-rows).
  if ('action' in props)
    return (
      <span data-slot="kind-icon" className={cn(ROUND, 'bg-muted text-foreground')}>
        <props.action aria-hidden className="size-4" />
      </span>
    );
  return (
    <span
      data-slot="kind-icon"
      // In a selected row, whose fill is the accent, the round stands on the page's ground.
      className={cn(
        GLYPH_ROUND,
        KINDS[props.kind],
        'text-foreground',
        props.selected ? 'bg-background' : 'bg-muted',
      )}
    />
  );
}

/**
 * The one red round: a region that could not load, or with `blocked` one that has to be put right first.
 * `SectionError` renders it, so a page never places it.
 */
export function FailureIcon({ blocked }: { blocked: boolean }): React.ReactNode {
  return (
    <span
      data-slot="failure-icon"
      className={cn(
        GLYPH_ROUND,
        'bg-destructive-soft text-destructive-soft-foreground',
        blocked ? 'glyph-review' : 'glyph-load-failed',
      )}
    />
  );
}
