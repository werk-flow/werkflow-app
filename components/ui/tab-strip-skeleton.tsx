import type { ReactElement } from 'react';

import { PAGE_TAB, tabStripClass } from '@/components/ui/page-tab-classes';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { PageTabLabel, type PageTabLabelProps } from '@/components/ui/page-tab-label';

/** The strip knows the labels once the role is known. A company switch only knows the number of links. */
export function TabStripSkeleton(
  props:
    | { items: readonly (PageTabLabelProps & { value: string })[] }
    | { labels: readonly string[]; viewSwitch?: boolean }
    | { count: number; viewSwitch?: boolean },
): ReactElement {
  const items =
    'items' in props
      ? props.items
      : 'labels' in props
        ? props.labels.map((label) => ({ label, value: label }))
        : [];
  return (
    <div
      data-pattern-region={'items' in props ? 'strip' : undefined}
      className={cn(tabStripClass('viewSwitch' in props && props.viewSwitch), 'overflow-hidden')}
    >
      {'count' in props
        ? Array.from({ length: props.count }, (_, index) => (
            <span key={index} className={PAGE_TAB}>
              <Skeleton className="h-4 w-20" />
            </span>
          ))
        : items.map((item) => (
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
