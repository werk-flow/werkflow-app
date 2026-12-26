'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';

// The Parkplatz and the dispatch panel open it, and both are part of the office start (`lab.office.cold-start`).
export const lazyDispatchIssueDialog = lazyDialog(() =>
  import('./dispatch-issue-dialog').then((mod) => mod.DispatchIssueDialog),
);
