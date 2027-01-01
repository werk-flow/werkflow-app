'use client';

import { useEffect, useImperativeHandle, type Ref } from 'react';

import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import {
  buildTimelineFacts,
  closedPeriodRowKeys,
  type KeptClockEvent,
  type TimelineFact,
} from '@/lib/time-corrections/timeline';
import type { ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';
import { CorrectionTimelineFields } from './time-correction-dialog-timeline';
import { timelineFieldId, useCorrectionTimeline } from './time-correction-dialog-timeline-state';

// The caller's own timeline of an earlier day, or of a session their phone kept, as one section that loads on
// demand (manual-entry-form-content.tsx): it holds the rows, and the form
// asks it through the handle what a save sends.

/** What a save of the timeline sends: its facts for the subject, or the error of each invalid control in order. */
export type CorrectionTimelineCheck =
  | {
      valid: true;
      facts: (employeeRecordId: string) => TimelineFact[];
      /** The save still holds the activity that came from the phone's kept start. */
      holdsKeptStart: boolean;
    }
  | { valid: false; fieldErrors: Record<string, string | undefined>; message?: string };

export type CorrectionTimelineHandle = { check: () => CorrectionTimelineCheck };

export function CorrectionTimelineSection({
  handleRef,
  organizationId,
  dateIso,
  enabled,
  initialTimes,
  keptEvents,
  showErrors,
  closedPeriods,
  onSpanChange,
}: {
  handleRef: Ref<CorrectionTimelineHandle>;
  organizationId: string;
  dateIso: string | null;
  enabled: boolean;
  initialTimes: { start: string; end: string } | undefined;
  /** The session a phone kept without signal, which the timeline starts from. */
  keptEvents?: readonly KeptClockEvent[] | undefined;
  showErrors: boolean;
  /** The organization's closed periods: no row may reach into one, an overnight end included. */
  closedPeriods: readonly ClosedTimePeriod[];
  /** The first start and the last end, which the calendar draws as the draft. */
  onSpanChange: (start: string, end: string) => void;
}) {
  const timeline = useCorrectionTimeline({
    organizationId,
    employeeRecordId: undefined,
    dateIso,
    enabled,
    initialTimes,
    keptEvents,
  });
  useImperativeHandle(handleRef, () => ({
    check: () => {
      const { resolved, fieldErrors } = timeline.validate();
      if (!resolved.valid) return { valid: false, fieldErrors };
      const closed = closedPeriodRowKeys(resolved.segments, closedPeriods);
      if (closed.length > 0)
        return {
          valid: false,
          fieldErrors: Object.fromEntries(
            closed.map((key) => [timelineFieldId(key, 'end'), SHARED_FAILURE_MESSAGES.period_closed]),
          ),
          message: SHARED_FAILURE_MESSAGES.period_closed,
        };
      return {
        valid: true,
        facts: (employeeRecordId) => buildTimelineFacts(resolved.segments, employeeRecordId),
        holdsKeptStart: timeline.holdsKeptStart,
      };
    },
  }));
  const start = timeline.rows[0]?.start ?? '';
  const end = timeline.rows.at(-1)?.end ?? '';
  useEffect(() => onSpanChange(start, end), [end, onSpanChange, start]);
  return <CorrectionTimelineFields timeline={timeline} showErrors={showErrors} />;
}
