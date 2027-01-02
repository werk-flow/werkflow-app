'use client';

import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { useReportPending } from '@/hooks/use-report-pending';
import { CorrectionTimelineSection } from '@/components/zeiterfassung/zeiterfassung-lazy-sections';
import { useCallback, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { useOrganization } from '@/components/organization/organization-context';
import type { CalendarEntryDialogJobOption, CalendarEntryDialogMember } from '@/lib/jobs/types';
import { useUserProfile } from '@/components/user/user-profile-context';
import type { CalendarEntryDraft } from '@/components/kalender/calendar-entry-draft';
import { useManualEntryDraftReport, type ManualEntryMode } from '@/components/use-manual-entry-form-draft';
import {
  ManualEntryAssignmentFields,
  ManualEntryReasonField,
  ManualEntryTimeFields,
} from '@/components/manual-entry-form-content-fields';
import { isBeforeToday } from '@/components/manual-entry-submission';
import { useManualEntryMembers } from '@/components/use-manual-entry-form-members';
import { useManualEntrySubmit, type ManualEntrySuccess } from '@/components/use-manual-entry-form-submit';
import { useClosedTimePeriods } from '@/components/zeiterfassung/use-closed-time-periods';
import type { KeptClockEvent } from '@/lib/time-corrections/timeline';
import type { CorrectionTimelineHandle } from '@/components/zeiterfassung/time-correction-dialog-timeline-section';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { canAdminister } from '@/lib/org/can-administer';

type OrgMember = CalendarEntryDialogMember;
type JobOption = CalendarEntryDialogJobOption;

export interface ManualEntryFormContentProps {
  onSuccess?: ManualEntrySuccess | undefined;
  preselectedUserId?: string | undefined;
  preselectedDate?: Date | undefined;
  preselectedClockInTime?: string | undefined;
  preselectedClockOutTime?: string | undefined;
  prefetchedMembers?: OrgMember[] | undefined;
  prefetchedJobs?: JobOption[] | undefined;
  lockEntryMode?: boolean | undefined;
  /** The session the person's phone kept without signal: the form starts from all of it. */
  keptEvents?: readonly KeptClockEvent[] | undefined;
  onDraftChange?: ((draft: CalendarEntryDraft | null) => void) | undefined;
  /** Reports the save's pending state so the hosting dialog stays open while it runs. */
  onPendingChange?: ((pending: boolean) => void) | undefined;
}

/** The form's fields and who may fill them, seeded from the preselection. */
function useManualEntryFormState({
  preselectedUserId,
  preselectedDate,
  preselectedClockInTime,
  preselectedClockOutTime,
  keptEvents: openedEvents,
}: Pick<
  ManualEntryFormContentProps,
  | 'preselectedUserId'
  | 'preselectedDate'
  | 'preselectedClockInTime'
  | 'preselectedClockOutTime'
  | 'keptEvents'
>) {
  const { activeOrgId, activeOrg } = useOrganization();
  const { profile } = useUserProfile();

  // As the form opened: the phone's events leave while it closes.
  const [keptEvents] = useState(openedEvents);
  // A manual entry holds only a start and an end, so a kept break or change of activity needs the timeline.
  const keptTimeline = keptEvents?.some(({ action }) => action === 'switch') ?? false;
  const [chosenEntryMode, setEntryMode] = useState<ManualEntryMode>('both');
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(
    preselectedDate ?? parseIsoLocalDate(getBusinessTodayIso()),
  );
  // Times start empty: the form sends only what the person entered.
  const [clockInTime, setClockInTime] = useState(preselectedClockInTime ?? '');
  const [clockOutTime, setClockOutTime] = useState(preselectedClockOutTime ?? '');
  const [reason, setReason] = useState('');
  const isAdmin = activeOrg ? canAdminister(activeOrg.role) : false;
  // A timeline is always the caller's own, so its form offers nobody else.
  const isAdminOrManager = activeOrg && !keptTimeline ? canDoOfficeWork(activeOrg.role) : false;
  const currentUserId = profile?.id || null;
  const [selectedUserId, setSelectedUserId] = useState(
    preselectedUserId || (isAdminOrManager ? '' : currentUserId || ''),
  );
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  // An employee's time of an earlier day needs a reason for the approver and
  // goes in as start and end (manual-entry-past-day.ts); the office keeps
  // entering earlier days directly.
  const isEarlierDay = isBeforeToday(selectedDate);
  const needsReason = keptTimeline || (activeOrg?.role === 'employee' && isEarlierDay);
  const entryMode: ManualEntryMode = needsReason ? 'both' : chosenEntryMode;
  // An earlier day's timeline names a job per activity.
  const canAssignJob = !needsReason && (entryMode === 'clock_in' || entryMode === 'both');

  function changeEntryMode(mode: ManualEntryMode) {
    setEntryMode(mode);
    // An entry without a clock-in cannot carry a job, so a job chosen before the mode change is dropped.
    if (mode !== 'clock_in' && mode !== 'both') setSelectedJobId('');
  }

  return {
    activeOrgId,
    activeOrg,
    isAdmin,
    isAdminOrManager,
    currentUserId,
    entryMode,
    changeEntryMode,
    selectedDate,
    setSelectedDate,
    clockInTime,
    setClockInTime,
    clockOutTime,
    setClockOutTime,
    selectedUserId,
    setSelectedUserId,
    selectedJobId,
    setSelectedJobId,
    canAssignJob,
    reason,
    setReason,
    needsReason,
    isEarlierDay,
    keptEvents,
  };
}

/** The form state, its save, the member and job options and the draft it reports to the calendar. */
function useManualEntryForm({
  onSuccess,
  preselectedUserId,
  preselectedDate,
  preselectedClockInTime,
  preselectedClockOutTime,
  prefetchedMembers,
  prefetchedJobs,
  keptEvents,
  onDraftChange,
  onPendingChange,
}: Omit<ManualEntryFormContentProps, 'lockEntryMode'>) {
  const form = useManualEntryFormState({
    preselectedUserId,
    preselectedDate,
    preselectedClockInTime,
    preselectedClockOutTime,
    keptEvents,
  });
  const closedPeriods = useClosedTimePeriods(form.activeOrgId);
  // The earlier day's timeline section, once loaded, and the span it reports for the calendar draft.
  const timelineRef = useRef<CorrectionTimelineHandle | null>(null);
  const [timelineSpan, setTimelineSpan] = useState({ start: '', end: '' });
  const reportTimelineSpan = useCallback((start: string, end: string) => setTimelineSpan({ start, end }), []);

  const submit = useManualEntrySubmit({
    activeOrgId: form.activeOrgId,
    isAdmin: form.isAdmin,
    isAdminOrManager: form.isAdminOrManager,
    currentUserId: form.currentUserId,
    entryMode: form.entryMode,
    selectedDate: form.selectedDate,
    clockInTime: form.clockInTime,
    clockOutTime: form.clockOutTime,
    selectedUserId: form.selectedUserId,
    canAssignJob: form.canAssignJob,
    selectedJobId: form.selectedJobId,
    needsReason: form.needsReason,
    reason: form.reason,
    closedPeriods,
    keptEvents: form.keptEvents,
    timelineRef,
    onSuccess,
  });
  useReportPending(submit.isPending, onPendingChange);
  const members = useManualEntryMembers({
    isAdminOrManager: form.isAdminOrManager,
    activeOrgId: form.activeOrgId,
    prefetchedMembers,
  });

  useManualEntryDraftReport({
    onDraftChange,
    isAdminOrManager: form.isAdminOrManager,
    selectedUserId: form.selectedUserId,
    currentUserId: form.currentUserId,
    entryMode: form.entryMode,
    selectedDate: form.selectedDate,
    // An earlier day's draft spans its timeline.
    clockInTime: form.needsReason ? timelineSpan.start : form.clockInTime,
    clockOutTime: form.needsReason ? timelineSpan.end : form.clockOutTime,
  });

  const jobSearch = useJobEntityOptions(
    { kind: 'jobs', purpose: 'manual-entry' },
    form.selectedJobId ? [form.selectedJobId] : [],
    (prefetchedJobs ?? []).map((job) => ({
      value: job.id,
      label: job.title,
      description: job.jobNumber ?? undefined,
    })),
  );
  const isOwnBueroEntry = form.activeOrg?.role === 'buero' && form.selectedUserId === form.currentUserId;
  const timeline = {
    ref: timelineRef,
    reportSpan: reportTimelineSpan,
    initialTimes:
      preselectedClockInTime && preselectedClockOutTime
        ? { start: preselectedClockInTime, end: preselectedClockOutTime }
        : undefined,
    closedPeriods,
  };
  return { ...form, ...submit, ...members, jobSearch, isOwnBueroEntry, timeline };
}

/** Own time that waits for an approver: its timeline and the reason the approver reads. */
function OwnTimelineFields({ form }: { form: ReturnType<typeof useManualEntryForm> }) {
  if (!form.activeOrgId) return null;
  return (
    <>
      <CorrectionTimelineSection
        handleRef={form.timeline.ref}
        organizationId={form.activeOrgId}
        dateIso={form.selectedDate ? toLocalDateString(form.selectedDate) : null}
        enabled
        initialTimes={form.timeline.initialTimes}
        keptEvents={form.keptEvents}
        showErrors={form.showTimelineErrors}
        closedPeriods={form.timeline.closedPeriods}
        onSpanChange={form.timeline.reportSpan}
      />
      <ManualEntryReasonField
        reason={form.reason}
        setReason={form.setReason}
        error={form.fieldErrors.reason}
        isEarlierDay={form.isEarlierDay}
      />
    </>
  );
}

export function ManualEntryFormContent({
  onSuccess,
  preselectedUserId,
  preselectedDate,
  preselectedClockInTime,
  preselectedClockOutTime,
  prefetchedMembers,
  prefetchedJobs,
  lockEntryMode,
  keptEvents,
  onDraftChange,
  onPendingChange,
}: ManualEntryFormContentProps) {
  const form = useManualEntryForm({
    onSuccess,
    preselectedUserId,
    preselectedDate,
    preselectedClockInTime,
    preselectedClockOutTime,
    prefetchedMembers,
    prefetchedJobs,
    keptEvents,
    onDraftChange,
    onPendingChange,
  });

  if (!form.activeOrgId || !form.activeOrg) return null;

  return (
    <form onSubmit={form.handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <DialogBody className="space-y-4 py-4">
        {form.membersFailure && <SectionError failure={form.membersFailure} />}
        <ManualEntryAssignmentFields
          lockEntryMode={lockEntryMode || form.needsReason}
          entryMode={form.entryMode}
          setEntryMode={form.changeEntryMode}
          isAdminOrManager={form.isAdminOrManager}
          memberError={form.fieldErrors.member}
          memberOptions={form.memberOptions}
          selectedUserId={form.selectedUserId}
          setSelectedUserId={form.setSelectedUserId}
          isLoadingMembers={form.isLoadingMembers}
          canAssignJob={form.canAssignJob}
          jobSearch={form.jobSearch}
          selectedJobId={form.selectedJobId}
          setSelectedJobId={form.setSelectedJobId}
          isPending={form.isPending}
        />

        <ManualEntryTimeFields
          dateOnly={form.needsReason}
          entryMode={form.entryMode}
          fieldErrors={form.fieldErrors}
          selectedDate={form.selectedDate}
          setSelectedDate={form.setSelectedDate}
          clockInTime={form.clockInTime}
          setClockInTime={form.setClockInTime}
          clockOutTime={form.clockOutTime}
          setClockOutTime={form.setClockOutTime}
        />

        {form.needsReason ? <OwnTimelineFields form={form} /> : null}

        <ErrorText>{form.error}</ErrorText>

        {form.isOwnBueroEntry ? (
          <p className="rounded-md border bg-panel px-3 py-2 text-sm text-muted-foreground">
            Eigene Nachträge werden zur Freigabe eingereicht. Du kannst sie nicht selbst freigeben.
          </p>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button type="submit" pending={form.isPending}>
          {form.isPending ? 'Speichern…' : 'Speichern'}
        </Button>
      </DialogFooter>
    </form>
  );
}
