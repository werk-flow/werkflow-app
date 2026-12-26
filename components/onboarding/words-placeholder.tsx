import type { ReactElement } from 'react';

import { skeletonProps } from '@/components/ui/skeleton';

/** A text that still loads: it holds its own words unseen, so it wraps where the words do. */
export function WordsPlaceholder({ children }: { children: string }): ReactElement {
  return (
    <span {...skeletonProps('block w-fit')}>
      <span className="invisible">{children}</span>
    </span>
  );
}
