import type { UpdateJobInput } from '@/lib/jobs/actions';
import type { AssignmentApproval } from '@/lib/qualifications/types';
import type { OpenedJobValues } from '@/lib/jobs/action-schemas';
import { type Job, type JobPriority, normalizeJobPlannedTime, openedRelations } from '@/lib/jobs/types';
import { editedMinutes } from '@/lib/jobs/planned-working';
import { jobFormEditsSchedule, type JobVisitPlan } from '@/lib/jobs/visit-schedule';
import { toLocalDateString } from '@/lib/utils';

export type EditJobDraft = {
  jobNumber: string;
  sourceNumber: string;
  title: string;
  description: string;
  clientId: string;
  projectId: string;
  siteId: string;
  contactId: string;
  priority: JobPriority;
  plannedDate: Date | undefined;
  plannedTime: string;
  estimatedHours: string;
  plannedWorkingHours: string;
  location: string;
  selectedEmployees: string[];
  assignmentTeamSourceId: string | null;
  /** The job's visits; with several, the form shows them read-only and sends no schedule. */
  visitPlan: JobVisitPlan | null;
};

/** The job and the team as the form showed them when it opened. */
export type OpenedJob = { job: Job; userIds: string[] };

type FieldValue = string | number | string[] | null;

/** A value as its field shows it: blank counts as empty, and a team has no order. */
function comparedValue(value: FieldValue): FieldValue {
  if (Array.isArray(value)) return value.toSorted().join();
  return (typeof value === 'string' ? value.trim() : value) || null;
}

/** The fields the edit shows differently, and the value each of them opened with. */
function changedFields<
  Opened extends Record<keyof Opened, FieldValue>,
  Edited extends Record<keyof Opened, FieldValue>,
>(opened: Opened, edited: Edited): { changes: Partial<Edited>; expected: Partial<Opened> } {
  const changes: Partial<Edited> = { ...edited };
  const expected: Partial<Opened> = { ...opened };
  for (const field in opened) {
    if (comparedValue(opened[field]) !== comparedValue(edited[field])) continue;
    delete changes[field];
    delete expected[field];
  }
  return { changes, expected };
}

/**
 * The update a saved edit sends: only the fields that differ from the job as
 * the form opened, each with its opened value for the server to compare.
 */
export function buildEditJobInput(
  { job, userIds }: OpenedJob,
  draft: EditJobDraft,
  approval: AssignmentApproval | undefined,
): UpdateJobInput {
  const opened = {
    title: job.title,
    description: job.description,
    clientId: job.clientId,
    projectId: job.projectId,
    jobNumber: job.jobNumber,
    sourceNumber: job.sourceNumber ?? null,
    priority: job.priority,
    plannedDate: job.plannedDate,
    plannedTime: normalizeJobPlannedTime(job.plannedTime),
    estimatedDurationMinutes: job.estimatedDurationMinutes,
    plannedWorkingMinutes: job.plannedWorkingMinutes,
    location: job.location,
    siteId: job.siteId,
    contactId: job.contactId,
    selectedUserIds: userIds,
  } satisfies Required<OpenedJobValues>;
  // A job with several visits is planned on the Plantafel: the form sends no schedule then.
  const editsSchedule = !draft.visitPlan || jobFormEditsSchedule(draft.visitPlan.total);
  const edited = {
    title: draft.title.trim(),
    description: draft.description.trim(),
    clientId: draft.clientId === 'none' ? '' : draft.clientId,
    projectId: draft.projectId === 'none' ? '' : draft.projectId,
    // A job keeps its number: an emptied field changes nothing.
    jobNumber: draft.jobNumber.trim() || (job.jobNumber ?? ''),
    sourceNumber: draft.sourceNumber.trim(),
    priority: draft.priority,
    plannedDate: editsSchedule
      ? draft.plannedDate
        ? toLocalDateString(draft.plannedDate)
        : null
      : opened.plannedDate,
    plannedTime: editsSchedule ? draft.plannedTime || null : opened.plannedTime,
    estimatedDurationMinutes: editsSchedule
      ? editedMinutes(draft.estimatedHours, job.estimatedDurationMinutes)
      : opened.estimatedDurationMinutes,
    plannedWorkingMinutes: editedMinutes(draft.plannedWorkingHours, job.plannedWorkingMinutes),
    location: draft.location.trim(),
    siteId: draft.siteId,
    contactId: draft.contactId,
    selectedUserIds: draft.selectedEmployees,
  };

  const { changes, expected } = changedFields(opened, edited);
  const relinks = changes.projectId !== undefined || changes.clientId !== undefined;
  return {
    ...changes,
    expected: { ...expected, ...(relinks ? openedRelations(job) : {}) },
    assignmentApproval: approval ?? null,
    ...(changes.selectedUserIds ? { assignmentTeamSourceId: draft.assignmentTeamSourceId } : {}),
  };
}
