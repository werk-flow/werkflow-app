import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import ts from 'typescript';
import { labStepsForFiles } from '../lab-steps';
import { scenariosForFiles } from '../measured-scenarios';
import { changeTrigger, type ChangeTrigger } from './change-triggers';
import { componentAreaGroups } from './component-areas';
import * as sql from './sql-file-lists';
export interface TestGroup {
  readonly id: string;
  readonly kind: 'golden' | 'audit' | 'ui' | 'unit' | 'sql' | 'canary' | 'static';
  readonly files: readonly string[];
  readonly scopes: readonly string[];
  readonly isolation: 'group-world' | 'process' | 'database-transaction' | 'cloud-world';
  readonly timing: GroupTimingRequirements;
  /** Package script a static group runs; declared here so the registry is its only home. */
  readonly script?: string;
  /** Set for golden and audit groups. */
  readonly changeTrigger?: ChangeTrigger;
}
export interface GroupTimingRequirements {
  readonly requireFreshness: boolean;
  readonly requireReadiness: boolean;
  readonly exclusive: boolean;
  /** Registered measured-scenario ids the group must record (Step 2). */
  readonly requiredScenarios?: readonly string[];
  /** Registered lab-step ids the group must record once each (docs/technical/performance.md). */
  readonly requiredLabSteps?: readonly string[];
}

const untimed: GroupTimingRequirements = {
  requireFreshness: false,
  requireReadiness: false,
  exclusive: false,
};
const freshnessFiles = new Set([
  'tests/golden/gg-00.spec.ts',
  'tests/golden/p1-10.spec.ts',
  'tests/golden/p1-11.spec.ts',
  'tests/golden/p1-12.spec.ts',
  'tests/golden/p1-18.spec.ts',
  'tests/golden/p1-19.spec.ts',
  'tests/golden/p1-24.spec.ts',
  'tests/golden/p1-24a.spec.ts',
  'tests/canary/canary.spec.ts',
  'tests/audit/performance/calendar-live.spec.ts',
  'tests/audit/performance/planning-benchmark.spec.ts',
  'tests/audit/performance/field.spec.ts',
]);
// Audit P1-22 measures readiness in its imported submission helper; this survives a helper refactor.
const readinessSources: Readonly<Record<string, string>> = {
  'tests/golden/p1-22.spec.ts': 'tests/golden/p1-22.spec.ts',
  'tests/golden/p1-11.spec.ts': 'tests/golden/p1-11.spec.ts',
  'tests/audit/wave-2/p1-22.spec.ts': 'tests/audit/support/time-corrections.ts',
  'tests/audit/performance/calendar-live.spec.ts': 'tests/audit/support/time-corrections.ts',
};

function declaredTiming(files: readonly string[]): GroupTimingRequirements {
  const requireFreshness = files.some((file) => freshnessFiles.has(file));
  const requireReadiness = files.some((file) => readinessSources[file] !== undefined);
  const requiredScenarios = scenariosForFiles(files).map((scenario) => scenario.id);
  const requiredLabSteps = labStepsForFiles(files).map((step) => step.id);
  return {
    requireFreshness,
    requireReadiness,
    requiredScenarios,
    requiredLabSteps,
    exclusive:
      requireFreshness || requireReadiness || requiredScenarios.length > 0 || requiredLabSteps.length > 0,
  };
}

// Ownership, not isolation: a changed file selects its scope's groups (group-selection.ts); "/" owns a folder.
export const TEST_SCOPE_PREFIXES: Readonly<Record<string, readonly string[]>> = {
  customers: [
    'lib/clients/',
    'lib/customer-relationships/',
    'lib/requests/',
    'components/kunden/',
    'components/anfragen/',
    'app/(app)/kunden/',
    'app/(app)/anfragen/',
    'app/(app)/einstellungen/kunden/',
    'app/api/customer-page/',
    'components/loading-states/anfragen-page-skeleton.tsx',
    'components/loading-states/kunden-content-skeleton.tsx',
    'components/loading-states/kunden-page-skeleton.tsx',
  ],
  work: [
    'lib/jobs/',
    'lib/projects/',
    'lib/work-lifecycle/',
    'lib/work-templates/',
    'lib/work-artifacts/',
    'lib/work-handover/',
    'lib/parking/',
    'components/auftraege/',
    'components/arbeitsvorlagen/',
    'app/(app)/auftraege/',
    'app/(app)/arbeitsvorlagen/',
    'app/(app)/einstellungen/auftraege-projekte/',
    'hooks/use-active-jobs.ts',
    'hooks/use-job-entity-options.ts',
    'hooks/use-live-auftraege-data.ts',
    'components/active-jobs-provider.tsx',
    'components/shared/embedded-auftraege-section.tsx',
    'components/settings/auftraege-column-settings-form.tsx',
    'components/loading-states/auftraege-content-skeleton.tsx',
    'components/loading-states/auftraege-page-skeleton.tsx',
    'components/loading-states/work-templates-page-skeleton.tsx',
  ],
  planning: [
    'lib/calendar/',
    'lib/planning/',
    'lib/dispatch/',
    'lib/commitments/',
    'components/kalender/',
    'app/(app)/kalender/',
    'app/(app)/einstellungen/kalender/',
    'app/api/calendar-board/',
    'app/api/calendar-window/',
    'hooks/use-planning-options.ts',
    'components/loading-states/kalender-content-skeleton.tsx',
    'components/loading-states/kalender-page-skeleton.tsx',
  ],
  personnel: [
    'lib/personnel/',
    'lib/responsibilities/',
    'lib/qualifications/',
    'lib/sickness/',
    'lib/vacation/',
    'lib/members/',
    'lib/invites/',
    'components/mitarbeiter/',
    'app/(app)/mitarbeiter/',
    'app/(app)/qualifikationen/',
    'app/(app)/einstellungen/mitarbeiter/',
    'hooks/use-member-status.ts',
    'components/settings/personnel-onboarding-template-settings.tsx',
    'components/settings/responsibility-settings.tsx',
    'components/loading-states/mitarbeiter-content-skeleton.tsx',
    'components/loading-states/mitarbeiter-page-skeleton.tsx',
    'components/loading-states/qualifikationen-page-skeleton.tsx',
  ],
  time: [
    'lib/time-tracking/',
    'lib/time-corrections/',
    'lib/time-accounts/',
    'components/zeiterfassung/',
    'app/(app)/zeiterfassung/',
    'app/(app)/einstellungen/zeiterfassung/',
    'app/api/time-tracking-state/',
    'hooks/use-weekly-time-data.ts',
    'components/clock-action-list.tsx',
    'components/clock-fab.tsx',
    'components/clock-state-context.ts',
    'components/clock-state-provider.tsx',
    'components/manual-entry-dialog.tsx',
    'components/manual-entry-form-content.tsx',
    'components/time-activity-dialog.tsx',
    'components/settings/holiday-calendar-settings.tsx',
    'components/settings/time-tracking-settings-form.tsx',
    'components/loading-states/zeiterfassung-content-skeleton.tsx',
    'components/loading-states/zeiterfassung-dashboard-skeleton.tsx',
    'components/loading-states/zeiterfassung-time-account-skeletons.tsx',
  ],
  documents: [
    'lib/documents/',
    'lib/storage/',
    'components/dokumente/',
    'app/(app)/dokumente/',
    'components/loading-states/dokumente-page-skeleton.tsx',
  ],
  inventory: [
    'lib/inventory/',
    'components/inventar/',
    'app/(app)/inventar/',
    'components/loading-states/inventar-page-skeleton.tsx',
  ],
  commercial: [
    'lib/price-catalog/',
    'lib/offers/',
    'lib/invoices/',
    'components/angebote/',
    'components/rechnungen/',
    'app/(app)/angebote/',
    'app/(app)/rechnungen/',
  ],
  service: [
    'lib/installed-equipment/',
    'lib/service-cases/',
    'lib/maintenance/',
    'components/service/',
    'app/(app)/service/',
    'components/loading-states/equipment-page-skeleton.tsx',
    'components/loading-states/maintenance-page-skeleton.tsx',
    'components/loading-states/service-cases-page-skeleton.tsx',
  ],
  standalone: [
    'app/(auth)/',
    'app/onboarding/',
    'app/upgrade/',
    'app/invite-error/',
    'app/not-found.tsx',
    'components/onboarding/',
    'components/password/',
    'components/otp-form.tsx',
    'components/shared/standalone-screen.tsx',
    'components/loading-states/standalone-skeletons.tsx',
  ],
  attention: [
    'lib/attention/',
    'components/aufgaben/',
    'app/(app)/aufgaben/',
    'app/api/attention-counts/',
    'components/realtime/attention-count-provider.tsx',
    'components/loading-states/aufgaben-page-skeleton.tsx',
  ],
};

/** A directory entry ("…/") owns everything below it; any other entry owns exactly that file. */
export function scopeEntryOwns(entry: string, file: string): boolean {
  return entry.endsWith('/') ? file.startsWith(entry) : file === entry;
}

const auditDefinitions: readonly (readonly [string, string, readonly string[]])[] = [
  ['wave-1:a1-organisation', 'wave-1/a1-organisation.spec.ts', ['personnel', 'time', 'customers', 'work']],
  ['wave-1:a1-kunden', 'wave-1/a1-kunden.spec.ts', ['customers', 'work']],
  ['wave-1:a1-auftraege', 'wave-1/a1-auftraege.spec.ts', ['work', 'customers']],
  ['wave-1:a1-kalender', 'wave-1/a1-kalender.spec.ts', ['planning', 'time', 'work', 'personnel']],
  ['wave-1:a1-zeiten', 'wave-1/a1-zeiten.spec.ts', ['time', 'planning', 'work', 'personnel']],
  ['wave-1:a1-dokumente', 'wave-1/a1-dokumente.spec.ts', ['documents', 'work', 'customers']],
  ['wave-1:a1-inventar', 'wave-1/a1-inventar.spec.ts', ['inventory', 'work']],
  ['wave-1:a2-stammdaten', 'wave-1/a2-stammdaten.spec.ts', ['customers', 'work']],
  ['wave-1:a2-anfragen', 'wave-1/a2-anfragen.spec.ts', ['customers', 'work', 'documents']],
  ['wave-1:a2-beziehungen', 'wave-1/a2-beziehungen.spec.ts', ['customers', 'attention', 'personnel']],
  ['wave-1:a3', 'wave-1/a3-personal.spec.ts', ['personnel', 'time', 'attention']],
  ['wave-1:a4', 'wave-1/a4-abwesenheit.spec.ts', ['personnel', 'time', 'planning', 'documents', 'attention']],
  ['wave-1:a5', 'wave-1/a5-aufgaben-qualifikationen.spec.ts', ['personnel', 'attention', 'time', 'planning']],
  ['wave-1:a6', 'wave-1/a6-planung.spec.ts', ['planning', 'work', 'personnel', 'time']],
  ['wave-1:a7', 'wave-1/a7-einsaetze.spec.ts', ['planning', 'work', 'personnel', 'attention', 'time']],
  ['wave-2:p1-13', 'wave-2/p1-13.spec.ts', ['work', 'inventory', 'personnel', 'customers']],
  ['wave-2:p1-14', 'wave-2/p1-14.spec.ts', ['work', 'planning', 'time', 'attention', 'inventory']],
  ['wave-2:p1-15', 'wave-2/p1-15.spec.ts', ['work', 'documents', 'personnel', 'attention', 'time']],
  [
    'wave-2:p1-16',
    'wave-2/p1-16.spec.ts',
    ['work', 'planning', 'time', 'documents', 'inventory', 'customers'],
  ],
  ['wave-2:p1-17', 'wave-2/p1-17.spec.ts', ['work', 'documents', 'personnel', 'customers']],
  ['wave-2:p1-18', 'wave-2/p1-18.spec.ts', ['service', 'customers', 'documents', 'work']],
  [
    'wave-2:p1-19',
    'wave-2/p1-19.spec.ts',
    ['service', 'work', 'planning', 'customers', 'documents', 'attention'],
  ],
  [
    'wave-2:p1-20',
    'wave-2/p1-20.spec.ts',
    ['service', 'work', 'planning', 'customers', 'documents', 'attention'],
  ],
  ['wave-2:p1-21', 'wave-2/p1-21.spec.ts', ['time', 'work', 'personnel', 'planning']],
  ['wave-2:p1-22', 'wave-2/p1-22.spec.ts', ['time', 'personnel', 'attention', 'work', 'planning']],
  ['wave-2:p1-23', 'wave-2/p1-23.spec.ts', ['time', 'personnel', 'documents']],
  ['wave-2:p1-24', 'wave-2/p1-24.spec.ts', ['personnel', 'documents', 'time', 'work', 'attention']],
  ['wave-3:p1-24a', 'wave-3/p1-24a.spec.ts', ['planning', 'time', 'personnel', 'work', 'attention']],
  ['wave-3:document-pdfs', 'wave-3/document-pdfs.spec.ts', ['commercial', 'documents', 'service']],
  ['wave-3:e2c-invoice-cancel', 'wave-3/e2c-invoice-cancel.spec.ts', ['commercial', 'documents']],
  // Every list page at 375 px; the detail pages, aliases and wide widths in layout:viewports (about four minutes each).
  ['layout', 'layout/mobile-viewport.spec.ts', ['*']],
  ['layout:viewports', 'layout/viewport-details.spec.ts', ['*']],
  // Every page with its tabs and dialogs by area (lib/testing/selection/surface-groups.ts): widths, axe, keyboard path.
  ['layout:work', 'layout/surfaces-work.spec.ts', ['work', 'customers']],
  ['layout:job', 'layout/surfaces-job.spec.ts', ['work', 'documents', 'inventory']],
  ['layout:job-actions', 'layout/surfaces-job-actions.spec.ts', ['work', 'personnel', 'planning']],
  ['layout:job-lifecycle', 'layout/surfaces-job-lifecycle.spec.ts', ['work']],
  ['layout:requests', 'layout/surfaces-requests.spec.ts', ['customers', 'work']],
  ['layout:templates', 'layout/surfaces-templates.spec.ts', ['work']],
  ['layout:customers', 'layout/surfaces-customers.spec.ts', ['customers']],
  ['layout:planning', 'layout/surfaces-planning.spec.ts', ['planning', 'time']],
  ['layout:planning-board', 'layout/surfaces-planning-board.spec.ts', ['planning']],
  ['layout:time', 'layout/surfaces-time.spec.ts', ['time']],
  ['layout:people', 'layout/surfaces-people.spec.ts', ['personnel']],
  ['layout:personnel', 'layout/surfaces-personnel.spec.ts', ['personnel', 'documents']],
  ['layout:personnel-absence', 'layout/surfaces-personnel-absence.spec.ts', ['personnel', 'time']],
  ['layout:personnel-records', 'layout/surfaces-personnel-records.spec.ts', ['personnel', 'time']],
  ['layout:settings', 'layout/surfaces-settings.spec.ts', ['attention', 'personnel']],
  ['layout:documents', 'layout/surfaces-documents.spec.ts', ['documents']],
  ['layout:inventory', 'layout/surfaces-inventory.spec.ts', ['inventory']],
  ['layout:commercial', 'layout/surfaces-commercial.spec.ts', ['commercial']],
  ['layout:service', 'layout/surfaces-service.spec.ts', ['service']],
  ['layout:field', 'layout/surfaces-field.spec.ts', ['time', 'work', 'personnel', 'planning', 'attention']],
  ['layout:field-time', 'layout/surfaces-field-time.spec.ts', ['time', 'personnel']],
  // The screens outside the app shell with their own sessions (standalone-route-inventory.ts).
  ['layout:skeletons:work', 'layout/skeletons-work.spec.ts', ['*']],
  ['layout:skeletons:job', 'layout/skeletons-job.spec.ts', ['*']],
  ['layout:skeletons:requests', 'layout/skeletons-requests.spec.ts', ['*']],
  ['layout:skeletons:templates', 'layout/skeletons-templates.spec.ts', ['*']],
  ['layout:skeletons:customers', 'layout/skeletons-customers.spec.ts', ['*']],
  ['layout:skeletons:planning', 'layout/skeletons-planning.spec.ts', ['*']],
  ['layout:skeletons:time', 'layout/skeletons-time.spec.ts', ['*']],
  ['layout:skeletons:people', 'layout/skeletons-people.spec.ts', ['*']],
  ['layout:skeletons:personnel', 'layout/skeletons-personnel.spec.ts', ['*']],
  ['layout:skeletons:settings-2', 'layout/skeletons-settings-2.spec.ts', ['*']],
  ['layout:skeletons:settings-3', 'layout/skeletons-settings-3.spec.ts', ['*']],
  ['layout:skeletons:service-2', 'layout/skeletons-service-2.spec.ts', ['*']],
  ['layout:skeletons:settings', 'layout/skeletons-settings.spec.ts', ['*']],
  ['layout:skeletons:documents', 'layout/skeletons-documents.spec.ts', ['*']],
  ['layout:skeletons:inventory', 'layout/skeletons-inventory.spec.ts', ['*']],
  ['layout:skeletons:commercial', 'layout/skeletons-commercial.spec.ts', ['*']],
  ['layout:skeletons:service', 'layout/skeletons-service.spec.ts', ['*']],
  ['layout:skeletons:field', 'layout/skeletons-field.spec.ts', ['*']],
  ['layout:skeletons:field-time', 'layout/skeletons-field-time.spec.ts', ['*']],
  ['layout:standalone', 'layout/standalone-screens.spec.ts', ['standalone']],
  ['visual', 'visual/references.spec.ts', ['*']],
  // Acceptance captures by what they drive (tests/audit/support/acceptance-rounds.ts), then the open sets.
  ['visual:acceptance:pages', 'visual/acceptance-pages.spec.ts', ['*']],
  ['visual:acceptance:calendar', 'visual/acceptance-calendar.spec.ts', ['planning']],
  ['visual:acceptance:customers', 'visual/acceptance-customers.spec.ts', ['customers']],
  ['visual:acceptance:documents', 'visual/acceptance-documents.spec.ts', ['documents']],
  ['visual:acceptance:inventory', 'visual/acceptance-inventory.spec.ts', ['inventory', 'commercial']],
  ['visual:acceptance:people', 'visual/acceptance-people.spec.ts', ['personnel']],
  ['visual:acceptance:requests', 'visual/acceptance-requests.spec.ts', ['customers', 'work']],
  ['visual:acceptance:service', 'visual/acceptance-service.spec.ts', ['service']],
  ['visual:acceptance:settings', 'visual/acceptance-settings.spec.ts', ['attention', 'personnel']],
  ['visual:acceptance:time', 'visual/acceptance-time.spec.ts', ['time', 'personnel']],
  ['visual:acceptance:work', 'visual/acceptance-work.spec.ts', ['work']],
  ['visual:acceptance:standalone', 'visual/acceptance-standalone.spec.ts', ['standalone']],
  ['visual:acceptance:sets', 'visual/acceptance-sets.spec.ts', ['*']],
  ['security:account', 'security/account.spec.ts', ['*']],
  ['security:offline-shell', 'security/offline-shell.spec.ts', ['standalone', 'work']],
  ['security:offline-today', 'security/offline-today.spec.ts', ['standalone', 'work', 'planning']],
  ['security:offline-clock', 'security/offline-clock.spec.ts', ['standalone', 'time']],
  // No browser request reaches PostHog while a counted workflow step runs (usage statistics).
  ['security:usage-statistics', 'security/usage-statistics.spec.ts', ['time']],
  ['security:offline-drafts', 'security/offline-drafts.spec.ts', ['standalone', 'work', 'documents']],
  ['security:offer-prices', 'security/offer-prices.spec.ts', ['commercial', 'work', 'documents']],
  // The no-signal visit end to end, and the office's refusals of a replay (decision record 0010).
  [
    'security:offline-visit',
    'security/offline-visit.spec.ts',
    ['standalone', 'work', 'time', 'documents', 'planning'],
  ],
  // Problem reports: the screenshot redraw (problem-report-scrubbing.md), a redacted report, support's queue.
  ['problem-reports:redraw', 'problem-reports/screenshot-redraw.spec.ts', ['customers', 'work']],
  ['problem-reports:report', 'problem-reports/report-a-problem.spec.ts', ['*']],
  ['problem-reports:support', 'problem-reports/support-queue.spec.ts', ['*']],
  ['list-pagination', 'pagination/list-pagination.spec.ts', ['inventory', 'documents', 'work']],
  // Measured navigation and view switches against the typical data profile (Step 2).
  [
    'performance:calendar',
    'performance/calendar.spec.ts',
    ['planning', 'time', 'customers', 'work', 'personnel'],
  ],
  ['performance:lists', 'performance/lists.spec.ts', ['customers', 'work', 'personnel']],
  ['performance:calendar-live', 'performance/calendar-live.spec.ts', ['planning', 'time', 'personnel']],
  ['performance:planning', 'performance/planning-benchmark.spec.ts', ['planning', 'work', 'personnel']],
  ['performance:field', 'performance/field.spec.ts', ['time', 'personnel', 'attention']],
  // Lab counts and payloads of the daily journeys (lib/testing/journeys.ts).
  ['lab:field', 'lab/field.spec.ts', ['work', 'time', 'documents', 'personnel', 'attention']],
  ['lab:office', 'lab/office.spec.ts', ['work', 'customers', 'planning', 'time', 'personnel', 'attention']],
];

// One row per SQL group: id, its assertion files under supabase/tests/, and its scopes.
const sqlDefinitions: readonly (readonly [string, readonly string[], readonly string[]])[] = [
  ['p1-13', ['p1_13_work_templates.sql'], ['work', 'inventory', 'personnel']],
  ['work-execution', sql.WORK_EXECUTION_SQL_FILES, ['work', 'time', 'documents', 'inventory']],
  ['p1-21', ['p1_21_time_segments.sql', 'clock_job_row_lock.sql'], ['time', 'personnel', 'work']],
  [
    'p1-22',
    ['p1_22_time_corrections.sql', 'open_session_past_day_addition.sql', 'late_chain_replacement.sql'],
    ['time', 'personnel', 'work'],
  ],
  ['time-correction-claim', ['time_correction_request_claim.sql'], ['time', 'personnel', 'work']],
  ['field-sync-refusals', ['field_sync_refusals.sql'], ['time', 'personnel', 'work', 'inventory']],
  ['a1-time-history', ['a1_time_history.sql', 'correction_signal_lock_order.sql'], ['time', 'personnel']],
  [
    'p1-23',
    [
      'p1_23_time_accounts.sql',
      'time_account_approval_scope.sql',
      'time_account_opening_correction.sql',
      'time_account_bulk_opening.sql',
      'payroll_mapping_confirmation.sql',
    ],
    ['time', 'personnel', 'work'],
  ],
  ['p1-24', ['p1_24_people_lifecycle.sql'], ['personnel', 'documents', 'time', 'work']],
  ['people', ['people_boundaries.sql', 'employment_target_signals.sql'], ['personnel', 'attention', 'time']],
  ['join-requests', ['organization_join_requests.sql'], ['personnel', 'attention']],
  ['attention-read-writes', ['attention_read_writes.sql'], ['attention', 'personnel']],
  ['attention-pending-sets', ['attention_pending_sets.sql'], ['attention', 'planning', 'work']],
  ['visit-outcome', ['job_visit_outcome.sql'], ['work', 'attention', 'planning']],
  ['people-atomic-writes', ['people_atomic_writes.sql', 'employment_target_signal_races.sql'], ['personnel']],
  ['qualification-history-writes', ['qualification_history_writes.sql'], ['personnel']],
  ['employee-capability-history-writes', ['employee_capability_history_writes.sql'], ['personnel']],
  ['personnel-history-writes', ['personnel_history_writes.sql'], ['personnel']],
  ['organization-member-reads', ['organization_member_reads.sql'], ['personnel']],
  ['planning-options', ['planning_option_search.sql'], ['planning']],
  ['customer-relationships', ['customer_relationships.sql'], ['customers']],
  ['customer-atomic-writes', ['customer_atomic_writes.sql'], ['customers']],
  ['request-history-writes', ['request_history_writes.sql'], ['customers']],
  ['request-caller-matches', ['request_caller_matches.sql', 'global_search_matches.sql'], ['customers']],
  [
    'request-retry-results',
    ['request_retry_results.sql', 'request_offer_conversion_concurrency.sql'],
    ['customers', 'work', 'service', 'commercial'],
  ],
  ['request-attach-to-work', ['request_attach_to_work.sql'], ['customers', 'work', 'service', 'documents']],
  ['client-duplicates', ['client_duplicates.sql'], ['customers']],
  ['client-archive-history', ['client_archive_history.sql'], ['customers']],
  ['client-site-roles', ['client_site_roles.sql'], ['customers', 'service']],
  ['work-billing-parties', ['work_billing_parties.sql'], ['customers', 'work', 'service']],
  ['site-access-proposals', ['site_access_proposals.sql'], ['customers', 'work', 'attention']],
  [
    'request-callback-and-equipment',
    ['request_callback_and_equipment.sql'],
    ['customers', 'service', 'attention'],
  ],
  ['sickness-report-writes', ['sickness_report_writes.sql'], ['personnel']],
  ['vacation-history-writes', ['vacation_history_writes.sql'], ['personnel']],
  ['school-days', ['school_days.sql'], ['personnel', 'time']],
  [
    'planning',
    ['planning_occurrences.sql', 'planning_dispatch.sql', 'planning_operation_assessments.sql'],
    ['planning', 'work'],
  ],
  ['service', sql.SERVICE_SQL_FILES, ['service', 'customers', 'work']],
  ['service-atomic-writes', ['service_atomic_writes.sql'], ['service', 'planning']],
  ['equipment-replacement', sql.EQUIPMENT_REPLACEMENT_SQL_FILES, ['service']],
  ['maintenance-visit-next-actions', sql.MAINTENANCE_VISIT_SQL_FILES, sql.MAINTENANCE_VISIT_SQL_SCOPES],
  ['inventory-ledger', sql.INVENTORY_LEDGER_SQL_FILES, ['inventory']],
  [
    'leistung-prices',
    ['leistung_prices.sql', 'client_price_conditions.sql', 'offer_packages.sql', 'offer_text_blocks.sql'],
    ['commercial', 'customers'],
  ],
  ['offers', sql.OFFER_SQL_FILES, ['commercial', 'customers']],
  ['invoice-drafts', sql.INVOICE_DRAFT_SQL_FILES, ['commercial', 'customers']],
  ['invoice-issue', sql.INVOICE_ISSUE_SQL_FILES, ['commercial', 'documents']],
  ['document-deliveries', ['document_deliveries.sql'], ['commercial', 'documents']],
  ['invoice-cancel', sql.INVOICE_CANCEL_SQL_FILES, ['commercial', 'documents']],
  [
    'closed-period-writes',
    ['closed_period_writes.sql', 'standby_working_time_rules.sql', 'standby_allowance_rules.sql'],
    ['time'],
  ],
  ['entry-change-request-decisions', ['entry_change_request_decisions.sql'], ['time']],
  ['own-time-entry-changes', ['own_time_entry_changes.sql', 'pending_entry_withdrawals.sql'], ['time']],
  ['manual-entry-job-assignment', ['manual_entry_job_assignment.sql'], ['time', 'work']],
  [
    'document-writes',
    [
      'document_writes.sql',
      'document_retention.sql',
      'document_origin.sql',
      'document_registration_after_deletion.sql',
    ],
    ['documents', 'work'],
  ],
  ['payroll-export-recovery', ['payroll_export_recovery.sql'], ['time']],
  ['time-settings-atomic-writes', ['time_settings_atomic_writes.sql'], ['time']],
  ['work-atomic-writes', ['work_atomic_writes.sql'], ['work']],
  ['work-creation-writes', ['work_creation_writes.sql'], ['work', 'customers', 'documents', 'service']],
  ['unpark-into-schedule', ['unpark_into_schedule.sql'], ['work', 'planning']],
  ['job-plan-bridge', ['job_plan_bridge.sql'], ['work', 'planning']],
  ['responsibility-delegation-end', ['responsibility_delegation_end.sql'], ['personnel']],
  ['work-leads', ['work_leads.sql'], ['work', 'personnel']],
  ['on-call-shifts', ['on_call_shifts.sql'], ['service', 'personnel']],
  ['user-preference-writes', ['user_preference_writes.sql'], ['work', 'planning']],
  ['rate-limits', sql.RATE_LIMIT_SQL_FILES, ['*']],
  ['werkflow-billing-signals', ['werkflow_billing_signals.sql'], ['*']],
  ['werkflow-billing-mails', ['werkflow_billing_mails.sql', 'werkflow_billing_reconciliations.sql'], ['*']],
  ['resend-webhook-events', ['resend_webhook_events.sql'], ['*']],
  ['werkflow-invoices', ['werkflow_invoices.sql', 'werkflow_billing_page_signals.sql'], ['*']],
  ['werkflow-subscriptions', ['werkflow_subscriptions.sql'], ['*']],
  ['shared-stack-ledger', ['shared_stack_ledger_guard.sql'], ['*']],
  ['organization-deletion', ['organization_deletion.sql', 'foreign_key_indexes.sql'], ['*']],
  ['storage-purge', ['storage_purge.sql'], ['documents']],
  [
    'company-document-profiles',
    ['company_document_profiles.sql', 'company_document_profiles_concurrency.sql'],
    ['documents'],
  ],
  ['member-checks', ['effective_member_checks.sql', 'effective_member_checks_concurrency.sql'], ['*']],
  [
    'problem-reports',
    ['problem_reports.sql', 'problem_report_support.sql', 'problem_report_handout.sql'],
    ['*'],
  ],
  ['organization-export', ['organization_export.sql', 'weekly_outcome_numbers.sql'], ['*']],
  ['record-numbers', ['record_numbers.sql'], ['work', 'customers', 'personnel', 'service']],
  ['hot-read-volume', ['hot_read_volume.sql'], ['planning', 'time', 'attention', 'work', 'documents']],
  [
    'list-pagination',
    [
      'operational_list_pages.sql',
      'inventory_pagination.sql',
      'service_list_pages.sql',
      'maintenance_list_pages.sql',
      'time_correction_history_pages.sql',
      'record_number_options.sql',
      'entity_option_search.sql',
    ],
    ['customers', 'work', 'documents', 'inventory', 'service', 'time'],
  ],
  [
    'security',
    [
      'security_boundaries.sql',
      'client_read_boundaries.sql',
      'equipment_field_documents.sql',
      'equipment_signal_concurrency.sql',
      'email_change_boundaries.sql',
      'event_ledger_boundaries.sql',
      'realtime_deletions.sql',
      'write_attempts.sql',
    ],
    ['*'],
  ],
  ['work-source-numbers', ['work_source_numbers.sql'], ['work', 'service']],
];

/** Measured performance specs judge their deadlines in release mode and on explicit request only. */
export function isPerformanceSpec(file: string): boolean {
  return file.startsWith('tests/audit/performance/');
}

export function listTestFiles(repositoryRoot: string, directory: string, pattern: RegExp): string[] {
  const result: string[] = [];
  function visit(relative: string): void {
    for (const entry of readdirSync(join(repositoryRoot, relative), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      else if (pattern.test(entry.name)) result.push(path);
    }
  }
  visit(directory);
  return result.sort();
}

/** The scopes of the golden slices that predate the audit definitions. */
const earlyGoldenScopes: Readonly<Record<string, readonly string[]>> = {
  'gg-01': ['customers', 'work', 'documents'],
  'p1-01': ['customers', 'work'],
  'p1-03': ['personnel'],
  'p1-04': ['personnel', 'time'],
  'p1-05': ['personnel', 'attention'],
  'p1-06': ['personnel', 'time', 'planning'],
  'p1-07': ['attention', 'personnel', 'time'],
  'p1-08': ['personnel', 'documents', 'time'],
  'p1-09': ['personnel', 'planning'],
  'p1-10': ['customers', 'attention', 'documents'],
  'p1-11': ['planning', 'work'],
  'p1-12': ['planning', 'work', 'attention'],
};

export function getTestGroups(repositoryRoot: string): TestGroup[] {
  const groups: TestGroup[] = auditDefinitions.map(([id, file, scopes]) => ({
    id: `audit:${id}`,
    kind: 'audit',
    files: [`tests/audit/${file}`],
    scopes,
    isolation: 'group-world',
    timing: declaredTiming([`tests/audit/${file}`]),
    changeTrigger: changeTrigger(repositoryRoot, `audit:${id}`, [`tests/audit/${file}`]),
  }));
  groups.push(...componentAreaGroups(listTestFiles(repositoryRoot, 'tests/ui-contracts', /\.spec\.ts$/)));
  groups.push(
    {
      id: 'unit:all',
      kind: 'unit',
      files: [
        ...['lib', 'packages'].flatMap((root) =>
          listTestFiles(repositoryRoot, root, /\.test\.(?:ts|tsx|mjs)$/),
        ),
        // The phone app's pure modules (docs/technical/architecture.md, "Phone app").
        ...listTestFiles(repositoryRoot, 'apps/mobile/src', /\.test\.(?:ts|tsx)$/),
      ],
      scopes: ['*'],
      isolation: 'process',
      timing: untimed,
    },
    {
      id: 'canary:providers',
      kind: 'canary',
      files: ['tests/canary/canary.spec.ts'],
      scopes: ['*'],
      isolation: 'cloud-world',
      timing: declaredTiming(['tests/canary/canary.spec.ts']),
    },
    {
      id: 'canary:security',
      kind: 'canary',
      files: ['tests/canary/security-boundaries.spec.ts'],
      scopes: ['*'],
      isolation: 'cloud-world',
      timing: { ...untimed, exclusive: true },
    },
  );
  const goldenFiles = listTestFiles(repositoryRoot, 'tests/golden', /\.spec\.ts$/);
  for (const file of goldenFiles) {
    const basename = (file.split('/').at(-1) ?? file).replace('.spec.ts', '');
    // A golden slice shares the scopes of its audit definition, whichever wave registered it.
    const sliceScopes = auditDefinitions.find(([id]) => id.endsWith(`:${basename}`))?.[2];
    groups.push({
      id: `golden:${basename}`,
      kind: 'golden',
      files: [file],
      scopes: sliceScopes ?? earlyGoldenScopes[basename] ?? ['*'],
      isolation: 'group-world',
      timing: declaredTiming([file]),
      changeTrigger: changeTrigger(repositoryRoot, `golden:${basename}`, [file]),
    });
  }
  for (const [id, files, scopes] of sqlDefinitions) {
    groups.push({
      id: `sql:${id}`,
      kind: 'sql',
      files: files.map((file) => `supabase/tests/${file}`),
      scopes,
      isolation: 'database-transaction',
      timing: untimed,
    });
  }
  groups.push(...staticGates());
  return groups;
}

/** Static gates run in every plan; each runs its package script. */
export function staticGates(): (TestGroup & { script: string })[] {
  const gate = (id: string, files: readonly string[], script: string): TestGroup & { script: string } => ({
    id: `static:${id}`,
    kind: 'static',
    files,
    scopes: ['*'],
    isolation: 'process',
    timing: untimed,
    script,
  });
  return [
    gate(
      'dependencies',
      [
        'scripts/check-dependency-security.ts',
        'lib/security/dependency-exceptions.json',
        'bun.lock',
        'package.json',
      ],
      'security:dependencies',
    ),
    gate('typecheck', ['tsconfig.json'], 'typecheck'),
    gate('lint', ['eslint.config.mjs'], 'lint'),
    gate('docs', ['scripts/check-docs.ts'], 'docs:check'),
    gate('coverage', ['scripts/check-test-coverage.ts'], 'test:coverage'),
    gate('unused', ['knip.ts'], 'unused:check'),
    gate('format', ['.prettierrc.json', 'scripts/check-format.ts'], 'format:check'),
    gate('migration-order', ['scripts/check-migration-order.ts'], 'migrations:order'),
  ];
}

/** Metadata pins required evidence; AST inspection also catches direct new timing calls. */
export function getGroupTimingRequirements(
  group: TestGroup,
  repositoryRoot: string,
): GroupTimingRequirements {
  if (!['golden', 'audit', 'canary'].includes(group.kind)) return group.timing;
  const files = group.files;
  const declared = declaredTiming(files);
  let requireFreshness = group.timing.requireFreshness || declared.requireFreshness;
  let requireReadiness = group.timing.requireReadiness || declared.requireReadiness;
  const requiredScenarios = [
    ...(group.timing.requiredScenarios ?? []),
    ...(declared.requiredScenarios ?? []),
  ];
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      readFileSync(join(repositoryRoot, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const sourceTiming = readSourceTiming(source);
    requireFreshness ||= sourceTiming.requireFreshness;
    requireReadiness ||= sourceTiming.requireReadiness;
    // Scenario calls and registrations of this file must match: neither can drift silently.
    const registered = new Set(scenariosForFiles([file]).map((scenario) => scenario.id));
    for (const id of sourceTiming.scenarioIds) {
      if (!registered.has(id))
        throw new Error(
          `${file} measures unregistered scenario ${id}. Register it in lib/testing/measured-scenarios.ts before running.`,
        );
    }
    for (const id of registered) {
      if (!sourceTiming.scenarioIds.has(id))
        throw new Error(
          `Registered scenario ${id} is no longer measured in ${file}. Reconcile the registry before running.`,
        );
    }
    const readinessSource = readinessSources[file];
    if (readinessSource && readinessSource !== file) {
      const imports = source.statements.filter(ts.isImportDeclaration).flatMap((declaration) => {
        if (!ts.isStringLiteral(declaration.moduleSpecifier)) return [];
        const specifier = declaration.moduleSpecifier.text;
        if (!specifier.startsWith('.')) return [];
        return [posix.normalize(`${dirname(file).replaceAll('\\', '/')}/${specifier}`).replace(/\.js$/, '')];
      });
      if (!imports.includes(readinessSource.replace(/\.ts$/, '')))
        throw new Error(
          `Readiness owner ${file} no longer imports ${readinessSource}. Reconcile the timing registry before running.`,
        );
      const helper = ts.createSourceFile(
        readinessSource,
        readFileSync(join(repositoryRoot, readinessSource), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      if (!readSourceTiming(helper).requireReadiness)
        throw new Error(`Required opening-readiness measurement is missing from ${readinessSource}.`);
    }
  }
  return {
    requireFreshness,
    requireReadiness,
    requiredScenarios: [...new Set(requiredScenarios)],
    requiredLabSteps: [
      ...new Set([...(group.timing.requiredLabSteps ?? []), ...(declared.requiredLabSteps ?? [])]),
    ],
    exclusive: group.timing.exclusive || requireFreshness || requireReadiness || requiredScenarios.length > 0,
  };
}

const SCENARIO_HELPERS = new Set(['expectUsableWithin', 'expectScenarioLiveWithin']);

function readSourceTiming(
  source: ts.SourceFile,
): Pick<GroupTimingRequirements, 'requireFreshness' | 'requireReadiness'> & { scenarioIds: Set<string> } {
  const freshnessNames = new Set<string>();
  const readinessNames = new Set<string>();
  const scenarioNames = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      const imported = (element.propertyName ?? element.name).text;
      if (imported === 'expectLiveWithin') freshnessNames.add(element.name.text);
      if (imported === 'expectReadyWithin') readinessNames.add(element.name.text);
      if (SCENARIO_HELPERS.has(imported)) scenarioNames.add(element.name.text);
    }
  }
  let [requireFreshness, requireReadiness] = [false, false];
  const scenarioIds = new Set<string>();
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const title = node.arguments[0];
      const namespaceMember =
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        namespaces.has(node.expression.expression.text)
          ? node.expression.name.text
          : undefined;
      if (title && ts.isStringLiteralLike(title) && /@FRESHNESS\b/.test(title.text)) requireFreshness = true;
      if (
        (ts.isIdentifier(node.expression) && freshnessNames.has(node.expression.text)) ||
        namespaceMember === 'expectLiveWithin'
      )
        requireFreshness = true;
      if (
        (ts.isIdentifier(node.expression) && readinessNames.has(node.expression.text)) ||
        namespaceMember === 'expectReadyWithin'
      )
        requireReadiness = true;
      if (
        (ts.isIdentifier(node.expression) && scenarioNames.has(node.expression.text)) ||
        (namespaceMember !== undefined && SCENARIO_HELPERS.has(namespaceMember))
      ) {
        // The scenario id must be a literal so the registry check stays static.
        if (!title || !ts.isStringLiteralLike(title))
          throw new Error(`${source.fileName}: a measured scenario id must be a string literal.`);
        scenarioIds.add(title.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { requireFreshness, requireReadiness, scenarioIds };
}

export function validateTestGroupInventory(
  groups: readonly TestGroup[],
  discoveredFiles: readonly string[],
): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const owners = new Map<string, string>();
  for (const group of groups) {
    if (ids.has(group.id)) problems.push(`Duplicate test group: ${group.id}`);
    ids.add(group.id);
    if (!group.files.length || !group.scopes.length) problems.push(`Empty files or scopes: ${group.id}`);
    for (const file of group.files) {
      const owner = owners.get(file);
      if (owner) problems.push(`Test file has two owners: ${file} (${owner}, ${group.id})`);
      owners.set(file, group.id);
    }
  }
  for (const file of discoveredFiles) if (!owners.has(file)) problems.push(`Unregistered test file: ${file}`);
  return problems;
}
