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
import {
  approved,
  boundary,
  candidateFor,
  effectiveEntries,
  liveShift,
  refusalOf,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { correctsTimeOnly, entrySplitIntervals } from '@/lib/time-corrections/entry-source';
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
  const vacation = renderToStaticMarkup(<VacationApprovals plansWork />);
  expect(vacation).toContain('Urlaubsanträge');
  expect(vacation).toContain('Genehmigter Urlaub');
  expect(vacation.match(/data-slot="list-row"/g)).toHaveLength(6);
  for (const action of ['Ablehnen', 'Genehmigen', 'Stornieren']) {
    expect(vacation.split(action)).toHaveLength(4);
  }
  const sections = [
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

/** The time once the correction is approved, which must be accepted. */
function corrected(time: RecordedTime, correction: Parameters<typeof candidateFor>[1]): RecordedTime {
  const candidate = candidateFor(time, correction);
  if (!candidate || refusalOf(time, candidate) !== null) throw new Error('The correction was refused.');
  return approved(time, candidate);
}

test('corrected work after a break that became work still offers its own correction', () => {
  const at = (hour: string) => Date.parse(`2026-09-08T${hour}:00Z`);
  const shift = liveShift(
    'shift',
    at('06:00'),
    [
      { kind: 'work', until: at('10:00') },
      { kind: 'break', until: at('11:00') },
      { kind: 'work', until: at('15:00') },
    ],
    at('15:00'),
  );
  const breakAsWork = corrected(shift, {
    kind: 'reclassify',
    source: 'shift-1',
    proposed: [boundary('break_start', at('10:00'), { activityKind: 'work' })],
  });
  const time = corrected(breakAsWork, {
    kind: 'edit',
    source: 'shift-2',
    proposed: [boundary('break_end', at('11:15'))],
  });
  const entries = effectiveEntries(time);
  const intervals = entrySplitIntervals(entries, { from: '2026-09-01T00:00Z', to: '2026-10-01T00:00Z' });
  const offering = entries.filter((entry) =>
    renderToStaticMarkup(
      <EntryHistoryRowAction
        entry={entry}
        currentUserId="office"
        hydrated
        settling={{ isBusy: () => false, anyBusy: false }}
        closedPeriods={[]}
        setCorrectionEntry={() => undefined}
        withdraw={() => undefined}
        timeOnly={correctsTimeOnly(entry)}
        interval={intervals.get(entry.id)}
      />,
    ).includes('Tätigkeit danach korrigieren'),
  );
  // The end that the work before gets there shares the instant and offers its time only.
  expect(offering.map(({ entryType, timestamp }) => [entryType, Date.parse(timestamp)])).toEqual([
    ['clock_in', at('11:15')],
  ]);
});
