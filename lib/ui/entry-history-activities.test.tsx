import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { EntryHistoryActivities } from '@/components/zeiterfassung/entry-history-activities';
import { recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { applyApprovedTimeCorrections } from '@/lib/time-corrections/projection';
import { activityDays } from '@/lib/time-tracking/activity-days';
import type { TimeEntryType } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Time that still runs": the recorded end can itself be corrected.
// Work from 20:00 to 04:00 as live capture projects it, one piece per Berlin day.
const night = (
  [
    ['clock_in', '2026-11-04T19:00:00.000Z'],
    ['clock_out', '2026-11-04T23:00:00.000Z'],
    ['clock_in', '2026-11-04T23:00:00.000Z'],
    ['clock_out', '2026-11-05T03:00:00.000Z'],
  ] satisfies [TimeEntryType, string][]
).map(([entryType, timestamp], index) =>
  recordedEntry(`night-${index}`, entryType, Date.parse(timestamp), {
    activityKind: 'work',
    canonicalSegmentId: 'night',
    sourceKind: 'canonical_segment',
  }),
);
const worker = night[0]?.userId ?? '';

/** What each row of the Verlauf offers, newest day first. */
function offered(entries: typeof night): string[][] {
  const html = renderToStaticMarkup(
    <EntryHistoryActivities
      days={activityDays(entries, new Date('2026-11-06T12:00:00Z'))}
      intervals={new Map()}
      jobLabels={{}}
      currentUserId={worker}
      hydrated
      settling={{ isBusy: () => false, anyBusy: false }}
      closedPeriods={[]}
      setCorrectionEntry={() => undefined}
      withdraw={() => undefined}
    />,
  );
  return html
    .split('data-time-entry=')
    .slice(1)
    .map((row) => row.match(/(?:Ende k|K)orrigieren/g) ?? []);
}

test('the end recorded after a corrected start is corrected on its own, also after midnight', () => {
  // A recorded segment changes as a whole.
  expect(offered(night)).toEqual([['Korrigieren'], ['Korrigieren']]);
  const corrected = applyApprovedTimeCorrections(
    night,
    [
      {
        applicationId: 'earlier-start',
        requestId: 'request',
        appliedAt: '2026-11-04T21:00:00.000Z',
        appliedBy: 'office',
        sourceFingerprint: 'version',
        snapshot: {
          schemaVersion: 1,
          facts: [
            {
              factId: 'start',
              employeeRecordId: 'record',
              userId: worker,
              entryType: 'clock_in',
              timestamp: '2026-11-04T18:30:00.000Z',
              jobId: null,
              activityKind: 'work',
              isManual: false,
            },
          ],
        },
        sources: [{ kind: 'canonical_segment', id: 'night', version: 'v1' }],
      },
    ],
    'organization',
  );
  expect(offered(corrected)).toEqual([
    ['Korrigieren', 'Ende korrigieren'],
    ['Korrigieren', 'Ende korrigieren'],
  ]);
});
