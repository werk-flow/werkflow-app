'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { InstructionItemDetailsDialogProps } from './job-instruction-item-details-dialog';

// Only Admin and Büro open the details, so the field worker's job page never carries the form
// with its selects (lab.field.job-open).
export const instructionDetailsDialog = lazyDialog<InstructionItemDetailsDialogProps>(() =>
  import('./job-instruction-item-details-dialog').then((mod) => mod.InstructionItemDetailsDialog),
);
