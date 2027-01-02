// check:changed scans supabase/migrations/*.sql {app,components,hooks,lib,packages}/**/*.{ts,tsx} supabase/functions/**/*.ts
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listProductSources, repositoryRoot } from '../conventions/product-sources';

// Tier 2 for retired database functions. Every public function in the
// generated types needs a caller or a reason to stay:
//   1. product source or an edge function names it as a string literal (an
//      `.rpc('name'` call, or a literal union that a dynamic `.rpc` takes), or
//   2. SQL_CALLERS names the database function or the policies that call it,
//      and the caller's latest committed definition contains the name, or
//   3. KEPT_FOR_DEPLOYED_BUILD names the release that may drop it.
// An uncalled function is executable surface without an owner: drop it in a
// migration with a `@destructive` marker once the deployed build no longer
// calls it (docs/technical/environments.md#the-migration-rule, item 8).
// A committed drop counts immediately, even before staging and the types catch up.

/**
 * Function -> its SQL caller: a public function, an `app_private.` function
 * (listed here in turn with its own caller), 'RLS policies', or 'generated
 * columns' (a stored column computed by the function).
 */
const SQL_CALLERS: Readonly<Record<string, string>> = {
  accept_offer_with_skonto_choice: 'accept_offer_with_document_and_skonto_choice',
  acknowledge_personnel_item_review_base: 'acknowledge_personnel_item',
  apply_work_template_unserialized: 'apply_work_template',
  close_time_period_p1_23_base: 'close_time_period',
  close_time_session_for_member_removal: 'remove_member_with_time_capture',
  convert_client_request_to_job: 'convert_client_request_to_job_with_visit_assessment',
  convert_client_request_to_job_with_visit_assessment: 'convert_client_request_to_job_once',
  convert_client_request_to_project: 'convert_client_request_to_project_once',
  create_maintenance_plan: 'create_maintenance_plan_with_due_work',
  create_organization_with_id: 'create_organization_from_subscription',
  delete_organization: 'delete_organization_with_files',
  create_payroll_mapping_version: 'confirm_payroll_mapping_version',
  create_payroll_mapping_version_p1_23_base: 'create_payroll_mapping_version',
  fail_payroll_export_p1_23_base: 'fail_payroll_export',
  finalize_personnel_document_metadata_base: 'finalize_personnel_document_metadata',
  finalize_work_artifact_export: 'export_work_artifact',
  'app_private.generate_due_work_for_active_plan': 'create_maintenance_plan_with_due_work',
  get_invoice: 'get_invoice_with_line_sources',
  get_invoice_number_series: 'get_invoice_settings',
  get_invoice_with_line_sources: 'get_invoice_with_billing_positions',
  get_offer_decisions: 'get_offer_with_revisions',
  get_offer_with_costs: 'get_offer_with_revisions',
  replace_job_assignments_with_assessment: 'replace_job_assignments_with_visit_assessment',
  generate_maintenance_due_work: 'app_private.generate_due_work_for_active_plan',
  get_user_admin_or_manager_org_ids: 'RLS policies',
  get_user_org_ids: 'RLS policies',
  issue_final_invoice: 'app_private.issue_final_with_skonto_terms',
  'app_private.issue_final_with_skonto_terms': 'issue_final_invoice_with_work_skonto',
  link_maintenance_due_visit: 'create_maintenance_visit_job',
  list_installed_equipment_lineage: 'list_open_maintenance_visit_findings',
  open_time_account: 'open_time_accounts',
  prepare_time_period_p1_23_base: 'prepare_time_period',
  publish_personnel_onboarding_template_base: 'publish_personnel_onboarding_template',
  record_work_artifact_action_p1_17_inner: 'record_work_artifact_action',
  read_absence_changes_after_close: 'read_changes_after_close',
  release_work_handover_p1_17_inner: 'release_work_handover',
  reopen_time_period_p1_23_base: 'reopen_time_period',
  return_work_handover_for_correction_p1_17_inner: 'return_work_handover_for_correction',
  revise_maintenance_plan: 'revise_maintenance_plan_with_due_work',
  save_work_handover_draft_p1_17_inner: 'save_work_handover_draft',
  set_maintenance_due_occurrence: 'schedule_maintenance_visit',
  set_personnel_access_transition_p1_24_base: 'set_personnel_access_transition_review_base',
  set_personnel_access_transition_review_base: 'set_personnel_access_transition',
  transition_maintenance_plan: 'transition_maintenance_plan_with_due_work',
  transition_work_execution_p1_15: 'transition_work_execution',
  unpark_job_into_schedule: 'unpark_job_into_schedule_with_visit_assessment',
  unlink_installed_equipment_document: 'update_document_links',
  unlink_maintenance_coverage_document: 'update_document_links',
  unlink_service_case_document: 'update_document_links',
  update_project_with_jobs: 'update_shown_project',
  werkflow_subscription_holds: 'generated columns',
  werkflow_subscription_runs: 'record_werkflow_subscription_state',
  withdraw_work_handover_p1_17_inner: 'withdraw_work_handover',
  // A WerkFlow KI turn writes its thread, message, reservation and answer in one call.
  create_ai_thread: 'start_ai_turn',
  append_ai_thread_item: 'start_ai_turn',
  reserve_ai_run: 'start_ai_turn',
  start_ai_turn: 'start_ai_turn_with_files',
  start_ai_turn_with_files: 'start_ai_turn_declining_cards',
  // The first sets of Aufgaben, read in one call.
  decides_time_corrections: 'read_office_attention_sets',
  list_handover_candidate_projects: 'read_attention_first_sets',
  list_pending_dispatch_recipients: 'read_attention_first_sets',
  read_office_attention_sets: 'read_attention_first_sets',
  // The weekly numbers, one function per rule so a later start page reuses them.
  berlin_day_end_or_now: 'count_overdue_items_at',
  count_berlin_workdays: 'count_overdue_items_at',
  count_overdue_items_at: 'read_weekly_outcome_numbers',
  measure_handover_turnaround: 'read_weekly_outcome_numbers',
  measure_own_time_capture_share: 'read_weekly_outcome_numbers',
  measure_work_report_share: 'read_weekly_outcome_numbers',
};

/** Function -> why it stays although the current build does not call it. */
const KEPT_FOR_DEPLOYED_BUILD: Readonly<Record<string, string>> = {
  create_client_follow_up:
    'The deployed build creates follow-ups without a retry key. After the first release with create_client_follow_up_once, move the seed and SQL tests to it and drop this function (werk-flow/werkflow-planning#1608).',
  copy_document:
    'the deployed production build copies a document through it, without the path of the file it copied; copy_document_file replaced it (werk-flow/werkflow-planning#1527), so move the seed in lib/testing/runs/recovery-rehearsal.ts to that function and drop it in the first migration after the next production release',
  update_work_schedule:
    'the deployed production build corrects a Wochenplan through it, without the values the form opened with; update_shown_work_schedule replaced it and still calls it (werk-flow/werkflow-planning#1539), so move its body in there and drop it in the first migration after the next production release',
  update_employment_condition:
    'the deployed production build corrects a Kondition through it, without the values the form opened with; update_shown_employment_condition replaced it and still calls it (werk-flow/werkflow-planning#1539), so move its body in there and drop it in the first migration after the next production release',
  review_time_entries:
    'the deployed production build decides pending entries through it, without the versions the approver saw; review_seen_time_entries replaced it and still calls it (werk-flow/werkflow-planning#1531), so move its body in there and drop it in the first migration after the next production release',
  save_inventory_supplier_connection:
    'the deployed production build saves wholesaler logins through it, always with a password; save_wholesaler_connection replaced it (werk-flow/werkflow-planning#904), so drop it in the first migration after the next production release',
  issue_final_invoice_with_allowances:
    'the previous build uses order-only Skonto terms through this RPC while the current build calls issue_final_invoice_with_work_skonto (werk-flow/werkflow-planning#874)',
  accept_offer:
    'the deployed production build’s accept_offer_with_document called it until 20271204110000, which keeps its signature for older callers; it records an Annahme without a tier through accept_offer_with_skonto_choice, so drop it in the first migration after the next production release (werk-flow/werkflow-planning#821)',
  accept_offer_with_document:
    'the deployed production build records an Annahme through it; accept_offer_with_document_and_skonto_choice replaced it (werk-flow/werkflow-planning#821), so drop it in the first migration after the next production release',
  complete_maintenance_due_work:
    'the deployed production build completes maintenance through it; complete_maintenance_visit replaced it, so drop it in the first migration after the next production release',
  create_organization_with_defaults:
    'the deployed production build creates organizations through it; create_organization_from_subscription replaced it (werk-flow/werkflow-planning#248), so drop it in the first migration after the next production release',
  create_job_instruction_item:
    'the deployed production build creates a job step through it, without a retry key. create_instruction_item_once replaced it (werk-flow/werkflow-planning#1545), so drop it in the first migration after the next production release',
  update_instruction_item_details:
    'the deployed production build saves a step’s details through it, without the values the dialog opened with; update_shown_instruction_item_details replaced it and still calls it (werk-flow/werkflow-planning#1538), so move its body in there and drop it in the first migration after the next production release',
  import_inventory_row:
    'the deployed production build books CSV rows through it; drop it in the first migration after the release that ships book_inventory_import (werk-flow/werkflow-planning#371)',
  list_maintenance_workspace_page:
    'the deployed production build pages the Wartung workspace through it; read_maintenance_workspace_page replaced it, so drop it in the first migration after the next production release',
  list_open_request_attention:
    'the deployed production build reads open requests through it; read_manager_attention_sets replaced it, so drop it in the first migration after the next production release',
  open_supplier_catalog_import:
    'the deployed production build opens a wholesaler delivery through it; open_supplier_catalog_batch replaced it (werk-flow/werkflow-planning#770), so drop it in the first migration after the next production release',
  save_inventory_item_supplier:
    'the released app saves a supplier without the shown reference. Drop it after the release that ships save_shown_inventory_item_supplier and move the seed callers to that function',
  remove_inventory_item_supplier:
    'the deployed production build removes a supplier from an article through it; remove_shown_inventory_item_supplier replaced it, so drop it in the first migration after the next production release',
  record_invoice_payment:
    'the deployed production build records a payment through it without the amount its page showed; record_open_item_payment replaced it (werk-flow/werkflow-planning#1587), so move the seed in tests/audit/support/invoice-chain-fixtures.ts to that function and drop it in the first migration after the next production release',
  record_supplier_invoice_payment:
    'the deployed production build records a supplier payment through it without the amount its page showed; record_open_item_payment replaced it (werk-flow/werkflow-planning#1587), so drop it in the first migration after the next production release',
  set_off_supplier_credit:
    'an app build from before set_off_shown_supplier_credit sets a credit off through it without the amounts its page showed (werk-flow/werkflow-planning#1589); drop it in the first migration after the production release that ships that function',
  request_document_delivery:
    'the deployed production build sends a document through it, without the attempts its page showed; request_shown_document_delivery replaced it and still calls it (werk-flow/werkflow-planning#1586), so move its body in there, the seeds in tests/audit/support to that function, and drop it in the first migration after the next production release',
  record_manual_delivery:
    'the deployed production build records a send by post through it, without the attempts its page showed; record_shown_manual_delivery replaced it and still calls it (werk-flow/werkflow-planning#1586), so move its body in there, the seeds in tests/audit/support to that function, and drop it in the first migration after the next production release',
  renew_employee_capability:
    'the deployed production build still calls it; drop it in the first migration after the next production release',
};

const migrationsDirectory = join(repositoryRoot, 'supabase/migrations');
const migrations = readdirSync(migrationsDirectory)
  .filter((file) => file.endsWith('.sql'))
  .sort()
  .map((file) => readFileSync(join(migrationsDirectory, file), 'utf8').replace(/--[^\n]*/g, ''));

function publicFunctionNames(): string[] {
  const types = readFileSync(join(repositoryRoot, 'packages/database-types/database.types.ts'), 'utf8');
  const publicSchema = types.slice(types.indexOf('\n  public: {'));
  const block = publicSchema.slice(
    publicSchema.indexOf('\n    Functions: {'),
    publicSchema.indexOf('\n    Enums: {'),
  );
  return [...block.matchAll(/^ {6}([a-z_0-9]+):/gm)].flatMap((match) => (match[1] ? [match[1]] : []));
}

/** Names whose last create or drop statement in the committed migrations is a drop. */
function droppedByMigration(): Set<string> {
  const dropped = new Set<string>();
  const event =
    /\b(create\s+(?:or\s+replace\s+)?function|drop\s+function(?:\s+if\s+exists)?)\s+public\.([a-z_0-9]+)\s*\(/gi;
  for (const sql of migrations) {
    for (const match of sql.matchAll(event)) {
      const [, verb = '', name = ''] = match;
      if (verb.toLowerCase().startsWith('drop')) dropped.add(name);
      else dropped.delete(name);
    }
  }
  return dropped;
}

/** Every snake_case string literal in product source and the edge functions. */
function literalsInCode(): Set<string> {
  const edgeFunctions = join(repositoryRoot, 'supabase/functions');
  const edgeSources = readdirSync(edgeFunctions, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => readFileSync(join(edgeFunctions, file), 'utf8'));
  const productSources = listProductSources().map((file) => readFileSync(join(repositoryRoot, file), 'utf8'));
  const literals = new Set<string>();
  for (const source of [...productSources, ...edgeSources]) {
    for (const match of source.matchAll(/['"`]([a-z_0-9]+)['"`]/g)) if (match[1]) literals.add(match[1]);
  }
  return literals;
}

const isPrivate = (name: string): boolean => name.startsWith('app_private.');
const unqualified = (name: string): string => name.replace(/^app_private\./, '');

/** The latest committed statement that creates `name` (public unless qualified), or '' when none does. */
function latestDefinition(name: string): string {
  const schema = isPrivate(name) ? 'app_private' : 'public';
  const start = new RegExp(
    `create\\s+(?:or\\s+replace\\s+)?function\\s+${schema}\\.${unqualified(name)}\\s*\\(`,
    'gi',
  );
  for (const sql of [...migrations].reverse()) {
    const matches = [...sql.matchAll(start)];
    const last = matches.at(-1);
    if (!last) continue;
    const body = sql.slice(last.index);
    const tag = /\$[A-Za-z_]*\$/.exec(body);
    if (!tag) return body;
    const close = body.indexOf(tag[0], tag.index + tag[0].length);
    return body.slice(0, close < 0 ? undefined : close);
  }
  return '';
}

const policyStatements = migrations.flatMap((sql) => sql.match(/create\s+policy[^;]*;/gi) ?? []).join('\n');

function referencedByPolicy(name: string): boolean {
  return new RegExp(`\\b${name}\\s*\\(`).test(policyStatements);
}

/** Whether a committed migration computes a stored column with the function. */
function computesGeneratedColumn(name: string): boolean {
  return migrations.some((sql) =>
    new RegExp(`generated\\s+always\\s+as\\s*\\(\\s*public\\.${name}\\s*\\(`, 'i').test(sql),
  );
}

describe('retired database functions', () => {
  const dropped = droppedByMigration();
  const functions = publicFunctionNames().filter((name) => !dropped.has(name));
  const literals = literalsInCode();
  const calledByCode = (name: string): boolean => literals.has(name);

  test('the generated types list the public functions', () => {
    expect(functions.length).toBeGreaterThan(100);
    expect(functions).toContain('get_user_org_ids');
  });

  test('every public function has a caller in code, in SQL, or a named reason to stay', () => {
    const uncalled = functions.filter(
      (name) => !calledByCode(name) && !(name in SQL_CALLERS) && !(name in KEPT_FOR_DEPLOYED_BUILD),
    );
    expect(
      uncalled,
      'Drop each function in a migration with a @destructive marker once the deployed build no longer calls it, or name its SQL caller in SQL_CALLERS',
    ).toEqual([]);
  });

  test('every SQL caller entry is reached from code through a committed definition', () => {
    const reached = (name: string, seen: ReadonlySet<string>): boolean => {
      if (calledByCode(name)) return true;
      const caller = SQL_CALLERS[name];
      if (!caller || seen.has(name)) return false;
      if (caller === 'RLS policies') return referencedByPolicy(name);
      if (caller === 'generated columns') return computesGeneratedColumn(name);
      return (
        (isPrivate(caller) || functions.includes(caller)) &&
        new RegExp(`\\b${unqualified(name)}\\s*\\(`).test(latestDefinition(caller)) &&
        reached(caller, new Set([...seen, name]))
      );
    };
    const broken = Object.entries(SQL_CALLERS)
      .filter(
        ([name]) =>
          !(isPrivate(name) ? latestDefinition(name) : functions.includes(name)) ||
          calledByCode(name) ||
          !reached(name, new Set()),
      )
      .map(([name, caller]) => `${name} <- ${caller}`);
    expect(
      broken,
      'Remove or correct each entry: the function is gone, called by code, or its caller no longer calls it',
    ).toEqual([]);
  });

  test('every kept function still exists and is still uncalled by the current build', () => {
    const stale = Object.keys(KEPT_FOR_DEPLOYED_BUILD).filter(
      (name) => !functions.includes(name) || calledByCode(name),
    );
    expect(stale, 'Remove the entry: the function is gone or the current build calls it again').toEqual([]);
  });
});
