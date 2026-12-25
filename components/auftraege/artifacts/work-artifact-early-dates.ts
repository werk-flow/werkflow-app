import { earlyDateError } from '@/lib/ui/date-segments';
import { parseIsoLocalDate } from '@/lib/utils';
import type { WorkArtifactKind } from '@/lib/work-artifacts/types';
import type { WorkArtifactContentDraft } from './work-artifact-content';
import { WORK_ARTIFACT_CONTROL_IDS } from './work-artifact-field-errors';

/** The controls of the dates that no field rule names. */
export const CAPTURED_DATE_ID = 'artifact-captured-date';
export const NEXT_VISIT_DATE_ID = 'artifact-next-visit-date';
export const DUE_DATE_ID = 'artifact-due-date';

/** The dates each kind's fields show, by control id. */
const KIND_DATES: Readonly<
  Record<WorkArtifactKind, (content: WorkArtifactContentDraft) => Record<string, string | undefined>>
> = {
  site_diary: ({ workDate }) => ({ [WORK_ARTIFACT_CONTROL_IDS.workDate]: workDate }),
  work_report: ({ visitStartedAt, visitEndedAt, nextVisitAt }) => ({
    [WORK_ARTIFACT_CONTROL_IDS.visitStartedAt]: visitStartedAt,
    [WORK_ARTIFACT_CONTROL_IDS.visitEndedAt]: visitEndedAt,
    [NEXT_VISIT_DATE_ID]: nextVisitAt,
  }),
  measurement: ({ measurementDate }) => ({ [WORK_ARTIFACT_CONTROL_IDS.measurementDate]: measurementDate }),
  defect: ({ dueDate }) => ({ [DUE_DATE_ID]: dueDate }),
  change_work: ({ authorizedOn }) => ({ [WORK_ARTIFACT_CONTROL_IDS.authorizedOn]: authorizedOn }),
};

/**
 * The form's dates before 1900, by control id. „Als Entwurf speichern“ and the draft on the device save
 * without the form's submit, where a date field refuses such a year by itself.
 */
export function workArtifactEarlyDates(
  kind: WorkArtifactKind,
  capturedAt: string,
  content: WorkArtifactContentDraft,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const [id, value] of Object.entries({
    [CAPTURED_DATE_ID]: capturedAt,
    ...KIND_DATES[kind](content),
  })) {
    const error = earlyDateError(parseIsoLocalDate((value ?? '').slice(0, 10)));
    if (error) errors[id] = error;
  }
  return errors;
}
