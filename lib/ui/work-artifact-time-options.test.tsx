import { expect, spyOn, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import * as artifacts from '@/components/auftraege/artifacts/work-artifacts-section';
import { JobDetailMainColumn } from '@/components/auftraege/job-detail/job-detail-columns';
import { BannerProvider } from '@/components/ui/banner';
import { correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { correctionFactToEntry } from '@/lib/time-corrections/types';
import { jobTimePairs } from '@/lib/time-tracking/activity-intervals';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

function offeredSources(timeEntries: TimeEntry[]) {
  const section = spyOn(artifacts, 'WorkArtifactsSection').mockImplementation(() => <></>);
  try {
    renderToStaticMarkup(
      <BannerProvider>
        <JobDetailMainColumn
          liveJob={job}
          isAdminOrManager={false}
          currentUserId="person"
          members={[]}
          metadataFields={[]}
          instructionItems={[]}
          initialArtifacts={[]}
          documents={[]}
          timeEntries={timeEntries}
          setShowClientDialog={() => {}}
          billingParties={undefined}
          ordersSection={null}
          openAssignDialog={() => {}}
          isUnassigning={() => false}
          handleUnassign={async () => {}}
        />
      </BannerProvider>,
    );
    return section.mock.calls[0]?.[0].timeEntryOptions;
  } finally {
    section.mockRestore();
  }
}

const jobId = job.id;
const start = Date.parse('2026-11-02T07:00:00+01:00');
const resumed = Date.parse('2026-11-02T10:30:00+01:00');
const corrected = correctionFactToEntry(correctionFact('start', 'clock_in', start, { jobId }), {
  applicationId: 'approved-correction',
  appliedAt: '2026-11-03T08:00:00Z',
  appliedBy: 'office',
  sourceFingerprint: 'version',
});

test('evidence never offers a corrected start as a recorded time entry', () => {
  expect(offeredSources([corrected])).toEqual([]);
});

test('a recorded start stays linkable on a day with a correction', () => {
  const id = '9a000000-0000-4000-8000-000000000022';
  const recorded = recordedEntry(id, 'clock_in', resumed, { jobId });
  expect(offeredSources([corrected, recorded])).toEqual([
    { id, sourceType: 'time_entry', label: '02.11.2026, 10:30' },
  ]);
});

test('live work after a break links the segment at its Berlin start time', () => {
  const canonicalSegmentId = '9a000000-0000-4000-8000-000000000023';
  const live = recordedEntry('slice', 'break_end', resumed, {
    jobId,
    canonicalSegmentId,
    sourceKind: 'canonical_segment',
  });
  const pause = recordedEntry('pause', 'break_start', Date.parse('2026-11-02T10:00:00+01:00'));
  const entries = jobTimePairs([pause, live], jobId, new Date('2026-11-02T11:00:00+01:00'), new Set());
  expect(offeredSources(entries)).toEqual([
    { id: canonicalSegmentId, sourceType: 'time_segment', label: '02.11.2026, 10:30' },
  ]);
});
