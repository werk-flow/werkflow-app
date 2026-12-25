import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@werkflow/database-types';
import type { ActionContext } from '@/lib/org/action-context';
import { readInBatches } from '@/lib/supabase/query-batches';
import { requireAuth } from './access';
import {
  type PeriodResultRow,
  toPeriodOutcomesByCalculation,
  type UncomputedResultCause,
} from './period-results';
import { requirePeriodRows } from './period-sources';
import type { TimePeriodState } from './presentation';
import { readRegion, requireRead, type TimeAccountRead } from './read-support';

// The caller's own Zeitkonto: balance, newest account events and the periods
// calculated for them. A month the preparation could not calculate for the
// caller (no Arbeitszeitregel or no opened Zeitkonto) carries no minutes: its
// stored zeros are placeholders (werk-flow/werkflow-planning#264).

export type TimeAccountOverview = {
  /** The caller's own employee record; null for a member without one. */
  employeeRecordId: string | null;
  account: {
    id: string;
    currentBalanceMinutes: number;
    openedOn: string;
  } | null;
  events: Array<{
    id: string;
    kind: string;
    effectiveDate: string;
    minutes: number;
    reason: string;
  }>;
  periods: Array<{
    id: string;
    startDate: string;
    endDate: string;
    state: TimePeriodState;
    outcome: PeriodResultRow['outcome'];
  }>;
  /** More account events exist than `events` shows. */
  hasMoreEvents: boolean;
  /** The person has more months than `periods` shows. */
  hasMorePeriods: boolean;
};

/** The overview shows the newest events and periods and reports when older ones exist. */
export const OVERVIEW_EVENT_LIMIT = 50;
export const OVERVIEW_PERIOD_LIMIT = 24;

export async function getTimeAccountOverview(): Promise<TimeAccountRead<TimeAccountOverview>> {
  return readOwnTimeAccountOverview(await requireAuth());
}

/** The caller's own Zeitkonto in their organization; the caller is established. */
export async function readOwnTimeAccountOverview(
  context: ActionContext,
): Promise<TimeAccountRead<TimeAccountOverview>> {
  return readRegion('getTimeAccountOverview: account overview failed', () =>
    readTimeAccountOverview(context),
  );
}

const NO_EMPLOYEE_RECORD: TimeAccountOverview = {
  employeeRecordId: null,
  account: null,
  events: [],
  periods: [],
  hasMoreEvents: false,
  hasMorePeriods: false,
};

async function readTimeAccountOverview(context: ActionContext): Promise<TimeAccountOverview> {
  const admin = createSupabaseAdminClient();
  const employee = requireRead(
    await admin
      .from('employee_records')
      .select('id')
      .eq('organization_id', context.orgId)
      .eq('user_id', context.userId)
      .maybeSingle(),
  );
  if (!employee) return NO_EMPLOYEE_RECORD;
  const [accountResult, periodResult] = await Promise.all([
    admin
      .from('time_accounts')
      .select('id, opened_on, current_balance_minutes')
      .eq('organization_id', context.orgId)
      .eq('employee_record_id', employee.id)
      .maybeSingle(),
    // Only months whose current calculation holds a result for the caller: the organization's
    // other months are not theirs, and neither the limit nor the flag counts them.
    admin
      .from('time_periods')
      .select(
        'id, period_start_date, period_end_date, state, current_calculation_id, calculation:time_period_calculations!time_periods_current_calculation_org_fkey!inner(results:time_period_employee_results!inner(employee_record_id))',
      )
      .eq('organization_id', context.orgId)
      .eq('calculation.results.employee_record_id', employee.id)
      .order('period_start_date', { ascending: false })
      .limit(OVERVIEW_PERIOD_LIMIT + 1),
  ]);
  const account = requireRead(accountResult);
  const periodRows = requireRead(periodResult);
  const periods = periodRows.slice(0, OVERVIEW_PERIOD_LIMIT);
  const currentCalculationIds = periods.flatMap((period) =>
    period.current_calculation_id ? [period.current_calculation_id] : [],
  );
  const [{ data: results }, { data: findings }, events] = await Promise.all([
    readInBatches(currentCalculationIds, (batch) =>
      admin
        .from('time_period_employee_results')
        .select(
          'employee_record_id, target_minutes, credited_minutes, period_delta_minutes, closing_balance_minutes, authoritative_targets, calculation_id',
        )
        .eq('organization_id', context.orgId)
        .eq('employee_record_id', employee.id)
        .in('calculation_id', [...batch]),
    ).then(requirePeriodRows),
    // Only the caller's setup-gap findings: they mark a month as not calculated.
    readInBatches(currentCalculationIds, (batch) =>
      admin
        .from('time_period_findings')
        .select('employee_record_id, finding_kind, calculation_id')
        .eq('organization_id', context.orgId)
        .eq('employee_record_id', employee.id)
        .in('finding_kind', SETUP_GAP_KINDS)
        .in('calculation_id', [...batch]),
    ).then(requirePeriodRows),
    account
      ? admin
          .from('time_account_events')
          .select('id, event_kind, effective_date, minutes, reason')
          .eq('organization_id', context.orgId)
          .eq('account_id', account.id)
          .order('effective_date', { ascending: false })
          .order('id')
          .limit(OVERVIEW_EVENT_LIMIT + 1)
          .then(requireRead)
      : Promise.resolve([]),
  ]);
  return toTimeAccountOverview({
    employeeRecordId: employee.id,
    account,
    periods,
    hasMorePeriods: periodRows.length > OVERVIEW_PERIOD_LIMIT,
    outcomes: toPeriodOutcomesByCalculation(results, findings),
    events,
  });
}

const SETUP_GAP_KINDS: UncomputedResultCause[] = ['missing_policy', 'missing_opening_balance'];

function toTimeAccountOverview(input: {
  employeeRecordId: string;
  account: Pick<Tables<'time_accounts'>, 'id' | 'opened_on' | 'current_balance_minutes'> | null;
  periods: Pick<
    Tables<'time_periods'>,
    'id' | 'period_start_date' | 'period_end_date' | 'state' | 'current_calculation_id'
  >[];
  hasMorePeriods: boolean;
  outcomes: ReadonlyMap<string, PeriodResultRow['outcome']>;
  events: Pick<
    Tables<'time_account_events'>,
    'id' | 'event_kind' | 'effective_date' | 'minutes' | 'reason'
  >[];
}): TimeAccountOverview {
  const { employeeRecordId, account, periods, hasMorePeriods, outcomes, events } = input;
  return {
    employeeRecordId,
    account: account
      ? {
          id: account.id,
          currentBalanceMinutes: account.current_balance_minutes,
          openedOn: account.opened_on,
        }
      : null,
    hasMoreEvents: events.length > OVERVIEW_EVENT_LIMIT,
    hasMorePeriods,
    events: events.slice(0, OVERVIEW_EVENT_LIMIT).map((event) => ({
      id: event.id,
      kind: event.event_kind,
      effectiveDate: event.effective_date,
      minutes: event.minutes,
      reason: event.reason,
    })),
    // Newest first, as read; a period without a result row for the caller is not theirs.
    periods: periods.flatMap((period) => {
      const outcome = period.current_calculation_id ? outcomes.get(period.current_calculation_id) : undefined;
      return outcome
        ? [
            {
              id: period.id,
              startDate: period.period_start_date,
              endDate: period.period_end_date,
              state: period.state,
              outcome,
            },
          ]
        : [];
    }),
  };
}
