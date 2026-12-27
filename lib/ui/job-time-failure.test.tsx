import { describe, expect, setSystemTime, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { JobDetailTimeCard } from '@/components/auftraege/job-detail/job-detail-time-card';
import {
  useJobDetailTimeSummary,
  type JobRecordedTime,
} from '@/components/auftraege/job-detail/use-job-detail-time-summary';
import { ProjectDetailTimeSummaryCard } from '@/components/auftraege/project-detail/project-detail-time-summary-card';
import type { TimeEntry } from '@/lib/time-tracking/types';

// The job page's time section said that nobody had booked time when its first read had failed, and both time
// sections repeated an old „keine Zeiten“ without a notice after a failed refresh.

const JOB = 'job-1';
const EMPTY = 'Noch keine Arbeitszeiten';
const FAILED = 'konnten nicht geladen werden';
const STALE = 'Diese Angaben konnten nicht aktualisiert werden';
const RETRY = 'Erneut versuchen';
const retry = async () => {};

function entry(entryType: 'clock_in' | 'clock_out', timestamp: string): TimeEntry {
  return {
    id: `entry-${entryType}`,
    userId: 'user-1',
    organizationId: 'org-1',
    jobId: JOB,
    entryType,
    timestamp,
    isManual: false,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

const NOTHING_RECORDED: JobRecordedTime = { entries: [], participants: [] };
const TWO_HOURS: JobRecordedTime = {
  entries: [entry('clock_in', '2026-11-25T07:00:00Z'), entry('clock_out', '2026-11-25T09:00:00Z')],
  participants: [
    {
      userId: 'user-1',
      firstName: 'Jonas',
      lastName: 'Weber',
      email: 'jonas@example.test',
      avatarPath: null,
    },
  ],
};

/** The section as the job page wires it: what the live view read, through the summary, into the card. */
function JobTimeSection({
  recordedTime,
  stale,
  target,
}: {
  recordedTime: JobRecordedTime | undefined;
  stale: boolean;
  target: number | null;
}) {
  const timeSummary = useJobDetailTimeSummary({ jobId: JOB, assignments: [], members: [], recordedTime });
  return (
    <JobDetailTimeCard
      isLoadingTime={false}
      isTimeStale={stale}
      retryTime={retry}
      progressTargetMinutes={target}
      timeSummary={timeSummary}
    />
  );
}

function jobSection(recordedTime: JobRecordedTime | undefined, stale = false, target: number | null = null) {
  return renderToStaticMarkup(<JobTimeSection recordedTime={recordedTime} stale={stale} target={target} />);
}

describe('the job page time section', () => {
  test("yesterday's missing end stays listed with zero minutes in both totals while today's work counts live", () => {
    const yesterday = entry('clock_in', '2026-11-24T10:30:00+01:00');
    const today = { ...entry('clock_in', '2026-11-25T17:15:00+01:00'), id: 'running', userId: 'user-2' };

    function Probe() {
      const summary = useJobDetailTimeSummary({
        jobId: JOB,
        assignments: [],
        members: [],
        recordedTime: { entries: [yesterday, today], participants: [] },
      });
      const orphan = summary?.allSessions.find((session) => session.clockIn.id === yesterday.id);
      expect(orphan?.isOrphan).toBe(true);
      expect(summary?.totalMinutes).toBe(45);
      expect(summary?.perEmployeeMinutes).toMatchObject([
        { userId: today.userId, minutes: 45, isLive: true },
        { userId: yesterday.userId, minutes: 0, isLive: false },
      ]);
      expect(orphan && summary?.getSessionDurationMinutes(orphan)).toBe(0);
      return null;
    }

    setSystemTime(new Date('2026-11-25T18:00:00+01:00'));
    try {
      renderToStaticMarkup(<Probe />);
    } finally {
      setSystemTime();
    }
  });

  test('a failed first read shows the failure with its retry, never „keine Zeiten“', () => {
    const markup = jobSection(undefined);
    expect(markup).toContain(FAILED);
    expect(markup).toContain(RETRY);
    expect(markup).not.toContain(EMPTY);
  });

  test('a failed first read shows no progress of zero against the planned effort', () => {
    const markup = jobSection(undefined, false, 240);
    expect(markup).toContain(FAILED);
    expect(markup).not.toContain('Fortschritt nach Arbeitsaufwand');
  });

  test('a successful empty read says that no time is recorded', () => {
    const markup = jobSection(NOTHING_RECORDED);
    expect(markup).toContain(EMPTY);
    expect(markup).not.toContain(FAILED);
    expect(markup).not.toContain(RETRY);
  });

  test('a failed refresh keeps the last recorded times, marked stale with a retry', () => {
    const markup = jobSection(TWO_HOURS, true);
    expect(markup).toContain('Jonas Weber');
    expect(markup).toContain('2 Std.');
    expect(markup).toContain(STALE);
    expect(markup).toContain(RETRY);
  });

  test('a failed refresh after an empty read marks „keine Zeiten“ as possibly outdated', () => {
    const markup = jobSection(NOTHING_RECORDED, true);
    expect(markup).toContain(EMPTY);
    expect(markup).toContain(STALE);
    expect(markup).toContain(RETRY);
  });
});

describe('the project page time section', () => {
  const project = (state: { failed?: boolean; stale?: boolean }) =>
    renderToStaticMarkup(
      <ProjectDetailTimeSummaryCard
        isLoadingTime={false}
        timeLoadError={state.failed ?? false}
        timeStale={state.stale ?? false}
        onRetry={retry}
        projectTimeSummary={{ totalMinutes: 0, perJob: [] }}
      />,
    );

  test('a failed first read shows the failure, never „keine Zeiten“', () => {
    expect(project({ failed: true })).toContain(FAILED);
    expect(project({ failed: true })).not.toContain(EMPTY);
  });

  test('a failed refresh after an empty read marks „keine Zeiten“ as possibly outdated', () => {
    const markup = project({ stale: true });
    expect(markup).toContain(EMPTY);
    expect(markup).toContain(STALE);
    expect(markup).toContain(RETRY);
    expect(project({})).not.toContain(STALE);
  });
});
