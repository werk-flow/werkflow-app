import type * as React from 'react';
import { FileText, Image, ReceiptText, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

// The closed list of kinds, one glyph each. A screen that names a new kind adds it here. The glyphs are
// either CSS masks or Lucide components.
const KINDS = {
  offer: ReceiptText,
  photo: Image,
  document: FileText,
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
  // A next step repeats the glyph of its action.
  const Glyph = 'action' in props ? props.action : KINDS[props.kind];
  const selected = 'kind' in props && props.selected;
  return (
    <span
      data-slot="kind-icon"
      className={cn(
        typeof Glyph === 'string' ? [GLYPH_ROUND, Glyph] : ROUND,
        selected ? 'bg-background' : 'bg-muted',
        'text-foreground',
      )}
    >
      {typeof Glyph !== 'string' && <Glyph aria-hidden className="size-4" />}
    </span>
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
