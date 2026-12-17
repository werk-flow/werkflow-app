import { randomUUID } from 'node:crypto';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import { shiftIsoDateByDays } from '../../../../lib/personnel/types';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { berlinInstant, type CompanySeed } from './records';

type Entry = {
  /** A job's visit, or an internal entry with its type. */
  what: string | { type: 'meeting' | 'training' | 'internal_work'; title: string; location: string };
  people: readonly string[];
  /** The week from the run's own, and the weekday from Monday, which is 0. */
  week: -1 | 0 | 1;
  weekday: number;
  /** Two wall times, or a number of whole days. */
  time: readonly [string, string] | number;
};

const visit = (
  job: string,
  people: readonly string[],
  week: Entry['week'],
  weekdays: readonly number[],
  time: Entry['time'],
): Entry[] => weekdays.map((weekday) => ({ what: job, people, week, weekday, time }));

const ROUND: Entry['what'] = { type: 'meeting', title: 'Wochenbesprechung', location: 'Besprechungsraum' };
const EVERYONE = ['karla', 'konrad', 'kim', 'aleksandra', 'mehmet', 'tobias', 'azubi'];

const ENTRIES: readonly Entry[] = [
  ...([-1, 0, 1] as const).map((week) => ({
    what: ROUND,
    people: EVERYONE,
    week,
    weekday: 0,
    time: ['06:45', '07:15'] as const,
  })),
  // Last week.
  ...visit('demontage', ['kim', 'aleksandra', 'azubi'], -1, [0], ['07:30', '16:00']),
  ...visit('waermepumpe', ['aleksandra', 'azubi'], -1, [2, 3, 4], ['07:00', '15:30']),
  ...visit('strang3', ['kim', 'mehmet'], -1, [2, 3], ['07:00', '15:30']),
  ...visit('rohinstallation', ['mehmet'], -1, [0, 1, 4], ['07:30', '14:00']),
  ...visit('oelheizung', ['tobias'], -1, [1], ['09:00', '11:00']),
  ...visit('rohrbruch', ['tobias', 'kim'], -1, [4], ['08:00', '11:00']),
  // This week.
  ...visit('waermepumpe', ['aleksandra'], 0, [0], 5),
  ...visit('waermepumpe', ['azubi'], 0, [0, 2, 3, 4], ['07:30', '15:30']),
  ...visit('strang3', ['kim', 'mehmet'], 0, [0, 1], ['07:30', '15:30']),
  ...visit('strang3', ['mehmet'], 0, [2, 4], ['07:00', '11:30']),
  ...visit('pumpe', ['kim'], 0, [2], ['08:00', '10:30']),
  ...visit('strang3', ['kim'], 0, [3, 4], ['07:00', '13:00']),
  ...visit('kita', ['mehmet'], 0, [2, 3], ['12:00', '14:00']),
  ...visit('probe', ['tobias'], 0, [1], ['07:00', '08:00']),
  ...visit('lueftung', ['tobias'], 0, [0, 1], ['09:00', '14:00']),
  ...visit('strang4', ['tobias'], 0, [2, 3], ['07:30', '15:30']),
  {
    what: { type: 'training', title: 'Schulung: Umgang mit Kältemitteln an Wärmepumpen', location: 'Büro' },
    people: ['aleksandra', 'mehmet', 'azubi'],
    week: 0,
    weekday: 3,
    time: ['16:00', '17:30'],
  },
  {
    what: { type: 'internal_work', title: 'Angebote nachfassen', location: 'Büro' },
    people: ['konrad'],
    week: 0,
    weekday: 2,
    time: ['14:00', '15:30'],
  },
  // Next week.
  ...visit('strang3', ['kim'], 1, [0, 1, 2], ['07:30', '15:30']),
  ...visit('strang4', ['mehmet', 'tobias'], 1, [0, 1, 2], ['07:30', '15:30']),
  ...visit('fertiginstallation', ['mehmet'], 1, [3], 2),
  ...visit('waermepumpe', ['aleksandra', 'azubi'], 1, [0, 2, 3], ['07:30', '15:30']),
];

/**
 * Kim's day: one visit behind them, one running and one ahead, whenever the
 * seed runs. Outside the working hours the visits stay at a plausible time.
 */
const KIMS_DAY = [
  { job: 'therme', from: -210, to: -105 },
  { job: 'backstube', from: -75, to: 60 },
  { job: 'strang3', from: 90, to: 210 },
] as const;

export async function seedCalendar(seed: CompanySeed): Promise<void> {
  for (const { what, people, week, weekday, time } of ENTRIES) {
    const date = shiftIsoDateByDays(seed.monday, week * 7 + weekday);
    // Kim's own day below replaces what the week plans for them.
    const present = date === seed.today ? people.filter((key) => key !== 'kim') : people;
    if (present.length) await plan(seed, { what, people: present, date, time });
  }
  const anchor = workingMinute();
  for (const { job, from, to } of KIMS_DAY) {
    const time = [clock(anchor + from), clock(anchor + to)] as const;
    await dispatch(seed, job, await plan(seed, { what: job, people: ['kim'], date: seed.today, time }));
  }
}

/** Plans one entry as the office does, through the function that also puts the date on the job. */
async function plan(
  seed: CompanySeed,
  { what, people, date, time }: Pick<Entry, 'what' | 'people' | 'time'> & { date: string },
): Promise<string> {
  const { data: ids } = await seed.admin
    .rpc(
      'create_planning_entry_materialized',
      rpcArgs('create_planning_entry_materialized', {
        p_organization_id: seed.organizationId,
        p_actor_id: seed.officeId,
        p_series: null,
        p_occurrences: [
          {
            originalStartLocal: date,
            ...(typeof what === 'string'
              ? { entryKind: 'job_visit', jobId: seed.records.id('job', what) }
              : {
                  entryKind: 'internal',
                  internalType: what.type,
                  title: what.title,
                  location: what.location,
                }),
            ...(typeof time === 'number'
              ? { timeKind: 'all_day', startDate: date, endDateExclusive: shiftIsoDateByDays(date, time) }
              : {
                  timeKind: 'timed',
                  startAt: berlinInstant(date, time[0]),
                  endAt: berlinInstant(date, time[1]),
                }),
          },
        ],
        p_assignments: people.map((key) => ({
          occurrenceOriginalStartLocal: date,
          employeeRecordId: seed.records.id('employee', key),
        })),
        p_idempotency_key: randomUUID(),
        p_capacity_fingerprint: 'company',
        p_qualification_fingerprint: 'company',
      }),
    )
    .throwOnError();
  const [id] = ids;
  if (!id) throw new Error('The planning function returned no entry.');
  return id;
}

/** Now as a minute of the day, on a quarter hour and within the hours people work. */
function workingMinute(): number {
  const [hours = 0, minutes = 0] = formatBerlinLocalDateTime(new Date()).slice(11, 16).split(':').map(Number);
  return Math.min(Math.max(Math.round((hours * 60 + minutes) / 15) * 15, 10 * 60 + 30), 20 * 60);
}

function clock(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** Sends Kim the visit; they confirmed all but the last. */
async function dispatch(
  seed: CompanySeed,
  job: (typeof KIMS_DAY)[number]['job'],
  visitId: string,
): Promise<void> {
  const { data: dispatchId } = await seed.admin
    .rpc(
      'issue_planning_dispatch',
      rpcArgs('issue_planning_dispatch', {
        p_organization_id: seed.organizationId,
        p_actor_id: seed.officeId,
        p_occurrence_id: visitId,
        p_job_id: null,
        p_recipient_employee_record_ids: null,
        p_note: job === 'backstube' ? 'Frau Wiesner ist bis 15 Uhr da und lässt dich rein.' : null,
        p_readiness_snapshot: null,
        p_readiness_fingerprint: null,
        p_request_id: randomUUID(),
      }),
    )
    .throwOnError();
  if (job === 'strang3') return;
  await seed.admin
    .rpc('acknowledge_planning_dispatch', {
      p_organization_id: seed.organizationId,
      p_actor_id: seed.records.id('user', 'kim'),
      p_dispatch_id: dispatchId,
      p_expected_revision_number: 1,
    })
    .throwOnError();
}
