import { expect, test } from 'bun:test';
import { buildTimeCorrectionProposedFacts } from '@/components/zeiterfassung/time-correction-dialog-facts';
import type { TimeEntry } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Corrections": splitting keeps the source's activity and job.
const timestamp = '2026-10-14T08:00:00.000Z';
const entry: TimeEntry = {
  id: 'drive',
  organizationId: 'organization',
  userId: 'person',
  entryType: 'clock_in',
  timestamp,
  activityKind: 'travel',
  jobId: 'recorded-job',
  isManual: false,
  status: 'approved',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

test('switching from an edited activity or job picker to split keeps the recorded activity and job', () => {
  const facts = buildTimeCorrectionProposedFacts({
    kind: 'split',
    entry,
    baseEmployeeRecordId: 'record',
    activityKind: 'work',
    jobId: 'unsaved-picker-job',
    startAt: timestamp,
    splitAt: '2026-10-14T09:00:00.000Z',
    endAt: '2026-10-14T10:00:00.000Z',
  });
  expect(facts).toHaveLength(4);
  for (const fact of facts) expect(fact).toMatchObject({ activityKind: 'travel', jobId: 'recorded-job' });
});
