// What an approver reads when the server refuses to approve a correction of an
// activity that still runs (docs/features/time-tracking.md, "Time that still
// runs"): the approval list's own handlers, with the server's answer and the
// banner replaced. Prints the message of a single and of a batch approval as JSON.
import { mock } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TimeCorrectionRequest } from '@/lib/time-corrections/types';

const refusal = { success: false, error: process.argv[2] };
const banner = await import('@/components/ui/banner');
mock.module('@/components/ui/banner', () => ({ ...banner, useBanner: () => ({ showBanner: () => {} }) }));
mock.module('@/lib/time-corrections/actions', () => ({
  reviewTimeCorrection: async () => refusal,
  reviewTimeCorrectionsBatch: async () => refusal,
  resubmitTimeCorrection: async () => refusal,
  withdrawTimeCorrection: async () => refusal,
}));
const { useTimeCorrectionRequestActions } = await import(
  '@/components/zeiterfassung/use-time-correction-requests'
);

const request: TimeCorrectionRequest = {
  id: 'request-one',
  organizationId: 'organization-one',
  subjectEmployeeRecordId: 'employee-one',
  subjectUserId: 'worker-one',
  requestedBy: 'worker-one',
  kind: 'delete',
  status: 'submitted',
  currentRevision: 1,
  reviewedBy: null,
  reviewedAt: null,
  decisionComment: null,
  createdAt: '2026-11-04T10:00:00Z',
  updatedAt: '2026-11-04T10:00:00Z',
  revision: {
    revision: 1,
    reason: 'Doppelt erfasst',
    beforeSnapshot: { schemaVersion: 1, facts: [] },
    proposedSnapshot: { schemaVersion: 1, facts: [] },
    createdBy: 'worker-one',
    createdAt: '2026-11-04T10:00:00Z',
  },
  requesterName: 'Erika Beispiel',
  subjectName: 'Erika Beispiel',
  canReview: true,
  canWithdraw: false,
  canResubmit: false,
  activities: { before: [], proposed: [] },
};
const shown: string[] = [];
type Actions = ReturnType<typeof useTimeCorrectionRequestActions>;
function ApprovalList({ onActions }: { onActions: (actions: Actions) => void }) {
  const actions = useTimeCorrectionRequestActions({
    view: { invalidate: () => {}, refresh: async () => {} },
    list: { remove: () => {}, revert: (_ids, message) => void shown.push(message) },
    busy: { run: async (_id, task) => task() },
    comments: {},
    selectedRequests: [request],
    setSelected: () => {},
    leavesOnDecision: true,
  });
  onActions(actions);
  return null;
}
const rendered: Actions[] = [];
renderToStaticMarkup(createElement(ApprovalList, { onActions: (actions) => void rendered.push(actions) }));
await rendered[0]?.review(request, 'approve');
await rendered[0]?.reviewBatch('approve');
process.stdout.write(JSON.stringify(shown));
