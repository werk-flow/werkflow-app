'use client';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import type { useIssueConfirmation } from './invoice-issue';

/** The confirmation of „Ausstellen“ or „Freigeben“; its page loads it once someone reaches for the button. */
export function IssueInvoiceDialog({
  open,
  onOpenChange,
  confirmation,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  confirmation: ReturnType<typeof useIssueConfirmation>;
}) {
  return <ConfirmActionDialog {...confirmation} open={open} onOpenChange={onOpenChange} />;
}
