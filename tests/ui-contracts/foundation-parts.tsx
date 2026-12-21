import type { CSSProperties, ReactNode } from 'react';
import { SubpageHeader } from '@/components/shared/subpage-header';

// The frame of the living Grundlagen page. Its layout is inline: the app's stylesheet holds only
// the utilities the product uses, so a class that only this page needs would have no rule.

const NOTE: CSSProperties = { color: 'var(--muted-foreground)', fontSize: 'var(--text-xs)', margin: 0 };

/** One column that never grows wider than the page, so a wide table scrolls in its own frame. */
const STACK: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 };

/** One block of the page: what it shows and what it is for. */
export function Block({ title, purpose, children }: { title: string; purpose: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      style={{ ...STACK, borderTop: '1px solid var(--border)', gap: 24, padding: '32px 0 40px' }}
    >
      <SubpageHeader title={title} description={purpose} />
      {children}
    </section>
  );
}

/** A named group inside a block. */
export function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div style={{ ...STACK, gap: 12 }}>
      <div>
        <p style={{ fontSize: 'var(--text-sm)', fontWeight: 600, margin: 0 }}>{title}</p>
        {note && <p style={NOTE}>{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** Equal columns of at least `width`, one column where the screen is narrower. */
export function Columns({ width, children }: { width: number; children: ReactNode }) {
  return (
    <div
      style={{
        alignItems: 'start',
        display: 'grid',
        gap: 20,
        gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${width}px), 1fr))`,
      }}
    >
      {children}
    </div>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return (
    <div style={{ alignItems: 'flex-end', display: 'flex', flexWrap: 'wrap', gap: '12px 16px' }}>
      {children}
    </div>
  );
}

/** One example with the state or name it shows. */
export function Example({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: 4, justifyItems: 'start', minWidth: 0 }}>
      <p style={NOTE}>{label}</p>
      {children}
    </div>
  );
}

/** A box that a layer, a banner or a page frame fills as it fills the screen in the app. */
export function Stage({
  height,
  shellWidth,
  children,
}: {
  height: number;
  shellWidth?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      data-testid="stage"
      // Shell overlays sit outside PageBody and supply their own phone gutters.
      className={shellWidth ? 'max-md:-mx-4 sm:max-md:-mx-6' : undefined}
      style={{
        background: 'var(--muted)',
        border: '1px solid var(--border)',
        borderInlineWidth: shellWidth ? 0 : undefined,
        borderRadius: 'var(--radius-lg)',
        height,
        overflow: 'hidden',
        position: 'relative',
        // The containing block of everything `fixed` inside.
        transform: 'translateZ(0)',
      }}
    >
      {children}
    </div>
  );
}

export const note = NOTE;
export const ignore = (): void => undefined;
