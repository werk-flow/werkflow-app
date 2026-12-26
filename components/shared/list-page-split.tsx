'use client';

import type { ReactElement, ReactNode } from 'react';
import { Section, type RegionState } from '@/components/shared/section';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';

const readingWidth = 'calc(var(--spacing) * 160)';
const sideWidth = 'calc(var(--spacing) * 105)';
const gutter = 'calc(var(--spacing) * 9)';

/** Leave the results in place as the notes move from below the preview to its right. */
function ListPreviewPanes({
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

/** A full-width strip followed by a filtered list and its current result. */
export function ListPageSplit({
  tabs,
  filters,
  phoneFilter,
  results,
  detail,
  notes,
}: {
  tabs: ReactElement;
  filters?: ReactNode;
  phoneFilter?: ReactNode;
  results: RegionState;
  detail?: ReactNode;
  notes?: ReactNode;
}) {
  return (
    <>
      <div data-pattern-region="tabs" className="mb-4.5">
        {tabs}
      </div>
      <ListPreviewPanes detail={detail} notes={notes}>
        {phoneFilter && (
          <div
            data-pattern-region="filters"
            className="mb-1 xl:hidden"
            style={{ marginTop: 'calc(var(--spacing) * -1.5)' }}
          >
            {phoneFilter}
          </div>
        )}
        <div data-pattern-region="results">
          {filters && (
            <div className="mb-2 hidden xl:block" style={{ marginTop: 'calc(var(--spacing) * -1)' }}>
              {filters}
            </div>
          )}
          <Section state={results} />
        </div>
      </ListPreviewPanes>
    </>
  );
}
