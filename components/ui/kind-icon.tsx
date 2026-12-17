import type * as React from 'react';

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

const ROUND = 'glyph grid size-8 shrink-0 place-items-center rounded-full before:size-4';

/**
 * The round sign in front of an item that names its kind: grey, because a kind is no state. A `StatusPill`
 * or a `Marker` beside it carries the state.
 */
export function KindIcon({ kind }: { kind: KindName }): React.ReactNode {
  return <span data-slot="kind-icon" className={cn(ROUND, 'bg-muted text-foreground', KINDS[kind])} />;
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
        ROUND,
        'bg-destructive-soft text-destructive-soft-foreground',
        blocked ? 'glyph-review' : 'glyph-load-failed',
      )}
    />
  );
}
