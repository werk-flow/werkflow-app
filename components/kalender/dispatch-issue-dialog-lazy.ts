'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';

// The Parkplatz and the dispatch panel open it, and both load with every calendar, the office start included.
export const lazyDispatchIssueDialog = lazyDialog(() =>
  import('./dispatch-issue-dialog').then((mod) => mod.DispatchIssueDialog),
);
