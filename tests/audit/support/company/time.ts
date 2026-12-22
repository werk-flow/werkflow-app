import { createHash, randomUUID } from 'node:crypto';
import type { Database, TablesInsert } from '@werkflow/database-types';
import {
  DEFAULT_CREDIT_RULES,
  DEFAULT_SUPPLEMENT_RULES,
  DEFAULT_WARNING_RULES,
} from '../../../../lib/time-accounts/defaults';
import { toJson } from '../../../../lib/supabase/json';
import { getHolidayName } from '../../../../lib/personnel/holidays';
import { shiftIsoDateByDays } from '../../../../lib/personnel/types';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { previousTestBusinessMonth } from '../../../../lib/testing/runner/business-date';
import { correctionFixtureArguments } from '../time-correction-fixtures';
import { seedPendingManualInterval } from '../../../golden/support/db/time-tracking';
import { berlinInstant, minutesAgo, type CompanySeed } from './records';

type Operation = Database['public']['Enums']['time_operation_kind'];

/** Who recorded time on which job over the past weeks; the office works on no job. */
const RECORDED: readonly {
  person: string;
  /** The job until two weeks ago and the one since. */
  jobs: readonly [string, string] | null;
  free: readonly number[];
}[] = [
  { person: 'karla', jobs: null, free: [2] },
  { person: 'konrad', jobs: null, free: [] },
  { person: 'kim', jobs: ['demontage', 'strang3'], free: [] },
  { person: 'aleksandra', jobs: ['demontage', 'waermepumpe'], free: [] },
  { person: 'mehmet', jobs: ['rohinstallation', 'strang3'], free: [] },
  // Four days a week, and at another customer every few hours: only the night call below names its job.
  { person: 'tobias', jobs: null, free: [4] },
  // Vocational school on Tuesdays.
  { person: 'azubi', jobs: ['demontage', 'waermepumpe'], free: [1] },
];

/** The recorded weeks behind the run, which the weekly numbers and the last month read. */
const WEEKS = 11;

/** The first day the clock can have, a Monday. */
export const recordedSince = (seed: Pick<CompanySeed, 'monday'>): string =>
  shiftIsoDateByDays(seed.monday, -7 * WEEKS);

/** The recorded past, what waits for approval, today's clocks and the opened time accounts. */
export async function seedTime(seed: CompanySeed): Promise<void> {
  await recordPastWeeks(seed);
  await seedApprenticeRule(seed);
  await openAccounts(seed);
  await submitForApproval(seed);
  await startToday(seed);
}

async function recordPastWeeks(seed: CompanySeed): Promise<void> {
  const entries: TablesInsert<'time_entries'>[] = [];
  const turn = shiftIsoDateByDays(seed.monday, -14);
  for (let offset = -7 * WEEKS; ; offset++) {
    const date = shiftIsoDateByDays(seed.monday, offset);
    if (date >= seed.today) break;
    const weekday = ((offset % 7) + 7) % 7;
    if (weekday > 4 || getHolidayName('NW', date)) continue;
    for (const [index, { person, jobs, free }] of RECORDED.entries()) {
      if (free.includes(weekday)) continue;
      const job = jobs && seed.records.id('job', date < turn ? jobs[0] : jobs[1]);
      // A few minutes earlier or later each day, the same on every run.
      const drift = ((offset + 100) * (index + 3)) % 17;
      const spans: [string, string][] = [
        [`06:${50 + (drift % 10)}`, `12:${String(drift).padStart(2, '0')}`],
        [`12:${40 + drift}`, weekday === 4 ? `14:${25 + drift}` : `15:${42 + drift}`],
      ];
      for (const [from, to] of spans)
        for (const [type, time] of [
          ['clock_in', from],
          ['clock_out', to],
        ] as const)
          entries.push({
            organization_id: seed.organizationId,
            user_id: seed.records.id('user', person),
            entry_type: type,
            timestamp: berlinInstant(date, time),
            status: 'approved',
            is_manual: true,
            job_id: job,
            // The office enters every sixth day for the person.
            capture_source: (offset + index + 100) % 6 === 0 ? 'manager' : 'employee',
          });
    }
  }
  // The burst pipe of last Thursday evening and the repair on the next morning.
  for (const [offset, from, to] of [
    [-4, '19:20', '22:05'],
    [-3, '08:00', '11:00'],
  ] as const)
    for (const [type, time] of [
      ['clock_in', from],
      ['clock_out', to],
    ] as const)
      entries.push({
        organization_id: seed.organizationId,
        user_id: seed.records.id('user', 'tobias'),
        entry_type: type,
        timestamp: berlinInstant(shiftIsoDateByDays(seed.monday, offset), time),
        status: 'approved',
        is_manual: true,
        job_id: seed.records.id('job', 'rohrbruch'),
        capture_source: 'employee',
      });
  await seed.admin.from('time_entries').insert(entries).throwOnError();
}

const hash = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function openAccounts(seed: CompanySeed): Promise<void> {
  const openedOn = previousTestBusinessMonth().start;
  for (const [person, minutes] of [
    ['karla', 480],
    ['konrad', 1520],
    ['kim', 735],
    ['aleksandra', 2260],
    ['mehmet', -190],
    ['tobias', 345],
    ['azubi', 60],
  ] as const) {
    const { data: accountId } = await seed.admin
      .rpc('open_time_account', {
        p_organization_id: seed.organizationId,
        p_employee_record_id: seed.records.id('employee', person),
        p_opening_minutes: minutes,
        p_opened_on: openedOn,
        p_reason: 'Übernahme aus der bisherigen Stundenliste',
        p_actor_id: seed.ownerId,
        p_operation_id: randomUUID(),
        p_request_hash: hash([person, minutes, openedOn]),
      })
      .throwOnError();
    seed.records.add('account', person, accountId);
  }
  for (const [person, kind, minutes, reason] of [
    ['kim', 'payout', -120, 'Zwei Stunden mit der nächsten Abrechnung auszahlen.'],
    [
      'aleksandra',
      'expiry',
      -60,
      'Eine Stunde aus dem alten Gleitzeitkonto ist nach dem vereinbarten Ausgleichszeitraum verfallen.',
    ],
    ['mehmet', 'manual_adjustment', 150, 'Fahrt zur Schulung beim Hersteller war nicht erfasst'],
  ] as const) {
    const { data: requestId } = await seed.admin
      .rpc('submit_time_account_adjustment', {
        p_organization_id: seed.organizationId,
        p_account_id: seed.records.id('account', person),
        p_expected_account_version: 1,
        p_adjustment_kind: kind,
        p_minutes: minutes,
        p_effective_date: shiftIsoDateByDays(seed.today, -1),
        p_reason: reason,
        p_actor_id: seed.officeId,
        p_operation_id: randomUUID(),
        p_request_hash: hash([person, kind, minutes, reason]),
      })
      .throwOnError();
    if (kind !== 'manual_adjustment')
      await seed.admin
        .rpc('decide_time_account_adjustment', {
          p_organization_id: seed.organizationId,
          p_actor_id: seed.ownerId,
          p_operation_id: randomUUID(),
          p_decision: 'approved',
          p_reason: 'Mit dem Stundenkonto abgeglichen.',
          p_request_id: requestId,
          p_expected_version: 1,
        })
        .throwOnError();
  }
}

async function seedApprenticeRule(seed: CompanySeed): Promise<void> {
  const actor = { p_actor_id: seed.ownerId, p_organization_id: seed.organizationId };
  const from = previousTestBusinessMonth().start;
  const name = 'Arbeitszeit in der Ausbildung';
  const { data: versionId } = await seed.admin
    .rpc(
      'create_time_account_policy_version',
      rpcArgs('create_time_account_policy_version', {
        ...actor,
        p_operation_id: randomUUID(),
        p_request_hash: hash([name, from]),
        p_policy_id: null,
        p_name: name,
        p_is_default: false,
        p_effective_from: from,
        p_vacation_treatment: 'paid',
        p_sickness_treatment: 'paid',
        p_night_window_start: null,
        p_night_window_end: null,
        p_credit_rules: toJson(DEFAULT_CREDIT_RULES),
        p_supplement_rules: toJson(DEFAULT_SUPPLEMENT_RULES),
        p_warning_rules: toJson(DEFAULT_WARNING_RULES),
      }),
    )
    .throwOnError();
  const { data: version } = await seed.admin
    .from('time_account_policy_versions')
    .select('policy_id')
    .eq('id', versionId)
    .single()
    .throwOnError();
  const employee = seed.records.id('employee', 'azubi');
  await seed.admin
    .rpc(
      'assign_time_account_policy',
      rpcArgs('assign_time_account_policy', {
        ...actor,
        p_employee_record_id: employee,
        p_policy_id: version.policy_id,
        p_valid_from: from,
        p_valid_until: null,
        p_reason: 'Für die Dauer der Ausbildung',
        p_operation_id: randomUUID(),
        p_request_hash: hash([employee, from, version.policy_id]),
      }),
    )
    .throwOnError();
}

/** Saturday work that waits for the office: two intervals and two corrections. */
async function submitForApproval(seed: CompanySeed): Promise<void> {
  const saturday = shiftIsoDateByDays(seed.monday, -2);
  for (const [from, to] of [
    ['09:10', '11:40'],
    ['12:20', '13:30'],
  ] as const)
    await seedPendingManualInterval({
      organizationId: seed.organizationId,
      userId: seed.records.id('user', 'tobias'),
      date: saturday,
      from,
      to,
    });
  for (const [person, date, reason] of [
    ['aleksandra', saturday, 'Anlieferung der Wärmepumpen angenommen, die Erfassung hatte ich vergessen.'],
    ['kim', shiftIsoDateByDays(saturday, -7), 'Material aus dem Lager geholt, das Handy lag im Auto.'],
  ] as const) {
    const { data: revision } = await seed.admin
      .from('time_timeline_revisions')
      .select('revision')
      .eq('organization_id', seed.organizationId)
      .single()
      .throwOnError();
    await seed.admin
      .rpc('create_time_correction_request', {
        ...correctionFixtureArguments({
          organizationId: seed.organizationId,
          employeeRecordId: seed.records.id('employee', person),
          employeeUserId: seed.records.id('user', person),
          actorUserId: seed.records.id('user', person),
          date,
          reason,
        }),
        p_responsibility_snapshot: { timelineRevision: revision.revision },
      })
      .throwOnError();
  }
}

/**
 * Today's clocks, in minutes before now: Kim finished one visit and works on
 * the next, Aleksandra and Mehmet are on their sites, Konrad is in the office and Karla has left for a customer.
 */
async function startToday(seed: CompanySeed): Promise<void> {
  const work = (job: string) => ({
    p_segment_kind: 'work' as const,
    p_allocation_kind: 'job' as const,
    p_job_id: seed.records.id('job', job),
  });
  await recordToday(seed, 'kim', [
    { ago: 225, action: 'start', ...travel(seed, 'therme') },
    { ago: 205, action: 'switch', ...work('therme') },
    { ago: 105, action: 'switch', ...travel(seed, 'backstube') },
    { ago: 75, action: 'switch', ...work('backstube') },
  ]);
  await recordToday(seed, 'aleksandra', [{ ago: 190, action: 'start', ...work('waermepumpe') }]);
  await recordToday(seed, 'mehmet', [
    { ago: 180, action: 'start', ...work('strang3') },
    { ago: 12, action: 'switch', p_segment_kind: 'break', p_allocation_kind: 'none' },
  ]);
  const office = {
    p_segment_kind: 'internal_activity' as const,
    p_allocation_kind: 'internal_activity' as const,
    p_internal_type: 'internal_work' as const,
  };
  await recordToday(seed, 'konrad', [{ ago: 200, action: 'start', ...office }]);
  await recordToday(seed, 'karla', [
    { ago: 230, action: 'start', ...office },
    { ago: 45, action: 'end' },
  ]);
}

type Transition = Partial<Database['public']['Functions']['transition_time_activity']['Args']> & {
  ago: number;
  action: Operation;
};

function travel(seed: CompanySeed, job: string): Omit<Transition, 'ago' | 'action'> {
  return {
    p_segment_kind: 'travel',
    p_allocation_kind: 'job',
    p_job_id: seed.records.id('job', job),
    p_travel_route: job === 'therme' ? 'company_to_site' : 'site_to_site',
    p_travel_role: 'driver',
  };
}

async function recordToday(seed: CompanySeed, person: string, steps: readonly Transition[]): Promise<void> {
  for (const { ago, action, ...segment } of steps) {
    const { data: session } = await seed.admin
      .from('time_sessions')
      .select('id, version')
      .eq('user_id', seed.records.id('user', person))
      .eq('organization_id', seed.organizationId)
      .is('ended_at', null)
      .maybeSingle()
      .throwOnError();
    await seed.admin
      .rpc(
        'transition_time_activity',
        rpcArgs('transition_time_activity', {
          p_organization_id: seed.organizationId,
          p_actor_id: seed.records.id('user', person),
          p_operation_id: randomUUID(),
          p_request_hash: hash([person, ago]),
          p_action: action,
          ...(session ? { p_expected_session_id: session.id, p_expected_version: session.version } : {}),
          ...segment,
          p_captured_at: minutesAgo(seed, ago),
          p_sent_at: new Date().toISOString(),
        }),
      )
      .throwOnError();
  }
}
