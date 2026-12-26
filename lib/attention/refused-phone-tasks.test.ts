import { describe, expect, test } from 'bun:test';
import type { z } from '@/lib/zod';
import { deriveRefusedPhoneTasks, refusedPhoneSetSchema } from './refused-phone-tasks';

type RefusedRow = z.input<typeof refusedPhoneSetSchema>['field_sync_refusals'][number];

const JOB_ID = '8e000000-0000-4000-8000-000000000101';
const PROJECT_ID = '8e000000-0000-4000-8000-000000000102';

/** The task of one record: a Stempelzeit that arrived a day late, captured at 23:30 on 9 November in Berlin. */
function taskOf(row: Partial<RefusedRow>) {
  const office = refusedPhoneSetSchema.parse({
    field_sync_refusals: [
      {
        id: '8e000000-0000-4000-8000-000000000001',
        kind: 'time.transition',
        code: 'correction_required',
        captured_at: '2026-11-09T22:30:00+00:00',
        first_name: 'Mara',
        last_name: 'Monteurin',
        job_id: null,
        job_number: null,
        job_title: null,
        project_id: null,
        project_number: null,
        decides_corrections: true,
        correction_status: null,
        ...row,
      },
    ],
  });
  const [task] = deriveRefusedPhoneTasks({ office });
  if (task?.sourceType !== 'field_sync_refusal') throw new Error('The record made no task.');
  return task;
}

const hrefsOf = (row: Partial<RefusedRow>) => taskOf(row).links.map((link) => link.href);

const APPROVALS = '/zeiterfassung?tab=approvals';
const HISTORY = '/zeiterfassung?tab=history';
/** The captured day in Berlin, not in UTC. */
const DAY = '/kalender?date=2026-11-09';

describe('deriveRefusedPhoneTasks', () => {
  test('nobody without the office sets gets a task', () => {
    expect(deriveRefusedPhoneTasks({ office: null })).toEqual([]);
  });

  test('a task names the person, the work, the reason and the job', () => {
    expect(taskOf({ job_id: JOB_ID, job_number: 'A-7', job_title: 'Heizung warten' })).toMatchObject({
      personName: 'Mara Monteurin',
      workName: 'Stempelzeit',
      reason: 'Die Zeit kam mehr als 24 Stunden nach dem Stempeln an. Dafür ist eine Zeitkorrektur nötig.',
      jobNumber: 'A-7',
      jobTitle: 'Heizung warten',
    });
  });

  test('one matching correction is named; none or several lead to the list', () => {
    expect(taskOf({ correction_status: 'submitted' }).links[0]).toEqual({
      label: 'Zur Zeitkorrektur',
      href: APPROVALS,
    });
    expect(taskOf({ correction_status: null }).links[0]).toEqual({
      label: 'Zu den Zeitkorrekturen',
      href: APPROVALS,
    });
  });

  test('a decided correction, or one that somebody else decides, opens in the Verlauf', () => {
    expect(hrefsOf({ correction_status: 'approved' })).toEqual([HISTORY, DAY]);
    expect(hrefsOf({ correction_status: 'submitted', decides_corrections: false })).toEqual([HISTORY, DAY]);
    expect(hrefsOf({ correction_status: null, decides_corrections: false })).toEqual([HISTORY, DAY]);
  });

  test('a Stempelzeit offers its correction only where only a correction can still record it', () => {
    expect(hrefsOf({ code: 'outside_recording_window' })).toEqual([APPROVALS, DAY]);
    expect(hrefsOf({ code: 'version_conflict' })).toEqual([DAY]);
  });

  test('a wrong device clock names no day', () => {
    expect(hrefsOf({ code: 'device_clock_wrong' })).toEqual([]);
  });

  test('a closed month leads to the Perioden', () => {
    expect(hrefsOf({ code: 'closed_period' })).toEqual([DAY, '/zeiterfassung/perioden']);
  });

  test('work on a job leads to the job, inside its Projekt when it has one', () => {
    const booking = { kind: 'material.booking', code: 'office_changed', job_id: JOB_ID, job_number: 'A-7' };
    expect(hrefsOf(booking)).toEqual(['/auftraege/A-7']);
    expect(hrefsOf({ ...booking, project_id: PROJECT_ID, project_number: 'P-3' })).toEqual([
      '/auftraege/projekt/P-3/A-7',
    ]);
  });

  test('a kind and a code of a later release still make a readable task', () => {
    expect(taskOf({ kind: 'later.kind', code: 'later_code' })).toMatchObject({
      workName: 'Eingabe vom Handy',
      reason: 'WerkFlow konnte die Eingabe nicht übernehmen.',
      links: [],
    });
  });
});
