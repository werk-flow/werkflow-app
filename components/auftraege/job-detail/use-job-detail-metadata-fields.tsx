'use client';

import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { jobStatusPill } from '@/components/auftraege/job-status';
import { StatusPill } from '@/components/ui/badge';
import { useCallback, type ReactNode } from 'react';
import { TextLink } from '@/components/ui/text-link';
import { MetadataSaveError, type MetadataField } from '@/components/shared/metadata-section';
import { updateJob } from '@/lib/jobs/actions';
import { CHANGED_MEANWHILE } from '@werkflow/copy/action-messages';
import { formatSiteAddress } from '@/lib/clients/types';
import {
  calculatePlannedWorkingMinutes,
  formatMinutesAsHoursInput,
  parseHoursInputToMinutes,
} from '@/lib/jobs/planned-working';
import { type JobWithDetails, JOB_PRIORITY_LABELS, normalizeJobPlannedTime } from '@/lib/jobs/types';
import { jobFormEditsSchedule } from '@/lib/jobs/visit-schedule';
import { Constants } from '@werkflow/database-types';
import { constrainedValue } from '@/lib/validation/constrained-value';
import type { AssignmentApproval } from '@/lib/qualifications/types';
import { useQualificationWarningConfirmation } from '../shared/qualification-warning-dialog-lazy';
import { isPlanningWarning } from '../forms/planning-warning-result';
import { usePlanningApprovalRetry } from '../forms/use-planning-approval-retry';
import { formatDurationOrDash, formatPlannedTime } from './job-detail-format';
import { formatGermanDate, formatBerlinDateTime } from '@/lib/utils';

type JobDetailFieldContext = {
  liveJob: JobWithDetails;
  displayTitle: string;
  isAdminOrManager: boolean;
  record?: boolean;
  /** False on a job with several visits: its schedule is planned on the Plantafel. */
  scheduleEditable: boolean;
  applyLiveJobPatch: (updatedJob: Partial<JobWithDetails>) => void;
  updateJobWithApprovals: (input: Parameters<typeof updateJob>[1]) => ReturnType<typeof updateJob>;
};

/** A refused inline save: the section names a colleague's change, any other failure gets its general sentence. */
function jobSaveError(error: string, message: string): Error {
  return error === 'job_changed' ? new MetadataSaveError(CHANGED_MEANWHILE) : new Error(message);
}

/** Every save of a job field names the value its editor opened with. */
function savedAsOpened(field: MetadataField): MetadataField {
  if (!field.editableConfig) return field;
  return { ...field, editableConfig: { ...field.editableConfig, savesAsOpened: true } };
}

/** The job number and, when set, the number in the previous system; both change in the edit dialog. */
function buildJobDetailNumberFields(liveJob: JobWithDetails): MetadataField[] {
  return [
    {
      label: 'Auftragsnummer',
      shortLabel: 'Auftragsnr.',
      value: <span className="tabular-nums text-xs">{liveJob.jobNumber}</span>,
    },
    ...(liveJob.sourceNumber
      ? [
          {
            label: 'Nummer im Altsystem',
            shortLabel: 'Alte Nr.',
            value: <span className="tabular-nums text-xs">{liveJob.sourceNumber}</span>,
          },
        ]
      : []),
  ];
}

function buildJobDetailIdentityFields({
  record,
  liveJob,
  isAdminOrManager,
  applyLiveJobPatch,
}: JobDetailFieldContext): MetadataField[] {
  return [
    {
      label: 'Titel',
      value: liveJob.title,
      editableConfig: isAdminOrManager
        ? {
            type: 'text',
            currentValue: liveJob.title,
            onSave: async (v) => {
              const result = await updateJob(liveJob.id, { title: v, expected: { title: liveJob.title } });
              if (!result.success) {
                throw jobSaveError(result.error, 'Failed to update title');
              }
              applyLiveJobPatch(result.job);
            },
          }
        : undefined,
    },
    {
      label: 'Beschreibung',
      value: liveJob.description || <span className="text-muted-foreground">Keine Beschreibung</span>,
      editableConfig: isAdminOrManager
        ? {
            type: 'textarea',
            currentValue: liveJob.description ?? '',
            onSave: async (v) => {
              const result = await updateJob(liveJob.id, {
                description: v,
                expected: { description: liveJob.description },
              });
              if (!result.success) {
                throw jobSaveError(result.error, 'Failed to update description');
              }
              applyLiveJobPatch(result.job);
            },
            placeholder: 'Beschreibung hinzufügen…',
            nullable: true,
          }
        : undefined,
    },
    ...(record ? [] : [{ label: 'Status', value: <StatusPill {...jobStatusPill(liveJob)} /> }]),
    {
      label: 'Priorität',
      value: jobPriorityMark(liveJob.priority),
      editableConfig: isAdminOrManager
        ? {
            type: 'select',
            currentValue: liveJob.priority,
            onSave: async (v) => {
              const result = await updateJob(liveJob.id, {
                priority: constrainedValue(Constants.public.Enums.job_priority, v, 'job priority'),
                expected: { priority: liveJob.priority },
              });
              if (!result.success) {
                throw jobSaveError(result.error, 'Failed to update priority');
              }
              applyLiveJobPatch(result.job);
            },
            options: Object.entries(JOB_PRIORITY_LABELS).map(([value, label]) => ({ value, label })),
          }
        : undefined,
    },
  ];
}

/** What removing a job's planned date keeps, in the confirmation before the save. */
function RemoveDateDescription({
  jobNumber,
  displayTitle,
}: {
  jobNumber: string | null;
  displayTitle: string;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <p>
        Wenn du das geplante Datum von{' '}
        <span className="font-medium text-foreground">
          {jobNumber ? `${jobNumber} – ` : ''}
          {displayTitle}
        </span>{' '}
        entfernst, bleibt der Arbeitsstand unverändert.
      </p>
      <p className="font-medium text-muted-foreground">
        Parkplatz, Uhrzeit, Dauer und zugewiesene Mitarbeiter bleiben ebenfalls unverändert.
      </p>
    </div>
  );
}

/** The date of a job with several visits: they are planned on the Plantafel, not in the job's fields. */
function SeveralVisitsDate({ plannedDate }: { plannedDate: string | null }): React.JSX.Element {
  return (
    <span>
      Mehrere Termine ·{' '}
      <TextLink href={plannedDate ? `/kalender?date=${plannedDate}` : '/kalender'}>
        In der Plantafel planen
      </TextLink>
    </span>
  );
}

/** Planned date and time; both are edited here only on a job with one visit. */
function buildJobDetailScheduleFields({
  liveJob,
  displayTitle,
  isAdminOrManager,
  scheduleEditable,
  applyLiveJobPatch,
  updateJobWithApprovals,
}: JobDetailFieldContext): MetadataField[] {
  const editsSchedule = isAdminOrManager && scheduleEditable;
  return [
    {
      label: 'Geplantes Datum',
      shortLabel: 'Datum',
      value: scheduleEditable ? (
        formatGermanDate(liveJob.plannedDate, { empty: '—' })
      ) : (
        <SeveralVisitsDate plannedDate={liveJob.plannedDate} />
      ),
      editableConfig: editsSchedule
        ? {
            type: 'date',
            currentValue: liveJob.plannedDate ?? '',
            confirmBeforeSave: {
              shouldConfirm: (newValue, currentValue) =>
                currentValue.trim().length > 0 && newValue.trim().length === 0,
              title: 'Datum entfernen?',
              description: (
                <RemoveDateDescription jobNumber={liveJob.jobNumber} displayTitle={displayTitle} />
              ),
              confirmLabel: 'Datum entfernen',
              loadingLabel: 'Wird gespeichert…',
            },
            onSave: async (v) => {
              const result = await updateJobWithApprovals({
                plannedDate: v || null,
                expected: { plannedDate: liveJob.plannedDate },
              });
              // Taken back in the planning dialog: the job keeps its date.
              if (isPlanningWarning(result)) return;
              if (!result.success) {
                throw jobSaveError(result.error, 'Failed to update planned date');
              }
              applyLiveJobPatch(result.job);
            },
            nullable: true,
          }
        : undefined,
    },
    {
      label: 'Geplante Uhrzeit',
      shortLabel: 'Uhrzeit',
      value: formatPlannedTime(liveJob.plannedTime),
      editableConfig: editsSchedule
        ? {
            type: 'time',
            currentValue: normalizeJobPlannedTime(liveJob.plannedTime) ?? '',
            onSave: async (v) => {
              const result = await updateJobWithApprovals({
                plannedTime: v || null,
                expected: { plannedTime: normalizeJobPlannedTime(liveJob.plannedTime) },
              });
              // Taken back in the planning dialog: the job keeps its time.
              if (isPlanningWarning(result)) return;
              if (!result.success) {
                throw jobSaveError(result.error, 'Failed to update planned time');
              }
              applyLiveJobPatch(result.job);
            },
            placeholder: 'z.B. 08:00',
            nullable: true,
          }
        : undefined,
    },
  ];
}

/** A new duration fills the planned effort for the team; an effort that stays the same is not part of the edit. */
function durationEdit(job: JobWithDetails, value: string): Parameters<typeof updateJob>[1] {
  const estimatedDurationMinutes = parseHoursInputToMinutes(value);
  const plannedWorkingMinutes = calculatePlannedWorkingMinutes(
    estimatedDurationMinutes,
    job.assignments.length,
  );
  const expected = { estimatedDurationMinutes: job.estimatedDurationMinutes };
  if (plannedWorkingMinutes === job.plannedWorkingMinutes) return { estimatedDurationMinutes, expected };
  return {
    estimatedDurationMinutes,
    plannedWorkingMinutes,
    expected: { ...expected, plannedWorkingMinutes: job.plannedWorkingMinutes },
  };
}

/** Estimated duration, planned effort and location. */
function buildJobDetailEffortFields({
  liveJob,
  isAdminOrManager,
  scheduleEditable,
  applyLiveJobPatch,
  updateJobWithApprovals,
}: JobDetailFieldContext): MetadataField[] {
  const editsSchedule = isAdminOrManager && scheduleEditable;
  return [
    {
      label: 'Geschätzte Dauer',
      shortLabel: 'Dauer',
      value: formatDurationOrDash(liveJob.estimatedDurationMinutes),
      editableConfig: editsSchedule
        ? {
            type: 'duration',
            currentValue: formatMinutesAsHoursInput(liveJob.estimatedDurationMinutes),
            onSave: async (v) => {
              const result = await updateJobWithApprovals(durationEdit(liveJob, v));
              // Taken back in the planning dialog: the job keeps its duration.
              if (isPlanningWarning(result)) return;
              if (!result.success) throw jobSaveError(result.error, 'Failed to update estimated duration');
              applyLiveJobPatch(result.job);
            },
            placeholder: 'z.B. 2.5',
            nullable: true,
          }
        : undefined,
    },
    {
      label: 'Geplanter Arbeitsaufwand',
      shortLabel: 'Aufwand',
      value: formatDurationOrDash(liveJob.plannedWorkingMinutes),
      editableConfig: isAdminOrManager
        ? {
            type: 'duration',
            currentValue: formatMinutesAsHoursInput(liveJob.plannedWorkingMinutes),
            onSave: async (v) => {
              const result = await updateJob(liveJob.id, {
                plannedWorkingMinutes: parseHoursInputToMinutes(v),
                expected: { plannedWorkingMinutes: liveJob.plannedWorkingMinutes },
              });
              if (!result.success) {
                throw jobSaveError(result.error, 'Failed to update planned effort');
              }
              applyLiveJobPatch(result.job);
            },
            placeholder: 'z.B. 5',
            nullable: true,
          }
        : undefined,
    },
    {
      label: 'Ort',
      value: liveJob.location || '—',
      editableConfig: isAdminOrManager
        ? {
            type: 'text',
            currentValue: liveJob.location ?? '',
            onSave: async (v) => {
              const result = await updateJob(liveJob.id, {
                location: v,
                expected: { location: liveJob.location },
              });
              if (!result.success) {
                throw jobSaveError(result.error, 'Failed to update location');
              }
              applyLiveJobPatch(result.job);
            },
            placeholder: 'Adresse oder Ort',
            nullable: true,
          }
        : undefined,
    },
  ];
}

function buildJobDetailPlanningFields(context: JobDetailFieldContext): MetadataField[] {
  return [...buildJobDetailScheduleFields(context), ...buildJobDetailEffortFields(context)];
}

// Site and contact come from the server-loaded job: an inline save returns the job row without them.
function buildJobDetailSiteFields(
  job: JobWithDetails,
  liveJob: JobWithDetails,
  record = false,
): MetadataField[] {
  return [
    ...(!record && job.site
      ? [
          {
            label: 'Einsatzort',
            value: (
              <span className="flex flex-col gap-0.5">
                <span>{job.site.name}</span>
                {formatSiteAddress(job.site) && (
                  <span className="text-xs text-muted-foreground">{formatSiteAddress(job.site)}</span>
                )}
                {job.site.accessNotes && (
                  <span className="text-xs text-muted-foreground">Zugang: {job.site.accessNotes}</span>
                )}
              </span>
            ),
          },
        ]
      : []),
    ...(!record && job.contact
      ? [
          {
            label: 'Ansprechpartner',
            value: (
              <span className="flex flex-col gap-0.5">
                <span>
                  {job.contact.name}
                  {job.contact.role ? ` (${job.contact.role})` : ''}
                </span>
                {job.contact.phone && (
                  <a
                    href={`tel:${job.contact.phone.replace(/(?!^\+)[^\d]/g, '')}`}
                    className="text-xs text-primary-text hover:underline"
                  >
                    {job.contact.phone}
                  </a>
                )}
              </span>
            ),
          },
        ]
      : []),
    ...(liveJob.actualCompletionDate
      ? [
          {
            label: 'Abschlussdatum',
            shortLabel: 'Abschluss',
            value: formatGermanDate(liveJob.actualCompletionDate, { empty: '—' }),
          },
        ]
      : []),
    {
      label: 'Erstellt am',
      value: formatBerlinDateTime(liveJob.createdAt),
    },
  ];
}

type JobDetailMetadataFieldsInput = Omit<
  JobDetailFieldContext,
  'updateJobWithApprovals' | 'scheduleEditable'
> & {
  job: JobWithDetails;
};

/** The inline-editable "Details" fields of a job and the qualification and planning warnings their saves can raise. */
export function useJobDetailMetadataFields({
  record = false,
  job,
  liveJob,
  displayTitle,
  isAdminOrManager,
  applyLiveJobPatch,
}: JobDetailMetadataFieldsInput): {
  metadataFields: MetadataField[];
  inlineEditWarningDialog: ReactNode;
} {
  const { requestApproval: requestInlineEditApproval, warningDialog: qualificationWarningDialog } =
    useQualificationWarningConfirmation();
  const { retryWithPlanningApproval, planningWarningDialog } = usePlanningApprovalRetry();

  // A schedule edit moves the job's visit: a qualification gap and a planning
  // conflict each need their confirmation before the edit saves.
  const updateJobWithApprovals = useCallback(
    async (input: Parameters<typeof updateJob>[1]) => {
      const save = (assignmentApproval: AssignmentApproval | null) =>
        retryWithPlanningApproval((planningApproval) =>
          updateJob(liveJob.id, { ...input, assignmentApproval, planningApproval }),
        );
      const result = await save(null);
      if (
        !result.success &&
        (result.error === 'qualification_warning' || result.error === 'stale_evaluation') &&
        'evaluation' in result
      ) {
        const approval = await requestInlineEditApproval(result.evaluation);
        if (approval) return save(approval);
      }
      return result;
    },
    [liveJob.id, requestInlineEditApproval, retryWithPlanningApproval],
  );
  const inlineEditWarningDialog = (
    <>
      {qualificationWarningDialog}
      {planningWarningDialog}
    </>
  );

  const fieldContext: JobDetailFieldContext = {
    record,
    liveJob,
    displayTitle,
    isAdminOrManager,
    scheduleEditable: jobFormEditsSchedule(job.scheduledVisitCount ?? 0),
    applyLiveJobPatch,
    updateJobWithApprovals,
  };
  const metadataFields: MetadataField[] = [
    ...buildJobDetailNumberFields(liveJob),
    ...buildJobDetailIdentityFields(fieldContext),
    ...buildJobDetailPlanningFields(fieldContext),
    ...buildJobDetailSiteFields(job, liveJob, record),
  ].map(savedAsOpened);

  return { metadataFields, inlineEditWarningDialog };
}
