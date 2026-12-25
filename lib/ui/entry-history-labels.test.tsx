import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEntryTypeLabel } from '@/components/zeiterfassung/entry-history-labels';
import { EntryHistoryRowAction } from '@/components/zeiterfassung/entry-history-row-action';
import {
  CorrectionTimelineSection,
  EntryHistory,
  PendingApprovals,
  VacationApprovals,
} from '@/components/zeiterfassung/zeiterfassung-lazy-sections';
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

test('each lazy section of the time area holds its place while it loads', () => {
  const sections = [
    [<VacationApprovals key="vacation" plansWork />, ['h-24']],
    [
      <PendingApprovals
        key="approvals"
        organizationId="organization"
        isAdmin
        currentUserRole="admin"
        currentUserId="worker"
      />,
      ['h-10', 'h-32', 'h-32'],
    ],
    [<EntryHistory key="history" organizationId="organization" />, ['h-10', 'h-64']],
    [
      <CorrectionTimelineSection
        key="timeline"
        handleRef={{ current: null }}
        organizationId="organization"
        dateIso={null}
        enabled
        initialTimes={undefined}
        showErrors={false}
        closedPeriods={[]}
        onSpanChange={() => undefined}
      />,
      ['h-72'],
    ],
  ] as const;
  for (const [section, heights] of sections) {
    const boxes = renderToStaticMarkup(section).matchAll(/data-slot="skeleton"[^>]*class="(h-\d+)/g);
    expect(Array.from(boxes, ([, height]) => height)).toEqual([...heights]);
  }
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
