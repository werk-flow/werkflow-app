import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEntryTypeLabel } from '@/components/zeiterfassung/entry-history-labels';
import { EntryHistoryRowAction } from '@/components/zeiterfassung/entry-history-row-action';
import type { TimeEntry } from '@/lib/time-tracking/types';

const timestamp = '2026-09-07T07:00:00Z';
const resume: TimeEntry = {
  id: 'resume',
  organizationId: 'organization',
  userId: 'worker',
  entryType: 'break_end',
  timestamp,
  activityKind: 'travel',
  jobId: null,
  isManual: true,
  status: 'pending',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

test('a break end names the break, even when travel starts there', () => {
  expect(getEntryTypeLabel(resume)).toBe('Pause · Ende');
  expect(getEntryTypeLabel({ ...resume, activityKind: undefined })).toBe('Pause beenden');
  expect(getEntryTypeLabel({ ...resume, entryType: 'break_start', activityKind: 'break' })).toBe(
    'Pause · Start',
  );
  expect(getEntryTypeLabel({ ...resume, entryType: 'clock_in' })).toBe('Fahrt · Start');
  expect(getEntryTypeLabel({ ...resume, entryType: 'clock_out' })).toBe('Fahrt · Ende');
});

test('the withdrawal button announces the break end and its Berlin time', () => {
  const html = renderToStaticMarkup(
    <EntryHistoryRowAction
      entry={resume}
      currentUserId={resume.userId}
      hydrated
      settling={{ isBusy: () => false, anyBusy: false }}
      closedPeriods={[]}
      setCorrectionEntry={() => undefined}
      withdraw={() => undefined}
    />,
  );
  expect(html).toMatch(/aria-label="Nachtrag vom [^"]+ zurückziehen \(Pause · Ende, 07\.09\.2026, 09:00\)"/);
});
