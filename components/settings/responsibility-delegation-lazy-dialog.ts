'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';

// Only the owner names substitutes. The delegation dialog, with its absence
// marks and warning, downloads on intent, so the settings page's first load
// never carries it (`lab.admin.settings-open`). The app shell imports this file
// too; its comment there says why.
export const lazyDelegationDialog = lazyDialog(() =>
  import('@/components/settings/responsibility-delegation-dialog').then((mod) => mod.DelegationDialog),
);
