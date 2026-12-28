// The one home of the Realtime table list. The provider subscribes to
// these organization-filtered business tables plus the deletion
// transport below. The parity check
// (scripts/check-realtime-parity.ts) diffs them against the database's
// supabase_realtime publication and replica-identity state, and the
// RealtimeTable type derives from this array so list and type cannot drift.
export const REALTIME_TABLES = [
  'time_entries',
  'time_sessions',
  'time_segments',
  'entry_change_requests',
  'time_correction_requests',
  'time_account_policies',
  'time_account_policy_assignments',
  'time_accounts',
  'time_account_adjustment_requests',
  'time_periods',
  'payroll_exports',
  'organization_exports',
  'organization_invites',
  'organization_join_requests',
  'account_deletion_requests',
  'organization_members',
  'organization_settings',
  'ai_organization_settings',
  'ai_memories',
  'profile_signals',
  'employee_records',
  'personnel_access_lifecycles',
  'personnel_employment_lifecycles',
  'personnel_documents',
  'personnel_document_releases',
  'personnel_onboarding_templates',
  'personnel_onboarding_plans',
  'personnel_onboarding_requirements',
  'employment_conditions',
  // The person's own signal that their entry or exit date or employment
  // conditions changed: ids only, since they may not read those rows.
  'employment_target_signals',
  'work_schedules',
  'organization_closure_days',
  'vacation_requests',
  'sickness_reports',
  'school_days',
  'teams',
  'team_memberships',
  'organization_capabilities',
  'employee_capabilities',
  'organization_qualification_settings',
  'job_capability_requirements',
  'attention_read_states',
  'organization_responsibility_configurations',
  'organization_responsibility_assignments',
  'organization_responsibility_delegations',
  'clients',
  'client_contacts',
  'client_sites',
  'client_site_roles',
  'offers',
  'offer_text_blocks',
  'invoices',
  'document_deliveries',
  'site_access_proposals',
  'job_visit_reports',
  'client_requests',
  // The phone work the server refused, and its settlement: Admin's and Büro's Aufgaben.
  'field_sync_refusals',
  'client_follow_ups',
  'client_communication_settings',
  'client_communication_preferences',
  'maintenance_coverages',
  'maintenance_plans',
  'maintenance_due_work',
  'on_call_shifts',
  'installed_equipment',
  'job_equipment_signals',
  'service_cases',
  'jobs',
  'projects',
  'job_assignments',
  'planning_series',
  'planning_occurrences',
  'planning_occurrence_assignments',
  'planning_dispatches',
  'planning_dispatch_recipients',
  'planning_dispatch_acknowledgements',
  'planning_customer_commitments',
  'work_blockers',
  'work_dependencies',
  'job_instruction_items',
  'job_instruction_item_evidence_fulfillments',
  'work_artifacts',
  'work_handover_packages',
  'work_leads',
  'work_templates',
  'work_template_versions',
  'work_template_applications',
  'document_folders',
  'documents',
  'document_links',
  'document_audit_events',
  'document_versions',
  'inventory_categories',
  'inventory_locations',
  'inventory_suppliers',
  'inventory_items',
  'inventory_item_barcodes',
  'inventory_stock_levels',
  'inventory_page_signals',
  'inventory_import_batches',
  'inventory_stock_counts',
  'job_material_lines',
  'inventory_movements',
  'inventory_asset_instances',
  'problem_report_signals',
  // The billing page's signal: a change of WerkFlow's subscription or invoices reaches the Admin's open page.
  'werkflow_billing_page_signals',
  // The „Großhändler“ page's signal: a saved or removed wholesaler login reaches Admin's and Büro's open page.
  'inventory_supplier_connection_signals',
  // The billing review's signal: every saved billing step reaches Admin's and Büro's open „Abrechnung prüfen“.
  'billing_review_signals',
  // A Leistung's signal: its change or new price reaches Admin's and Büro's open Leistungen page and customer page.
  'leistung_signals',
  // „Eingang“, „Offene Posten“ and „Buchhaltung“ share this office-only signal. Supplier events, payments,
  // set-offs, expected credits, mappings, partner accounts and handovers stay unpublished.
  'open_item_signals',
  // „Fotos vor der Fahrt“: a customer's step moves the open chart of Admin and Büro.
  'photo_cases',
] as const;

export type RealtimeTable = (typeof REALTIME_TABLES)[number];

// Transport-only INSERTs become business-table DELETE invalidations. It is not
// a domain table and must never be exposed as a consumer subscription target.
export const REALTIME_DELETION_TABLE = 'realtime_deletions';
// Published but no longer subscribed. Remove this exception when the release
// that still subscribes to profiles has been replaced and profiles leaves the publication.
export const PUBLISHED_ONLY_TABLE = 'profiles';
export const REALTIME_PUBLISHED_TABLES = [
  ...REALTIME_TABLES,
  REALTIME_DELETION_TABLE,
  PUBLISHED_ONLY_TABLE,
] as const;

// Published tables whose every row belongs to one person, delivered only to
// that person by a select-own policy. They carry no deletion notice: a notice
// reaches every member of the organization (realtime_deletions), so it would
// tell them of another person's row. A row a person must hear of losing is
// kept and cleared instead (a target signal whose record lost its login); the
// rest leave only with the person's membership, profile or organization,
// which no open view needs to hear of.
// `bun run realtime:check` fails while a listed table carries the trigger.
export const OWN_USER_REALTIME_TABLES: readonly RealtimeTable[] = [
  'problem_report_signals',
  'employment_target_signals',
  'job_equipment_signals',
  'ai_memories',
];

// Published tables whose DEFAULT replica identity is already minimal:
// organization_settings, organization_qualification_settings and
// ai_organization_settings have organization_id as their primary key; profiles has no organization
// column at all. Every other published table uses the committed
// unique (id, organization_id) index. Raw DELETE delivery is disabled; these
// identities retain the minimal logical-decoding contract for other changes.
export const DEFAULT_IDENTITY_REALTIME_TABLES: readonly (typeof REALTIME_PUBLISHED_TABLES)[number][] = [
  PUBLISHED_ONLY_TABLE,
  'organization_settings',
  'organization_qualification_settings',
  'ai_organization_settings',
];

// Published tables whose every row version carries its transaction's start
// time: `updated_at` defaults to now() and an enabled BEFORE UPDATE row
// trigger sets it to now(). All rows one transaction writes share that stamp,
// so an event of such a table names the transaction it came from
// (lib/realtime/own-writes.ts). `bun run realtime:check` fails while a listed
// table lacks the default or the trigger.
export const TRANSACTION_STAMPED_TABLES: readonly RealtimeTable[] = [
  'ai_organization_settings',
  'billing_review_signals',
  'client_communication_preferences',
  'client_communication_settings',
  'client_contacts',
  'client_follow_ups',
  'client_requests',
  'client_site_roles',
  'client_sites',
  'clients',
  'document_folders',
  'documents',
  'employee_capabilities',
  'employee_records',
  'employment_conditions',
  'inventory_asset_instances',
  'inventory_categories',
  'inventory_items',
  'inventory_locations',
  'inventory_stock_levels',
  'inventory_suppliers',
  'job_capability_requirements',
  'job_instruction_items',
  'job_material_lines',
  'jobs',
  'leistung_signals',
  'offer_text_blocks',
  'offers',
  'on_call_shifts',
  'open_item_signals',
  'organization_capabilities',
  'organization_exports',
  'organization_qualification_settings',
  'organization_responsibility_delegations',
  'payroll_exports',
  'personnel_access_lifecycles',
  'personnel_documents',
  'personnel_employment_lifecycles',
  'personnel_onboarding_plans',
  'personnel_onboarding_requirements',
  'personnel_onboarding_templates',
  'planning_occurrences',
  'planning_series',
  'projects',
  'sickness_reports',
  'site_access_proposals',
  'team_memberships',
  'teams',
  'time_account_adjustment_requests',
  'time_account_policies',
  'time_accounts',
  'time_correction_requests',
  'time_entries',
  'time_periods',
  'vacation_requests',
  'work_leads',
  'work_schedules',
];
