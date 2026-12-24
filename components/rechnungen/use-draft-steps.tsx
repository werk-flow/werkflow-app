'use client';

import { Stamp, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { RecordAction } from '@/components/shared/record-actions';
import { RecordToolsMenu } from '@/components/shared/record-tools-menu';
import { ErrorText } from '@/components/ui/error-text';
import type { IssueFinding } from '@/lib/invoices/issue-model';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { invoicePreview, issueDialog, useIssueConfirmation } from './invoice-issue';
import { useInvoiceSubmission } from './invoice-release';

const deleteDialog = lazyDialog(() => import('./invoice-header').then((mod) => mod.DeleteInvoiceDraftDialog));

/**
 * What the saved draft can do beside „Speichern“: its preview, „Ausstellen“ or, for Büro's draft while
 * invoices need a release, „Zur Freigabe vorlegen“, and „Entwurf löschen“ in the menu.
 */
export function useDraftSteps({
  invoice,
  baseVersion,
  unsaved,
  submits,
  stale,
}: {
  invoice: InvoiceDetail;
  /** The version the text is based on: an issue or a submission from an older one is refused. */
  baseVersion: number;
  unsaved: boolean;
  submits: boolean;
  stale: boolean;
}) {
  // What the last „Ausstellen“ found at fault; the draft stays a draft.
  const [findings, setFindings] = useState<IssueFinding[]>([]);
  const [open, setOpen] = useState<'issue' | 'delete' | null>(null);
  const saved = { invoice: { ...invoice, version: baseVersion }, unsaved, onFindings: setFindings };
  const confirmation = useIssueConfirmation(saved);
  const submission = useInvoiceSubmission(saved);
  const changeIssue = (next: boolean) => {
    confirmation.onOpenChange(next);
    setOpen(next ? 'issue' : null);
  };
  const issue: RecordAction = {
    id: 'issue',
    label: 'Ausstellen',
    icon: Stamp,
    preload: issueDialog.preload,
    onClick: () => changeIssue(true),
  };
  const remove = {
    id: 'delete',
    label: 'Entwurf löschen',
    icon: Trash2,
    danger: true,
    disabled: stale,
    preload: deleteDialog.preload,
    onClick: () => setOpen('delete'),
  };
  return {
    findings,
    state: {
      tools: <RecordToolsMenu menu={[remove]} />,
      secondary: [invoicePreview(invoice.id), submits ? submission.step : issue],
      feedback: submission.error && <ErrorText>{submission.error}</ErrorText>,
    },
    dialogs: (
      <>
        <issueDialog.Dialog confirmation={confirmation} open={open === 'issue'} onOpenChange={changeIssue} />
        <deleteDialog.Dialog
          invoice={invoice}
          open={open === 'delete'}
          onOpenChange={(next) => setOpen(next ? 'delete' : null)}
        />
      </>
    ),
  };
}
