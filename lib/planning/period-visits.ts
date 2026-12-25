import 'server-only';

import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { rpcArgs } from '@/lib/supabase/rpc-args';

/** Berlin dates, both included. */
type VisitPeriod = { from: string; to: string };

type PeriodVisitsInput = {
  orgId: string;
  periods: readonly VisitPeriod[];
  /** Only visits that hold one of these people; an empty list finds none. */
  people: readonly string[] | 'everyone';
};

function periodVisits(admin: AdminClient, { orgId, periods, people }: PeriodVisitsInput) {
  return admin.rpc(
    'list_planning_occurrences_in_period',
    rpcArgs('list_planning_occurrences_in_period', {
      p_organization_id: orgId,
      p_days: `{${periods.map(({ from, to }) => `[${from},${to}]`).join(',')}}`,
      p_employee_record_ids: people === 'everyone' ? null : [...people],
    }),
  );
}

/**
 * Every visit of the organization that overlaps at least one of the periods, each once, up to
 * LIST_ROW_CAP: a timed visit by the Berlin midnights around the dates, an all-day one by its dates.
 * `page` selects, filters and orders the visits like the table and takes the range it is given.
 *
 * `people` picks the visits, not who an embed names. PostgREST cuts an embed at its row limit, so an
 * embed that looks for these people filters them too, through the assignment's person
 * (`assignments.person.id`): on a function's rows a filter on the assignment's own column fails.
 *
 * An overlap filter on the table itself walks every visit since the company started
 * (werk-flow/werkflow-planning#1099); planning/no-visit-period-filter refuses it.
 */
export function readVisitsInPeriod<Row, ReadError extends { message: string }>(
  admin: AdminClient,
  input: PeriodVisitsInput,
  page: (
    visits: ReturnType<typeof periodVisits>,
    from: number,
    to: number,
  ) => PromiseLike<{ data: Row[] | null; error: ReadError | null }>,
): ReturnType<typeof readCompleteRows<Row, ReadError>> {
  return readCompleteRows((from, to) => page(periodVisits(admin, input), from, to), LIST_ROW_CAP);
}
