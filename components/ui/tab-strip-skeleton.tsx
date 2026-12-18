import type { ReactElement } from 'react';

import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';

export const PAGE_STRIP = 'flex w-full max-w-full items-center gap-5 border-b';
export const PAGE_TAB = cn(
  'inline-flex h-9.5 shrink-0 items-center justify-center gap-1.5 px-px text-action font-medium whitespace-nowrap',
  FIELD_WORKER_TARGET_CLASS,
);

export type PageTabLabelProps = { label: string; short?: string; count?: number };

export function PageTabLabel({ label, short, count }: PageTabLabelProps) {
  return (
    <>
      {short ? (
        <>
          <span className="hidden sm:inline">{label}</span>
          <span className="sm:hidden">{short}</span>
        </>
      ) : (
        label
      )}
      {count !== undefined && <span className="text-xs font-medium tabular-nums">{count}</span>}
    </>
  );
}

/** The loading strip shares its gaps, tab targets and short labels with PageTabs. */
export function TabStripSkeleton(
  props:
    | { appearance: 'underline'; items: readonly (PageTabLabelProps & { value: string })[] }
    | { appearance?: never; labels: readonly string[]; className?: string },
): ReactElement {
  if (props.appearance === 'underline') {
    return (
      <div data-pattern-region="strip" className={cn(PAGE_STRIP, 'overflow-hidden')}>
        {props.items.map((item) => (
          <span key={item.value} className={PAGE_TAB}>
            <span {...skeletonProps()}>
              <span className="invisible">
                <PageTabLabel {...item} />
              </span>
            </span>
          </span>
        ))}
      </div>
    );
  }
  const { labels, className } = props;
  return (
    <Skeleton
      className={cn(
        'flex h-9 w-fit max-w-full gap-0.5 overflow-hidden p-0.5 text-sm font-medium whitespace-nowrap',
        className,
      )}
    >
      {labels.map((label) => (
        <span key={label} className="invisible px-3">
          {label}
        </span>
      ))}
    </Skeleton>
  );
}
