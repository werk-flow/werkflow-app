import type { ReactElement } from 'react';

import { PAGE_TAB, tabStripClass } from '@/components/ui/page-tab-classes';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  PageTabLabel,
  pageTabOrderClass,
  type PageTabLabelProps,
  type PageTabOrder,
} from '@/components/ui/page-tab-label';

/** The strip knows the labels once the role is known. A company switch only knows the number of links. */
export function TabStripSkeleton(
  props:
    | {
        items: readonly (PageTabLabelProps & PageTabOrder & { value: string })[];
        viewSwitch?: boolean;
        reserveCountGap?: boolean;
      }
    | { labels: readonly string[]; viewSwitch?: boolean }
    | { count: number; viewSwitch?: boolean },
): ReactElement {
  const items: readonly (PageTabLabelProps & PageTabOrder & { value: string })[] =
    'items' in props
      ? props.items
      : 'labels' in props
        ? props.labels.map((label) => ({ label, value: label }))
        : [];
  return (
    <div
      data-pattern-region={'items' in props ? 'strip' : undefined}
      className={cn(tabStripClass(props.viewSwitch), 'overflow-hidden')}
    >
      {'count' in props
        ? Array.from({ length: props.count }, (_, index) => (
            <span key={index} className={PAGE_TAB}>
              <Skeleton className="h-4 w-20" />
            </span>
          ))
        : items.map((item) => (
            <span key={item.value} className={cn(PAGE_TAB, pageTabOrderClass(item))}>
              <span {...skeletonProps()}>
                <span
                  className={cn(
                    'invisible',
                    'items' in props && props.reserveCountGap && 'flex items-center gap-1.5',
                  )}
                >
                  <PageTabLabel {...item} />
                </span>
              </span>
            </span>
          ))}
    </div>
  );
}
