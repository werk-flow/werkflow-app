'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';

const readingWidth = 'calc(var(--spacing) * 160)';
const sideWidth = 'calc(var(--spacing) * 105)';
const gutter = 'calc(var(--spacing) * 9)';

/** Leave the results in place as the notes move from below the preview to its right. */
export function ListPreviewPanes({
  children,
  detail,
  notes,
}: {
  children: ReactNode;
  detail?: ReactNode;
  notes?: ReactNode;
}) {
  const wide = useMediaQuery('(min-width: 96rem)');
  if (!detail && !notes) return children;
  return (
    <div className="min-w-0 xl:flex">
      <div
        className="min-w-0 shrink-0"
        style={{ flexBasis: wide ? 'calc(var(--spacing) * 96)' : 'calc(var(--spacing) * 88)' }}
      >
        {children}
      </div>
      <aside
        data-pattern-region="detail"
        className="sticky top-0 hidden min-w-0 flex-1 flex-col self-start border-l xl:flex 2xl:flex-row"
        style={{
          minHeight: 'calc(var(--spacing) * 140)',
          marginLeft: wide ? gutter : 'calc(var(--spacing) * 7)',
        }}
      >
        <div className={cn('min-w-0 pl-8 2xl:px-10', wide && 'flex-1')}>
          <div style={{ maxWidth: readingWidth }}>{detail || notes}</div>
        </div>
        {detail && notes && (
          <div
            className={cn('min-w-0', wide ? 'shrink-0 border-l pl-9' : 'border-t')}
            style={
              wide
                ? { width: sideWidth, marginLeft: 'auto' }
                : {
                    marginLeft: 'calc(var(--spacing) * 8)',
                    maxWidth: readingWidth,
                    marginTop: gutter,
                    paddingTop: 'calc(var(--spacing) * 6)',
                  }
            }
          >
            {notes}
          </div>
        )}
      </aside>
    </div>
  );
}

/** A preview follows stable ids, even when a refresh replaces all row objects. */
export function useListPreview<T>(rows: readonly T[], keyOf: (row: T) => string) {
  const desktop = useMediaQuery('(min-width: 80rem)');
  const [id, setId] = useState<string>();
  const timer = useRef<number | undefined>(undefined);
  function cancelHover() {
    window.clearTimeout(timer.current);
  }
  useEffect(() => cancelHover, [desktop]);
  const current = rows.find((row) => keyOf(row) === id);
  if (id !== undefined && !current) setId(undefined);
  const selected = desktop ? (current ?? rows[0]) : undefined;
  return {
    desktop,
    selected,
    rowProps: (row: T) => ({
      selected: selected === row,
      onPreview: () => {
        cancelHover();
        if (desktop) setId(keyOf(row));
      },
      onHover: (link: HTMLAnchorElement) => {
        cancelHover();
        if (!desktop) return;
        timer.current = window.setTimeout(() => {
          // Filtering can remove a link without firing mouseleave.
          if (link.isConnected && link.matches(':hover')) setId(keyOf(row));
        }, 100);
      },
      onLeave: cancelHover,
    }),
  };
}
