'use client';

import { createContext, useContext, useMemo, type ComponentProps } from 'react';

import type { TimeEntry } from '@/lib/time-tracking/types';
import { workArtifactTimeOptions } from '@/lib/work-artifacts/time-options';
import { recordedVisitWindow } from '@/lib/work-artifacts/visit-window';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import { JobDetailTimeCard } from './job-detail-time-card';
import { useJobDetailTimeSummary, type JobRecordedTime } from './use-job-detail-time-summary';

type JobRecordedTimeRead = {
  /** Undefined until a read succeeds. */
  recordedTime: JobRecordedTime | undefined;
  isLoadingTime: boolean;
  isTimeStale: boolean;
  retryTime: () => Promise<void>;
};

/**
 * The job page reads its recorded time in the background, and only two of its sections show it. They take it
 * from here, so the read's start and its answer render these two and not the whole page (`lab.office.job-open`).
 */
export const JobRecordedTimeContext = createContext<JobRecordedTimeRead | null>(null);

function useJobRecordedTime() {
  const read = useContext(JobRecordedTimeContext);
  if (!read) throw new Error('The recorded time of a job is only known inside its page.');
  return read;
}

const NO_ENTRIES: TimeEntry[] = [];

export function JobTimeSection({
  progressTargetMinutes,
  ...job
}: Omit<Parameters<typeof useJobDetailTimeSummary>[0], 'recordedTime'> &
  Pick<ComponentProps<typeof JobDetailTimeCard>, 'progressTargetMinutes'>) {
  const { recordedTime, ...read } = useJobRecordedTime();
  const timeSummary = useJobDetailTimeSummary({ ...job, recordedTime });
  return (
    <JobDetailTimeCard {...read} progressTargetMinutes={progressTargetMinutes} timeSummary={timeSummary} />
  );
}

/** The job's evidence, with the recorded times it can belong to. */
export function JobEvidenceSection(
  props: Omit<
    ComponentProps<typeof WorkArtifactsSection>,
    'targetType' | 'timeEntryOptions' | 'recordedVisit'
  >,
) {
  const { targetId: jobId, currentUserId } = props;
  const timeEntries = useJobRecordedTime().recordedTime?.entries ?? NO_ENTRIES;
  const timeEntryOptions = useMemo(
    () => workArtifactTimeOptions(timeEntries, { jobId }),
    [jobId, timeEntries],
  );
  const recordedVisit = useMemo(
    () => recordedVisitWindow(timeEntries, { jobId, userId: currentUserId, now: new Date() }),
    [currentUserId, jobId, timeEntries],
  );
  return (
    <WorkArtifactsSection
      {...props}
      targetType="job"
      timeEntryOptions={timeEntryOptions}
      recordedVisit={recordedVisit}
    />
  );
}
