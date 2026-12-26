// The order of the Aufgaben sections and the age hint of a waiting task. Pure;
// the Aufgaben page renders what this decides. Unit-tested in task-sections.test.ts.

import type { AttentionTask } from './types';

/**
 * The Aufgaben sections, most urgent first. An overdue callback leads: the
 * promise to the customer is already broken. A change WerkFlow KI waits to
 * make follows: it expires within a day. Time-bound decisions follow: time
 * approvals (MiLoG timeliness), vacation requests, the visits an approved
 * vacation takes a planned person away from, the visits a field worker
 * reported as teilweise or nicht möglich, the phone work the server refused,
 * whose time or material is missing until someone adds it, the jobs whose last visit passed
 * unfinished, and the maintenance due or overdue without a visit. Open
 * Anfragen follow. The account deletions and a field worker's access proposal
 * follow the join requests: each waits for one decision. The Nachträge to price or
 * settle follow the Arbeitsnachweise they come from. The handover backlog comes
 * last, because it waits without a deadline.
 */
const ATTENTION_TASK_SECTION_ORDER = [
  'callback',
  'kiApproval',
  'time',
  'vacation',
  'visitReplan',
  'visitReview',
  'refusedPhoneWork',
  'overdueJob',
  'dueMaintenance',
  'request',
  'joinRequest',
  'accountDeletion',
  'siteAccess',
  'dispatchAcknowledgement',
  'dispatchChallenge',
  'parkingReview',
  'followUp',
  'dueDefect',
  'artifact',
  'extra',
  'handover',
] as const;

export type AttentionTaskSectionKey = (typeof ATTENTION_TASK_SECTION_ORDER)[number];

// Every task kind has exactly one section; a new kind without one fails to compile.
// Within a section, the kinds keep this order.
const SECTION_OF_TASK_KIND = {
  time_session_approval: 'time',
  time_change_request_approval: 'time',
  time_correction_approval: 'time',
  vacation_request_approval: 'vacation',
  planning_visit_replan: 'visitReplan',
  site_access_proposal: 'siteAccess',
  job_visit_review: 'visitReview',
  field_sync_refusal: 'refusedPhoneWork',
  job_past_last_visit: 'overdueJob',
  maintenance_due: 'dueMaintenance',
  ki_approval: 'kiApproval',
  client_request_open: 'request',
  client_request_callback_overdue: 'callback',
  organization_join_request: 'joinRequest',
  account_deletion_request: 'accountDeletion',
  dispatch_acknowledgement: 'dispatchAcknowledgement',
  dispatch_challenge_open: 'dispatchChallenge',
  work_blocker_review: 'parkingReview',
  client_follow_up: 'followUp',
  work_defect_due: 'dueDefect',
  work_artifact_review: 'artifact',
  work_artifact_correction: 'artifact',
  order_extra_open: 'extra',
  work_handover_review: 'handover',
} as const satisfies Record<AttentionTask['sourceType'], AttentionTaskSectionKey>;

export type AttentionTaskSection = { key: AttentionTaskSectionKey; tasks: AttentionTask[] };

/** The non-empty sections in urgency order; each keeps the order of its tasks. */
export function groupAttentionTasks(tasks: readonly AttentionTask[]): AttentionTaskSection[] {
  const kinds = Object.entries(SECTION_OF_TASK_KIND);
  return ATTENTION_TASK_SECTION_ORDER.flatMap((key) => {
    const sectionTasks = kinds
      .filter(([, section]) => section === key)
      .flatMap(([kind]) => tasks.filter((task) => task.sourceType === kind));
    return sectionTasks.length > 0 ? [{ key, tasks: sectionTasks }] : [];
  });
}

/**
 * The instants (epoch milliseconds) at which an open Anfrage becomes the
 * viewer's overdue callback or a WerkFlow KI approval expires. Passing one
 * writes no row, so the Aufgaben page reads its overview again then.
 */
export function taskDeadlines(tasks: readonly AttentionTask[]): number[] {
  return tasks.flatMap((task) => {
    if (task.sourceType === 'ki_approval') return [Date.parse(task.expiresAt)];
    return task.sourceType === 'client_request_open' && task.callbackDueAt !== null
      ? [Date.parse(task.callbackDueAt)]
      : [];
  });
}

/** How long an approval or an Anfrage has waited, in Berlin calendar days. */
export function formatOpenSince(days: number): string {
  if (days <= 0) return 'heute eingegangen';
  if (days === 1) return 'offen seit 1 Tag';
  return `offen seit ${days} Tagen`;
}

// Time and vacation approvals, account deletions and refused phone work carry personnel data, whose rows a start
// page never shows.
const PERSONNEL_SECTIONS: ReadonlySet<AttentionTaskSectionKey> = new Set([
  'time',
  'vacation',
  'accountDeletion',
  'refusedPhoneWork',
]);

/** Whether a section's rows carry personnel data: a start page shows at most its count. */
export function isPersonnelSection(key: AttentionTaskSectionKey): boolean {
  return PERSONNEL_SECTIONS.has(key);
}

/** The sections of the office start: the Aufgaben sections in their order, without the personnel approvals. */
export function groupOfficeStartTasks(tasks: readonly AttentionTask[]): AttentionTaskSection[] {
  return groupAttentionTasks(tasks).filter((section) => !isPersonnelSection(section.key));
}

/** The element id of a section on the Aufgaben page. */
export function attentionSectionAnchor(key: AttentionTaskSectionKey): string {
  return `aufgaben-${key}`;
}

/** Aufgaben, scrolled to the section. */
export function attentionSectionHref(key: AttentionTaskSectionKey): string {
  return `/aufgaben#${attentionSectionAnchor(key)}`;
}
