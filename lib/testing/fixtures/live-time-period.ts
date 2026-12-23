import { berlinMonth } from '@/lib/testing/time-account-arbitraries';
import type { InMemoryTables } from './in-memory-admin';
import { LIVE_RECORD, type LiveTime, liveTimeRows } from './live-session-corrections';
import { JOB } from './live-time-arbitraries';
import { PERIOD_ORGANIZATION, seedPeriodWorld } from './period-preparation-world';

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

/** November 2026 of one person with this live time: a policy, an account and a job; `rows` replace tables. */
export function seedLiveTimePeriod(time: LiveTime, userId: string | null, rows: InMemoryTables): void {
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
      jobs: [{ id: JOB, organization_id: PERIOD_ORGANIZATION, job_number: 'A-1', project_id: 'project-1' }],
      projects: [{ id: 'project-1', organization_id: PERIOD_ORGANIZATION, project_number: 'P-1' }],
      ...liveTimeRows(time),
      ...rows,
    },
  );
}
