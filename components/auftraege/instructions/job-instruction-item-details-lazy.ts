'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';

// Only Admin and Büro edit a point's details (`lab.field.cold-start`).
export const lazyInstructionItemDetailsDialog = lazyDialog(() =>
  import('./job-instruction-item-details-dialog').then((mod) => mod.InstructionItemDetailsDialog),
);
