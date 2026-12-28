import { berlinMonth } from '@/lib/testing/time-account-arbitraries';
import type { InMemoryTables } from './in-memory-admin';
import { LIVE_RECORD, LIVE_USER, type LiveTime, liveTimeRows } from './live-session-corrections';
import { JOB } from './live-time-arbitraries';
import { PERIOD_ORGANIZATION, periodInstants, seedPeriodWorld } from './period-preparation-world';

const VERSION = 'policy-default@2026-10-01';

function creditRules() {
  const rule = { organization_id: PERIOD_ORGANIZATION, policy_version_id: VERSION };
  const plain = { ...rule, travel_route: null, travel_role: null, standby_context: null };
  return [
    { ...plain, activity_kind: 'work', credit_percentage: 100 },
    { ...plain, activity_kind: 'break', credit_percentage: 0 },
    {
      ...plain,
      activity_kind: 'travel',
      travel_route: 'company_to_site',
      travel_role: 'driver',
      credit_percentage: 50,
    },
    { ...plain, activity_kind: 'standby', standby_context: 'remote', credit_percentage: 50 },
  ];
}

export const OTHER_JOB = '22222222-2222-4222-8222-222222222222';

/** November 2026 of one person with this live time: a policy, an account and two jobs; `rows` replace tables. */
export function seedLiveTimePeriod(time: LiveTime, userId: string | null, rows: InMemoryTables): void {
  const recorded = liveTimeRows(time);
  seedPeriodWorld(
    {
      month: berlinMonth(2026, 11),
      employees: [
        {
          id: LIVE_RECORD,
          userId,
          entryDate: '2026-10-01',
          exitDate: null,
          accountOpenedOn: '2026-10-01',
          assignments: [],
          events: [],
        },
      ],
      defaultVersionStarts: ['2026-10-01'],
      employeePolicyVersionStarts: { 'policy-own-1': [], 'policy-own-2': [] },
    },
    {
      time_account_policy_credit_rules: creditRules(),
      work_schedules: [
        {
          id: 'schedule',
          organization_id: PERIOD_ORGANIZATION,
          employee_record_id: LIVE_RECORD,
          valid_from: '2026-10-01',
          ...Object.fromEntries(
            ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [
              `${day}_minutes`,
              0,
            ]),
          ),
        },
      ],
      jobs: [
        { id: JOB, organization_id: PERIOD_ORGANIZATION, job_number: 'A-1', project_id: 'project-1' },
        { id: OTHER_JOB, organization_id: PERIOD_ORGANIZATION, job_number: 'A-2', project_id: 'project-1' },
      ],
      projects: [{ id: 'project-1', organization_id: PERIOD_ORGANIZATION, project_number: 'P-1' }],
      ...recorded,
      'rpc:read_job_time_correction_applications': recorded.time_correction_applications ?? [],
      'rpc:read_time_correction_applications': recorded.time_correction_applications ?? [],
      ...rows,
    },
  );
}

/** Four days around 6 November 2026, the day `at` counts from. */
export const DAYS = { start: '2026-11-05', end: '2026-11-08', endExclusive: '2026-11-09' };

/**
 * Prepares the days for the person; `rows` are older entries or an open session beside the live time.
 * The preparation is imported here, after `inOwnPeriodProcess` replaced the readers behind it.
 */
export async function prepareLiveTime(
  time: LiveTime,
  bounds = DAYS,
  { userId = LIVE_USER, rows = {} }: { userId?: string | null; rows?: InMemoryTables } = {},
) {
  const { buildTimePeriodPreparation } = await import('@/lib/time-accounts/period-preparation');
  const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
  seedLiveTimePeriod(time, userId, rows);
  const result = await buildTimePeriodPreparation({
    admin: createSupabaseAdminClient(),
    context: { orgId: PERIOD_ORGANIZATION },
    bounds,
    ...periodInstants({ ...berlinMonth(2026, 11), ...bounds }),
  });
  // `time_period_result_sources_unique`: the database refuses a month that repeats one of these.
  const sourceKeys = result.sourcePayload.map((row) =>
    JSON.stringify([
      row.employee_result_id,
      row.daily_result_id,
      row.source_kind,
      row.source_id,
      row.source_key,
    ]),
  );
  const seconds = (matches: (kind: unknown) => boolean) =>
    result.dailyPayload
      .filter((row) => matches(row.activity_kind))
      .reduce((sum, row) => sum + Number(row.source_seconds), 0);
  return {
    result,
    work: seconds((kind) => kind !== 'break'),
    rest: seconds((kind) => kind === 'break'),
    repeatedSources: sourceKeys.filter((key, index) => sourceKeys.indexOf(key) !== index),
    blocked: result.findingPayload
      .filter((finding) => finding.severity === 'close_blocked')
      .map((finding) => String(finding.finding_kind)),
  };
}
