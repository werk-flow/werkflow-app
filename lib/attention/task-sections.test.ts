import { describe, expect, test } from 'bun:test';

import {
  attentionSectionHref,
  formatOpenSince,
  groupAttentionTasks,
  groupOfficeStartTasks,
  taskDeadlines,
} from './task-sections';
import type { AttentionTask } from './types';

const href = '/auftraege/A-1';

/** One task of every kind, in the order the derivations used to emit them. */
const TASK_OF_EVERY_KIND: AttentionTask[] = [
  {
    sourceType: 'work_handover_review',
    sourceId: 'handover-1',
    targetType: 'job',
    targetLabel: 'A-1 · Bad',
    targetHref: href,
    packageState: 'missing',
    completedOn: '2026-11-02',
    stateVersion: 'job:1:0',
  },
  { sourceType: 'organization_join_request', sourceId: 'join-1', personName: 'Jo Neu', email: null },
  {
    sourceType: 'account_deletion_request',
    sourceId: 'deletion-1',
    userId: 'user-1',
    personName: 'Max Muster',
    requestedAt: '2026-11-10T08:00:00Z',
  },
  {
    sourceType: 'field_sync_refusal',
    sourceId: 'refusal-1',
    personName: 'Mara Monteurin',
    workName: 'Stempelzeit',
    reason: 'Der Monat ist bereits abgeschlossen.',
    capturedAt: '2026-11-10T06:00:00Z',
    jobNumber: null,
    jobTitle: null,
    links: [],
  },
  {
    sourceType: 'maintenance_due',
    sourceId: 'maintenance-1',
    equipmentLabel: 'Gasbrennwertkessel',
    siteName: 'Heizzentrale Lindenhof',
    dueDate: '2026-11-20',
    overdue: true,
    href: '/service/wartung?q=WPL-1',
  },
  {
    sourceType: 'job_past_last_visit',
    sourceId: 'job-overdue-1',
    jobLabel: 'A-3 · Bad',
    jobHref: '/auftraege/A-3',
    lastVisitDate: '2026-11-10',
  },
  {
    sourceType: 'job_visit_review',
    sourceId: 'visit-1',
    jobLabel: 'A-4 · Heizkörper',
    jobHref: '/auftraege/A-4',
    outcome: 'partial',
    detail: 'Zweiter Heizkörper fehlt noch',
    reporterName: 'Mara Monteurin',
    reportedAt: '2026-11-10T09:00:00.000Z',
    maintenanceHref: null,
  },
  {
    sourceType: 'site_access_proposal',
    sourceId: 'access-1',
    clientId: 'client-1',
    siteName: 'Haus Lindenstraße',
    jobNumber: 'A-1',
    proposerName: 'Max Muster',
    proposedAt: '2026-11-10T08:00:00Z',
  },
  {
    sourceType: 'planning_visit_replan',
    sourceId: 'assignment-1',
    personName: 'Max Muster',
    date: '2026-11-11',
    time: '07:30',
    visitTitle: 'Gastherme',
    jobNumber: 'A-1',
    dispatchState: 'nicht_gesendet',
  },
  {
    sourceType: 'dispatch_acknowledgement',
    sourceId: 'dispatch-1',
    jobId: 'job-1',
    jobNumber: 'A-1',
    jobTitle: 'Bad',
    revisionNumber: 1,
    startAt: null,
    startDate: '2026-11-09',
    stateVersion: 'rev-1',
  },
  {
    sourceType: 'dispatch_challenge_open',
    sourceId: 'challenge-1',
    personName: 'Max Muster',
    reason: 'Termin passt nicht',
    jobTitle: 'Bad',
    acknowledgementId: 'ack-1',
    stateVersion: 'ack-1',
  },
  {
    sourceType: 'work_blocker_review',
    sourceId: 'blocker-1',
    targetLabel: 'A-1 · Bad',
    targetHref: href,
    blockerKind: 'parking',
    nextReviewDate: '2026-11-07',
    responsibleName: null,
    stateVersion: 'blocker:1',
  },
  {
    sourceType: 'order_extra_open',
    sourceId: 'extra-1',
    title: 'Zusätzlicher Heizkörper Bad',
    priceStatus: 'unpriced',
    targetLabel: 'Heizkörper',
    targetHref: href,
  },
  {
    sourceType: 'work_artifact_correction',
    sourceId: 'artifact-2',
    artifactTitle: 'Aufmaß',
    artifactKind: 'measurement',
    revisionNumber: 2,
    targetLabel: 'A-1 · Bad',
    targetHref: href,
    stateVersion: 'correction:1',
  },
  {
    sourceType: 'work_artifact_review',
    sourceId: 'artifact-1',
    artifactTitle: 'Bautagebuch',
    artifactKind: 'site_diary',
    revisionNumber: 1,
    targetLabel: 'A-1 · Bad',
    targetHref: href,
    stateVersion: 'review:1',
  },
  {
    sourceType: 'work_defect_due',
    sourceId: 'artifact-3',
    artifactTitle: 'Mangel',
    targetLabel: 'A-1 · Bad',
    targetHref: href,
    dueDate: '2026-11-07',
    severity: 'low',
    stateVersion: 'defect:1',
  },
  {
    sourceType: 'client_follow_up',
    sourceId: 'follow-up-1',
    clientId: 'client-1',
    clientName: 'Kunde',
    title: 'Angebot nachfassen',
    dueAt: '2026-11-07T09:00:00.000Z',
    ownerName: 'Bea Büro',
    ownerUnavailable: false,
  },
  {
    sourceType: 'client_request_open',
    sourceId: 'request-1',
    requestNumber: 'AN-1',
    summary: 'Heizung fällt aus',
    status: 'offen',
    urgency: 'normal',
    receivedAt: '2026-10-01T08:00:00.000Z',
    openSinceDays: 37,
    assigneeName: null,
    assignedToMe: false,
    callbackDueAt: null,
  },
  {
    sourceType: 'client_request_callback_overdue',
    sourceId: 'request-2',
    requestNumber: 'AN-2',
    summary: 'Kein Warmwasser',
    urgency: 'notfall',
    callbackDueAt: '2026-11-07T08:00:00.000Z',
    ownerName: null,
    ownerUnavailable: false,
    assignedToMe: false,
  },
  {
    sourceType: 'vacation_request_approval',
    sourceId: 'vacation-1',
    personName: 'Max Muster',
    startDate: '2026-11-02',
    endDate: '2026-11-03',
    dayPortion: 'full',
    totalDays: 2,
    openSinceDays: 12,
  },
  {
    sourceType: 'time_correction_approval',
    sourceId: 'correction-1',
    personName: 'Max Muster',
    correctionLabel: 'Vergessene Stempelung',
    stateVersion: '1',
    openSinceDays: 3,
  },
  {
    sourceType: 'time_change_request_approval',
    sourceId: 'change-1',
    personName: 'Max Muster',
    requestType: 'edit',
    openSinceDays: 2,
  },
  {
    sourceType: 'time_session_approval',
    sourceId: 'session-1',
    personName: 'Max Muster',
    date: '2026-09-26',
    time: '10:00–11:00',
    jobTitle: null,
    openSinceDays: 42,
  },
];

describe('groupAttentionTasks', () => {
  test('overdue callbacks lead; time approvals, vacation requests, visits to replan, visits to check, refused phone work, jobs past their last visit, due maintenance and open Anfragen follow; Nachträge after the Arbeitsnachweise; handovers last', () => {
    expect(groupAttentionTasks(TASK_OF_EVERY_KIND).map((section) => section.key)).toEqual([
      'callback',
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
    ]);
  });

  test('every task lands in exactly one section, and a section keeps its kinds in order', () => {
    const sections = groupAttentionTasks(TASK_OF_EVERY_KIND);
    expect(sections.flatMap((section) => section.tasks)).toHaveLength(TASK_OF_EVERY_KIND.length);
    const sourceIdsOf = (key: string) =>
      sections.find((section) => section.key === key)?.tasks.map((task) => task.sourceId);
    expect(sourceIdsOf('time')).toEqual(['session-1', 'change-1', 'correction-1']);
    expect(sourceIdsOf('artifact')).toEqual(['artifact-1', 'artifact-2']);
  });

  test('a section without tasks is left out', () => {
    expect(groupAttentionTasks([])).toEqual([]);
  });
});

describe('groupOfficeStartTasks', () => {
  test('the office start shows every Aufgaben section in its order but the time and vacation approvals, account deletions and refused phone work', () => {
    const keys = groupOfficeStartTasks(TASK_OF_EVERY_KIND).map((section) => section.key);
    expect(keys).toEqual(
      groupAttentionTasks(TASK_OF_EVERY_KIND)
        .map((section) => section.key)
        .filter((key) => !['time', 'vacation', 'accountDeletion', 'refusedPhoneWork'].includes(key)),
    );
    expect(keys).not.toContain('time');
    expect(keys).not.toContain('vacation');
    expect(keys).not.toContain('accountDeletion');
    expect(keys).not.toContain('refusedPhoneWork');
  });

  test('each section opens Aufgaben at its own place', () => {
    expect(attentionSectionHref('overdueJob')).toBe('/aufgaben#aufgaben-overdueJob');
  });
});

describe('taskDeadlines', () => {
  const openRequest = (sourceId: string, callbackDueAt: string | null): AttentionTask => ({
    sourceType: 'client_request_open',
    sourceId,
    requestNumber: null,
    summary: 'Anfrage',
    status: 'offen',
    urgency: 'normal',
    receivedAt: '2026-11-07T07:00:00.000Z',
    openSinceDays: 0,
    assigneeName: null,
    assignedToMe: true,
    callbackDueAt,
  });

  test("each callback that would make an open Anfrage the viewer's overdue task", () => {
    expect(
      taskDeadlines([
        openRequest('later', '2026-11-07T12:00:00.000Z'),
        openRequest('sooner', '2026-11-07T10:00:00.000Z'),
        openRequest('none', null),
      ]),
    ).toEqual([Date.parse('2026-11-07T12:00:00.000Z'), Date.parse('2026-11-07T10:00:00.000Z')]);
  });

  test('no open Anfrage with a callback of the viewer sets no deadline', () => {
    expect(taskDeadlines([openRequest('none', null)])).toEqual([]);
    expect(taskDeadlines(TASK_OF_EVERY_KIND)).toEqual([]);
  });

  test('a waiting WerkFlow KI approval leaves Aufgaben when it expires, beside a later callback', () => {
    const approval: AttentionTask = {
      sourceType: 'ki_approval',
      sourceId: 'proposal-1',
      title: 'Vorschlag für das Wissen des Betriebs: Regeln',
      agentName: 'WerkFlow KI',
      href: '/einstellungen/organisation/ki-wissen',
      expiresAt: '2026-11-07T09:00:00.000Z',
    };
    expect(taskDeadlines([openRequest('later', '2026-11-07T12:00:00.000Z'), approval])).toEqual([
      Date.parse('2026-11-07T12:00:00.000Z'),
      Date.parse('2026-11-07T09:00:00.000Z'),
    ]);
  });
});

describe('formatOpenSince', () => {
  test('an approval or Anfrage says how long it has waited', () => {
    expect(formatOpenSince(0)).toBe('heute eingegangen');
    expect(formatOpenSince(1)).toBe('offen seit 1 Tag');
    expect(formatOpenSince(42)).toBe('offen seit 42 Tagen');
  });
});
