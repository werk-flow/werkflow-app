import type { LucideIcon } from 'lucide-react';
import * as React from 'react';

import { familyColor, type StatusFamily } from '@/components/auftraege/status-classes';
import { cn } from '@/lib/utils';

type Sign = { family: StatusFamily; glyph?: string } | { family: null; glyph: string };

// The closed list of markers. A family only where the marker means the same as that family; without one
// the sign stands in the text colour, on no disc. The glyphs are drawn by `app/globals.css`.
const MARKERS = {
  /** It needs someone at once. */
  emergency: { family: 'problem', glyph: 'glyph-emergency' },
  /** More urgent than the rest. No state shares this meaning, so it has no colour. */
  high: { family: null, glyph: 'glyph-high' },
  /** It waits for someone to plan it. */
  undated: { family: 'waiting', glyph: 'glyph-undated' },
  material: { family: 'waiting', glyph: 'glyph-material' },
  /** Two records contradict each other. */
  conflict: { family: 'problem', glyph: 'glyph-conflict' },
  /** Its deadline has passed. */
  overdue: { family: 'problem', glyph: 'glyph-overdue' },
  /** WerkFlow KI suggests it and nobody has confirmed it yet. */
  proposal: { family: null, glyph: 'glyph-proposal' },
  /** A condition that is met. It carries the family's own glyph: for this part, the state holds. */
  fulfilled: { family: 'done' },
  /** A condition that somebody has to look at first. */
  review: { family: 'waiting', glyph: 'glyph-review' },
} as const satisfies Readonly<Record<string, Sign>>;

export type MarkerName = keyof typeof MARKERS;

type MarkerProps = {
  /** The German words. */
  children: React.ReactNode;
  /** In a 12 px second line. */
  secondary?: boolean;
  /** A sentence that wraps under its own words, its sign on the first line: a note in a list. */
  wrap?: boolean;
} & (
  | { name: MarkerName; family?: never; glyph?: never }
  /** A marker outside the list: its words say what it is, and it names the family whose meaning it shares. */
  | { family: StatusFamily; name?: never; glyph?: LucideIcon }
  /** The same without a family: its own sign in the text colour, on no disc. */
  | { family: null; name?: never; glyph: LucideIcon }
);

// 22 px with a 14 px glyph, the same everywhere. It takes 20 px of its line (`-my-px`), so no row grows.
// The disc is an element of its own and the glyph has no corners: WebKit cuts a rounded svg to its circle.
const DISC = 'inline-grid size-5.5 -my-px shrink-0 place-items-center rounded-full';

/**
 * What is no state but an exception on the item it stands on: a sign and words, no pill. The item keeps its
 * own state. The name decides the sign and the colour, so a caller cannot pass either. The words take the
 * text colour of their place.
 */
export function Marker({
  name,
  family,
  glyph: Glyph,
  secondary,
  wrap,
  children,
}: MarkerProps): React.ReactNode {
  const sign: { family: StatusFamily | null; glyph?: string } = name ? MARKERS[name] : { family };
  const icon = Glyph && <Glyph aria-hidden className={cn('size-3.5 shrink-0', sign.family && 'absolute')} />;
  return (
    <span
      data-slot="marker"
      className={cn(
        'inline-flex gap-1.5 align-middle font-medium',
        wrap ? 'items-start' : 'items-center whitespace-nowrap',
        secondary ? 'text-xs' : 'text-action',
        sign.family === null && !icon && ['glyph before:size-3.5', sign.glyph],
      )}
    >
      {sign.family === null ? (
        icon
      ) : (
        <span
          data-slot="marker-disc"
          className={cn(
            DISC,
            icon ? 'relative' : 'before:size-3.5',
            familyColor(sign.family, icon ? '' : sign.glyph),
          )}
        >
          {icon}
        </span>
      )}
      {children}
    </span>
  );
}

const lines = {
  open: 'var(--neutral-line)',
  planned: 'var(--info-line)',
  running: 'var(--ongoing-line)',
  waiting: 'var(--warning-line)',
  done: 'var(--success-line)',
  parked: 'var(--parked-line)',
  problem: 'var(--destructive-line)',
} satisfies Record<StatusFamily, string>;

/** The figure's label supplies the meaning. The mark keeps just the family's fill and line. */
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
