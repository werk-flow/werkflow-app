import { MEASUREMENT_LINE_MESSAGES, workArtifactRuleMessage } from '@werkflow/copy/work-artifacts';
import type { WorkArtifactFieldIssue, WorkArtifactRuleField } from '@/lib/work-artifacts/field-rules';

/** The control each rule field marks and focuses (`Field htmlFor`), in the form's visual order. */
export const WORK_ARTIFACT_CONTROL_IDS = {
  title: 'artifact-title',
  workDate: 'artifact-work-date',
  progress: 'artifact-progress',
  visitStartedAt: 'artifact-visit-start-date',
  visitEndedAt: 'artifact-visit-end-date',
  performedWork: 'artifact-performed-work',
  measurementDate: 'artifact-measurement-date',
  measurementLocation: 'artifact-measurement-location',
  measurementLines: 'artifact-measurement-add-line',
  defectDescription: 'artifact-defect-description',
  defectLocation: 'artifact-defect-location',
  defectSeverity: 'artifact-defect-severity',
  changeDescription: 'artifact-change-description',
  changeReason: 'artifact-change-reason',
  requestedByContext: 'artifact-requested-by',
  authorizedBy: 'artifact-authorized-by',
  authorizationChannel: 'artifact-authorization-channel',
  authorizedOn: 'artifact-authorized-on',
} as const satisfies Record<WorkArtifactRuleField, string>;

export const measurementLineDescriptionId = (line: number): string =>
  `artifact-measurement-description-${line}`;

export const measurementLineQuantityId = (line: number): string => `artifact-measurement-quantity-${line}`;

/** The rule issues as the form's error map: keyed by control id, in visual order; measurement lines come last. */
export function workArtifactFieldErrors(issues: readonly WorkArtifactFieldIssue[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    if (issue.field === 'measurementLineDescription' || issue.field === 'measurementLineQuantity') continue;
    errors[WORK_ARTIFACT_CONTROL_IDS[issue.field]] = workArtifactRuleMessage(issue);
  }
  const ordered: Record<string, string> = {};
  for (const id of Object.values(WORK_ARTIFACT_CONTROL_IDS)) {
    const message = errors[id];
    if (message) ordered[id] = message;
  }
  for (const issue of issues) {
    if (issue.field === 'measurementLineDescription')
      ordered[measurementLineDescriptionId(issue.line)] = MEASUREMENT_LINE_MESSAGES[issue.field];
    if (issue.field === 'measurementLineQuantity')
      ordered[measurementLineQuantityId(issue.line)] = MEASUREMENT_LINE_MESSAGES[issue.field];
  }
  return ordered;
}
