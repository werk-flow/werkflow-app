// Rule test: SQL calendar decisions use the current Berlin clock, not the transaction start.
import { describe, expect, test } from 'bun:test';
import { unsafeBusinessDateFunctions } from './database-business-dates';
import { committedMigrations, latestDatabaseFunctions } from './database-functions';

// Existing breaches only. Each area has a level 2 migration follow-up in
// docs/technical/enforcement-ladder-backlog.md. Publication refuses new names;
// this test refuses stale names. Fix the function, then remove its entry.
const LEGACY_BUSINESS_DATES: Readonly<Record<string, string>> = {
  'app_private.apply_inventory_import_row':
    'Dated prices use a transaction-start day; level 2 inventory prices migration pending.',
  'app_private.apply_inventory_item_save_terms':
    'Dated prices use a transaction-start day; level 2 inventory prices migration pending.',
  'app_private.check_on_call_shift_state':
    'Maintenance and on-call decisions use a transaction-start day; level 2 maintenance and on-call migration pending.',
  'app_private.complete_maintenance_due_work_with_next_action':
    'Maintenance and on-call decisions use a transaction-start day; level 2 maintenance and on-call migration pending.',
  'app_private.get_user_team_ids':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'app_private.guard_document_retention':
    'Retention and deletion use a transaction-start day; level 2 retention and deletion migration pending.',
  'app_private.is_p1_23_time_holder':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'app_private.is_time_approval_holder':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'app_private.maintenance_attention_candidates':
    'Maintenance and on-call decisions use a transaction-start day; level 2 maintenance and on-call migration pending.',
  'app_private.p1_23_time_approval_source':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'app_private.record_job_visit_assessment':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'app_private.supplier_catalog_import_price_proposals':
    'Dated prices use a transaction-start day; level 2 inventory prices migration pending.',
  'app_private.sync_begun_inventory_item_prices':
    'Dated prices use a transaction-start day; level 2 inventory prices migration pending.',
  'app_private.sync_inventory_item_price_columns':
    'Dated prices use a transaction-start day; level 2 inventory prices migration pending.',
  'app_private.sync_legacy_job_assignment':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'app_private.transition_work_execution_for_handover_p1_17_inner':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'app_private.work_artifact_actor_can_approve':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'app_private.work_handover_actor_can_review':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'app_private.work_lead_scope':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.adopt_supplier_catalog_article':
    'Dated prices use a transaction-start day; level 2 inventory prices migration pending.',
  'public.agree_order_extra_time_and_material':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.batch_reschedule_planning_occurrences':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.confirm_supplier_catalog_import':
    'Dated prices use a transaction-start day; level 2 inventory prices migration pending.',
  'public.create_offer':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.create_responsibility_delegation':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'public.delete_organization':
    'Retention and deletion use a transaction-start day; level 2 retention and deletion migration pending.',
  'public.end_responsibility_delegation':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'public.generate_job_number':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.generate_maintenance_due_work':
    'Maintenance and on-call decisions use a transaction-start day; level 2 maintenance and on-call migration pending.',
  'public.generate_request_number':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.get_invoice_settings':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.get_order_extra_rate_inputs':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.get_organization_deletion_scope':
    'Retention and deletion use a transaction-start day; level 2 retention and deletion migration pending.',
  'public.get_site_billing_recipient':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.hand_over_personnel_work':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'public.list_customer_page':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.list_maintenance_workspace_page':
    'Maintenance and on-call decisions use a transaction-start day; level 2 maintenance and on-call migration pending.',
  'public.name_work_lead':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.read_manager_attention_sets':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.read_on_call_shifts':
    'Maintenance and on-call decisions use a transaction-start day; level 2 maintenance and on-call migration pending.',
  'public.record_job_material_use':
    'Dated prices use a transaction-start day; level 2 inventory prices migration pending.',
  'public.record_work_charging_basis':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.remove_member_with_time_capture':
    'Eligibility and personnel decisions use a transaction-start day; level 2 access and personnel migration pending.',
  'public.replace_job_assignments_with_visit_assessment':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.reschedule_planning_series':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.reserve_ai_run':
    'Budget month uses the transaction start; level 2 AI budget month migration pending.',
  'public.save_billing_step':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.save_invoice_settings':
    'Commercial calendar values use the transaction start; level 2 commercial records migration pending.',
  'public.search_planning_options':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.set_planning_occurrence_status':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.transition_work_execution_p1_15':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.update_document_retention':
    'Retention and deletion use a transaction-start day; level 2 retention and deletion migration pending.',
  'public.update_planning_occurrence':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
  'public.upsert_work_blocker':
    'Planning and work decisions use a transaction-start day; level 2 planning and work migration pending.',
};

const planted = (body: string): Map<string, string[]> =>
  unsafeBusinessDateFunctions(
    latestDatabaseFunctions([
      {
        file: 'planted.sql',
        sql: `create function public.probe() returns date language plpgsql as $$ ${body} $$;`,
      },
    ]),
  );

test('SQL calendar expressions use clock_timestamp() in Europe/Berlin', () => {
  const problems = unsafeBusinessDateFunctions(latestDatabaseFunctions(committedMigrations()));
  expect(
    [...problems].filter(([name]) => !(name in LEGACY_BUSINESS_DATES)),
    "Use (clock_timestamp() at time zone 'Europe/Berlin')::date, read after the decision's locks. Use the same clock and zone for date_trunc/extract. Do not derive calendar values from current_date, localtimestamp or transaction-start clocks (docs/technical/code-quality.md).",
  ).toEqual([]);
  expect(
    Object.keys(LEGACY_BUSINESS_DATES).filter((name) => !problems.has(name)),
    'These SQL business-date breaches are gone; remove their LEGACY_BUSINESS_DATES entries.',
  ).toEqual([]);
});

describe('direct clock expressions', () => {
  test.each([
    'current_date',
    'CURRENT_DATE',
    'localtimestamp',
    "localtimestamp(3) at time zone 'Europe/Berlin'",
    'now()::date',
    'pg_catalog."now"()::date',
    '"pg_catalog"."now"()::date',
    '(now() at time zone p_zone)::date',
    'timezone(p_zone, now())::date',
    "(clock_timestamp() at time zone coalesce(p_zone, 'UTC'))::date",
    "timezone(coalesce(p_zone, 'UTC'), clock_timestamp())::date",
    "date_part('year', now())",
    "date_part('year', clock_timestamp())",
    '((now()))::date',
    'pg_catalog.now()::date',
    'cast(now() as date)',
    'date(now())',
    "date_trunc('month', now())",
    'date_trunc(p_grain, now())',
    "date_trunc('day', now(), p_zone)",
    "date_trunc('day', clock_timestamp(), p_zone)",
    "date_trunc('day', clock_timestamp() at time zone 'Europe/Berlin', p_zone)",
    "date_trunc(coalesce(p_grain, 'day'), now())",
    "date_trunc('day', clock_timestamp())",
    "date_trunc('month', now() at time zone 'Europe/Berlin')",
    'extract(year from now())',
    "extract(year from (now() at time zone 'Europe/Berlin'))",
    "(transaction_timestamp() at time zone 'Europe/Berlin')::date",
    "(statement_timestamp() at time zone 'Europe/Berlin')::date",
    "(CURRENT_TIMESTAMP(3) at time zone 'Europe/Berlin')::date",
    "(timezone('Europe/Berlin', now()))::date",
    'clock_timestamp()::date',
    "date_trunc('day', clock_timestamp(), 'Europe/Berlin')::date",
    "(clock_timestamp() at time zone 'UTC' at time zone 'Europe/Berlin')::date",
    "(clock_timestamp() at time zone 'UTC')::date",
    "(timezone('UTC', clock_timestamp()))::date",
  ])('refuses %s', (expression) => {
    expect(planted(`select ${expression};`).has('public.probe')).toBe(true);
  });

  test.each([
    "(clock_timestamp() at time zone 'Europe/Berlin')::date",
    "(\n CLOCK_TIMESTAMP ( )\n AT TIME ZONE 'Europe/Berlin'\n ) :: DATE",
    "cast((clock_timestamp() at time zone 'Europe/Berlin') as date)",
    "date(timezone('Europe/Berlin', clock_timestamp()))",
    "(pg_catalog.timezone('Europe/Berlin', pg_catalog.clock_timestamp()))::pg_catalog.date",
    "date_trunc('month', clock_timestamp() at time zone 'Europe/Berlin')",
    "date_trunc('day', clock_timestamp(), 'Europe/Berlin')",
    "(date_trunc('day', clock_timestamp(), 'Europe/Berlin') at time zone 'Europe/Berlin')::date",
    "extract(year from (clock_timestamp() at time zone 'Europe/Berlin'))",
    // Audit instants and elapsed durations do not decide a calendar date.
    'now()',
    'app_private.business_date(clock_timestamp())',
    'app_private."business_date"(clock_timestamp())',
    "date_part('epoch', now())",
    "date_part('year', clock_timestamp() at time zone 'Europe/Berlin')",
    `(pg_catalog."clock_timestamp"() at time zone 'Europe/Berlin')::date`,
    '1 as "current_date"',
    '1 as "localtimestamp"',
    "date_trunc(p_grain, clock_timestamp() at time zone 'Europe/Berlin')",
    'current_timestamp',
    'extract(epoch from now())',
    "date_trunc('day', p_instant at time zone 'Europe/Berlin')",
    "'current_date now()::date localtimestamp date_trunc(''day'', now())'",
    '$text$current_date now()::date$text$',
  ])('accepts %s', (expression) => {
    expect([...planted(`select ${expression};`)]).toEqual([]);
  });

  test.each(['where', 'having', 'and', 'or', 'on', 'if', 'elsif'])(
    'parentheses after %s still expose a calendar conversion',
    (keyword) => {
      expect(
        planted(`select 1 ${keyword} (now() at time zone 'Europe/Berlin')::date = date '2026-01-01';`).has(
          'public.probe',
        ),
      ).toBe(true);
    },
  );

  test.each([
    "select case (now() at time zone 'Europe/Berlin')::date when date '2026-01-01' then date '2026-01-02' end;",
    "select all (now() at time zone 'Europe/Berlin')::date;",
  ])('SQL grouping keeps its direct clock visible: %s', (sql) => {
    expect(planted(sql).has('public.probe')).toBe(true);
  });

  test('comments do not count as clocks or supply a missing zone', () => {
    expect([...planted('-- current_date\n/* now()::date */ select 1;')]).toEqual([]);
    expect(planted("select clock_timestamp() /* at time zone 'Europe/Berlin' */ ::date;").size).toBe(1);
  });

  test('a Berlin expression does not excuse a different expression in the same statement', () => {
    expect(planted("select (clock_timestamp() at time zone 'Europe/Berlin')::date, now()::date;").size).toBe(
      1,
    );
    expect(planted("select date_trunc('day', clock_timestamp()), 'Europe/Berlin';").size).toBe(1);
  });
});

// Minimal SQL from app#539 before c6c37e378. Both initializers used the
// transaction start, even if the series lock waited across New Year's midnight.
const INVOICE_BEFORE = `
create function public.issue_invoice() returns jsonb language plpgsql as $$
declare
  v_issue_date date := (now() at time zone 'Europe/Berlin')::date;
  v_year integer := extract(year from (now() at time zone 'Europe/Berlin'))::integer;
begin
  return null;
end;
$$;`;

test('the historical invoice initializers fail despite their explicit Berlin zone', () => {
  const problems = unsafeBusinessDateFunctions(
    latestDatabaseFunctions([{ file: 'invoice.sql', sql: INVOICE_BEFORE }]),
  );
  expect(problems.get('public.issue_invoice')).toEqual([
    "(now() at time zone 'europe/berlin')::date",
    "extract(year from (now() at time zone 'europe/berlin'))",
  ]);
});

test('only the effective definition of each overload is checked, drops included', () => {
  const functions = latestDatabaseFunctions([
    { file: '1.sql', sql: INVOICE_BEFORE },
    {
      file: '2.sql',
      sql: INVOICE_BEFORE.replaceAll('now()', 'clock_timestamp()').replace(
        'create function',
        'create or replace function',
      ),
    },
    { file: '3.sql', sql: INVOICE_BEFORE.replace('issue_invoice()', 'issue_invoice(p_id uuid)') },
  ]);
  expect(unsafeBusinessDateFunctions(functions).has('public.issue_invoice')).toBe(true);
  expect([
    ...unsafeBusinessDateFunctions(
      latestDatabaseFunctions([
        { file: '1.sql', sql: INVOICE_BEFORE },
        { file: '2.sql', sql: 'drop function public.issue_invoice();' },
      ]),
    ),
  ]).toEqual([]);
  expect([...unsafeBusinessDateFunctions(functions.filter((fn) => fn.parameters.length === 0))]).toEqual([]);
});
