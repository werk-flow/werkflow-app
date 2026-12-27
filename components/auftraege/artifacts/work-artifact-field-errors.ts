import { MEASUREMENT_LINE_MESSAGES, workArtifactRuleMessage } from '@werkflow/copy/work-artifacts';
import { earlyDateError } from '@/lib/ui/date-segments';
import { parseIsoLocalDate } from '@/lib/utils';
import {
  workArtifactFieldIssues,
  type WorkArtifactFieldIssue,
  type WorkArtifactRuleField,
} from '@/lib/work-artifacts/field-rules';
import type { WorkArtifactKind } from '@/lib/work-artifacts/types';
import { contentForKind, type WorkArtifactContentDraft } from './work-artifact-content';

/** The control each field marks and focuses (`Field htmlFor`), in the form's visual order. */
export const WORK_ARTIFACT_CONTROL_IDS = {
  title: 'artifact-title',
  capturedAt: 'artifact-captured-date',
  workDate: 'artifact-work-date',
  progress: 'artifact-progress',
  visitStartedAt: 'artifact-visit-start-date',
  visitEndedAt: 'artifact-visit-end-date',
  performedWork: 'artifact-performed-work',
  nextVisitAt: 'artifact-next-visit-date',
  measurementDate: 'artifact-measurement-date',
  measurementLocation: 'artifact-measurement-location',
  measurementLines: 'artifact-measurement-add-line',
  defectDescription: 'artifact-defect-description',
  defectLocation: 'artifact-defect-location',
  defectSeverity: 'artifact-defect-severity',
  dueDate: 'artifact-due-date',
  changeDescription: 'artifact-change-description',
  changeReason: 'artifact-change-reason',
  requestedByContext: 'artifact-requested-by',
  authorizedBy: 'artifact-authorized-by',
  authorizationChannel: 'artifact-authorization-channel',
  authorizedOn: 'artifact-authorized-on',
} as const satisfies Record<WorkArtifactRuleField | 'capturedAt' | 'nextVisitAt' | 'dueDate', string>;

/** The dates each kind's fields show; a date typed for another kind has no field to correct it in. */
const KIND_DATES = {
  site_diary: ['workDate'],
  work_report: ['visitStartedAt', 'visitEndedAt', 'nextVisitAt'],
  measurement: ['measurementDate'],
  defect: ['dueDate'],
  change_work: ['authorizedOn'],
} as const satisfies Record<WorkArtifactKind, readonly (keyof WorkArtifactContentDraft)[]>;

export const measurementLineDescriptionId = (line: number): string =>
  `artifact-measurement-description-${line}`;

export const measurementLineQuantityId = (line: number): string => `artifact-measurement-quantity-${line}`;

/** Messages by control id. */
export type WorkArtifactFieldErrors = Record<string, string | undefined>;

/** The rule issues as the form's error map, keyed by control id in visual order; measurement lines come last. */
export function workArtifactFieldErrors(issues: readonly WorkArtifactFieldIssue[]): WorkArtifactFieldErrors {
  // Every control holds its place from the start, so the first message is the first on the screen.
  const errors: WorkArtifactFieldErrors = Object.fromEntries(
    Object.values(WORK_ARTIFACT_CONTROL_IDS).map((id) => [id, undefined]),
  );
  for (const issue of issues) {
    if (issue.field === 'measurementLineDescription')
      errors[measurementLineDescriptionId(issue.line)] = MEASUREMENT_LINE_MESSAGES[issue.field];
    else if (issue.field === 'measurementLineQuantity')
      errors[measurementLineQuantityId(issue.line)] = MEASUREMENT_LINE_MESSAGES[issue.field];
    else errors[WORK_ARTIFACT_CONTROL_IDS[issue.field]] = workArtifactRuleMessage(issue);
  }
  return errors;
}

export type WorkArtifactDraft = {
  kind: WorkArtifactKind;
  title: string;
  capturedAt: string;
  content: WorkArtifactContentDraft;
};

/**
 * What keeps a draft from being saved or submitted: the save schema's own field rules, and each date before
 * 1900. „Als Entwurf speichern“ and the draft on the device save without the form's submit, where a date
 * field refuses such a year by itself.
 */
export function workArtifactDraftErrors(
  { kind, title, capturedAt, content }: WorkArtifactDraft,
  submit: boolean,
): WorkArtifactFieldErrors {
  const errors = workArtifactFieldErrors(
    workArtifactFieldIssues({ kind, title, submit, content: contentForKind(kind, content) }),
  );
  const dates = { ...content, capturedAt };
  for (const field of ['capturedAt', ...KIND_DATES[kind]] as const) {
    const error = earlyDateError(parseIsoLocalDate((dates[field] ?? '').slice(0, 10)));
    if (error) errors[WORK_ARTIFACT_CONTROL_IDS[field]] = error;
  }
  return errors;
}
