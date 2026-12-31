import type { Database } from '@werkflow/database-types';
import { COLUMN_LABELS } from './column-labels';

// The German names of the organization export (werk-flow/werkflow-planning#287):
// one CSV file per table and one column name per database column. The types
// make the dictionary complete: a new table or column fails the typecheck
// until it has a German name here or a reason to stay out. A column added
// after this build keeps its database name, so a migration before deployment
// or an Instant Rollback never leaves it out or fails the whole export.

type PublicTables = Database['public']['Tables'];
type TableName = keyof PublicTables & string;

/** Tables that hold no record of the organization. */
type ExcludedTable =
  // WerkFlow KI: threads are private to their author, and no admin reads
  // another person's (werk-flow/werkflow-planning#527). Runs, their cost
  // ledger and the switch are WerkFlow's own usage state, not records. An
  // approval belongs to its author's thread; the change it ran is the record.
  // A draft's provenance points into its author's thread; the offer's
  // content and history are the record.
  | 'ai_threads'
  | 'ai_thread_items'
  | 'ai_runs'
  | 'ai_run_attempts'
  | 'ai_organization_settings'
  | 'ai_thread_files'
  | 'ai_approvals'
  | 'ai_drafts'
  // A change WerkFlow KI proposed to the organization's memory is no record until an Admin or Büro
  // member takes it over, and then lives on as the document's version (#539).
  | 'ai_memory_proposals'
  // Which organization WerkFlow released its automations to: WerkFlow's own switch, no record.
  | 'automation_releases'
  // Hashes of the links and codes that open a customer's photo case: capabilities, no record.
  | 'photo_case_tokens'
  // Photos of a case: a sent one is a document of the Anfrage and in `documents`; one the customer
  // has not sent yet is not the organization's. What the photo check read is a program's reading of that document.
  | 'photo_case_files'
  // Account-wide sign-in codes of a person, no business record.
  | 'email_change_challenges'
  // Rate-limit state of a person before any membership exists.
  | 'organization_join_attempts'
  // Keyed subject hashes of the abuse limits.
  | 'rate_limit_attempts'
  // Transport signals of the live views, gone after an hour.
  | 'realtime_deletions'
  // Storage keys of files already deleted from WerkFlow.
  | 'storage_purge_queue'
  // Refused phone operations until they are settled: sync state, deleted 90 days after settlement.
  | 'field_sync_refusals'
  // A person's problem reports to WerkFlow support: no admin reads another
  // person's report (werk-flow/werkflow-planning#331).
  | 'problem_reports'
  | 'problem_report_events'
  | 'problem_report_files'
  // The reporter's live signal of a changed report: a timestamp, no record.
  | 'problem_report_signals'
  // A person's live signal that their target inputs changed: ids and a timestamp, no record.
  | 'employment_target_signals'
  // The assignee's live job page signal: ids and a timestamp, no business record.
  | 'job_equipment_signals'
  // Inventory view invalidation: organization id and timestamp, no business record.
  | 'inventory_page_signals'
  // Billing review invalidation: organization id and timestamp, no business record.
  | 'billing_review_signals'
  // Open items invalidation: organization id and timestamp, no business record.
  | 'open_item_signals'
  // Leistung invalidation: the Leistung's id and a timestamp, no business record.
  | 'leistung_signals'
  // Profile invalidation contains only ids and a timestamp.
  | 'profile_signals'
  // The read index of each approved correction: the span of each person's
  // facts, derived from the snapshots `time_correction_applications` exports.
  | 'time_correction_application_spans'
  // The paying account's billing state, not the organization's records.
  | 'subscriptions'
  // The file plan and part state of earlier exports, whose archives are gone
  // after seven days; one row per file would grow every export by the last.
  // Their history stays in `organization_exports` and `organization_export_events`.
  | 'organization_export_files'
  | 'organization_export_parts'
  // Idempotency keys of report drafts a phone sent; the revision each one
  // wrote is in `work_artifact_revisions`.
  | 'work_artifact_draft_operations'
  // The staged lines of a wholesaler delivery: a working copy of the files,
  // dropped once taken over; the catalog holds what was taken over.
  | 'inventory_supplier_catalog_import_lines'
  // The organization's wholesaler logins: sealed credentials for WerkFlow's
  // own calls, not a record; no copy leaves the server (werk-flow/werkflow-planning#756).
  | 'inventory_supplier_connections'
  // A timestamp that tells an open „Großhändler“ page to read again.
  | 'inventory_supplier_connection_signals'
  // Delivery state of Stripe's signals to WerkFlow's own billing: event ids,
  // no record of the organization.
  | 'werkflow_billing_signals'
  // Resend's delivery signals, once per Svix id: message ids and the owning
  // ledger, no record of the organization.
  | 'resend_webhook_events'
  // WerkFlow's own delivery state of its billing mails and alarms; the
  // Admin sees the mails on the billing page.
  | 'werkflow_billing_mails'
  // WerkFlow's daily comparison runs with Stripe: counts, no organization.
  | 'werkflow_billing_reconciliations'
  // WerkFlow's own invoices to the organization: WerkFlow's books, which the
  // Admin downloads on the billing page (werk-flow/werkflow-planning#252).
  | 'werkflow_invoices'
  // WerkFlow's own billing state of the organization (Stripe ids and status),
  // the contract's record, not the organization's work.
  | 'werkflow_subscriptions'
  // A timestamp that tells the Admin's open billing page to read again.
  | 'werkflow_billing_page_signals';

export type ExportTable = Exclude<TableName, ExcludedTable>;
type ColumnOf<Table extends ExportTable> = keyof PublicTables[Table]['Row'] & string;
type ExportColumn = { [Table in ExportTable]: ColumnOf<Table> }[ExportTable];

/** Capability secrets: a join code or an invite code admits a person to the organization, a hook token returns a basket. */
const SECRET_COLUMNS = {
  organizations: ['unique_code'],
  organization_invites: ['invite_code'],
  // The SHA-256 of a shop's one-time return address; useless once used or expired, kept out anyway.
  inventory_ids_baskets: ['token_hash'],
} satisfies { [Table in ExportTable]?: readonly ColumnOf<Table>[] };
type SecretColumn = (typeof SECRET_COLUMNS)[keyof typeof SECRET_COLUMNS][number];
/**
 * Columns no code reads any more, kept until a later release drops them: their frozen values would
 * mislead, so the export leaves them out. R4's number series moved to invoice_number_series.
 */
const RETIRED_COLUMNS = {
  // A global profile has no organization. Only the Realtime filter needs this empty column.
  profiles: ['organization_id'],
  invoice_settings: [
    'number_prefix',
    'number_with_year',
    'number_min_digits',
    'next_number',
    'number_year',
    'first_issued_at',
  ],
} satisfies { [Table in ExportTable]?: readonly ColumnOf<Table>[] };
/** Every column the export writes: each column of an exported table but the secrets. */
export type LabeledColumn = Exclude<ExportColumn, SecretColumn>;

/** The CSV file of each exported table, without its folder and extension. */
export const TABLE_FILES: Record<ExportTable, string> = {
  account_deletion_requests: 'Kontolöschungen_Anfragen',
  accounting_export_events: 'Buchhaltung_Übergaben_Verlauf',
  accounting_export_facts: 'Buchhaltung_Übergaben_Belege',
  accounting_export_items: 'Buchhaltung_Übergaben_Buchungen',
  accounting_export_partners: 'Buchhaltung_Übergaben_Kunden_und_Lieferanten',
  accounting_exports: 'Buchhaltung_Übergaben',
  accounting_mapping_accounts: 'Buchhaltung_Zuordnung_Konten',
  accounting_mapping_versions: 'Buchhaltung_Zuordnung_Fassungen',
  accounting_partner_accounts: 'Buchhaltung_Kunden_und_Lieferantenkonten',
  // Only the organization's documents: a person's note stays private like their threads (#538, #539).
  ai_memories: 'KI_Wissen_des_Betriebs',
  ai_memory_versions: 'KI_Wissen_des_Betriebs_Fassungen',
  attention_events: 'Hinweise_Ereignisse',
  attention_read_states: 'Hinweise_Lesestatus',
  billing_step_positions: 'Abrechnungsschritte_Positionen',
  billing_steps: 'Abrechnungsschritte',
  client_communication_preference_events: 'Kunden_Kontaktwünsche_Ereignisse',
  client_communication_preferences: 'Kunden_Kontaktwünsche',
  client_communication_settings: 'Kunden_Kommunikationseinstellungen',
  client_contacts: 'Kunden_Ansprechpartner',
  client_follow_up_events: 'Kunden_Wiedervorlagen_Ereignisse',
  client_master_events: 'Kunden_Stammdaten_Ereignisse',
  client_follow_ups: 'Kunden_Wiedervorlagen',
  client_request_events: 'Anfragen_Ereignisse',
  client_requests: 'Anfragen',
  client_payment_terms: 'Kunden_Zahlungsbedingungen',
  client_price_condition_leistungen: 'Kunden_Konditionen_Leistungspreise',
  client_price_conditions: 'Kunden_Konditionen',
  client_site_roles: 'Kunden_Objektrollen',
  client_sites: 'Kunden_Standorte',
  clients: 'Kunden',
  company_document_profile_events: 'Firmenangaben_Ereignisse',
  company_document_profiles: 'Firmenangaben',
  document_audit_events: 'Dokumente_Protokoll',
  document_deliveries: 'Dokumente_Versand',
  document_delivery_events: 'Dokumente_Versand_Verlauf',
  document_folders: 'Dokumente_Ordner',
  document_links: 'Dokumente_Verknüpfungen',
  document_versions: 'Dokumente_Versionen',
  documents: 'Dokumente',
  employee_capabilities: 'Mitarbeiter_Qualifikationen',
  employee_earlier_employments: 'Mitarbeiter_Frühere_Beschäftigungen',
  employee_record_events: 'Mitarbeiter_Ereignisse',
  employee_records: 'Mitarbeiter',
  employment_conditions: 'Mitarbeiter_Beschäftigungsbedingungen',
  entry_change_requests: 'Zeiterfassung_Änderungsanträge',
  installed_equipment: 'Anlagen',
  installed_equipment_event_links: 'Anlagen_Ereignisverknüpfungen',
  installed_equipment_events: 'Anlagen_Ereignisse',
  installed_equipment_identifiers: 'Anlagen_Kennungen',
  installed_equipment_work_links: 'Anlagen_Arbeitsverknüpfungen',
  inventory_asset_instances: 'Lager_Einzelstücke',
  inventory_audit_events: 'Lager_Protokoll',
  inventory_categories: 'Lager_Kategorien',
  inventory_ids_baskets: 'Lager_Shop_Warenkörbe',
  inventory_import_batches: 'Lager_Importe',
  inventory_item_barcodes: 'Lager_Barcodes',
  inventory_item_prices: 'Lager_Artikelpreise',
  inventory_item_suppliers: 'Lager_Artikellieferanten',
  inventory_items: 'Lager_Artikel',
  inventory_locations: 'Lager_Lagerorte',
  inventory_movements: 'Lager_Bewegungen',
  inventory_goods_receipt_lines: 'Lager_Wareneingangspositionen',
  inventory_goods_receipt_originals: 'Lager_Wareneingangsbelege',
  inventory_goods_receipts: 'Lager_Wareneingänge',
  inventory_purchase_order_lines: 'Lager_Bestellpositionen',
  inventory_purchase_orders: 'Lager_Bestellungen',
  inventory_reservation_events: 'Lager_Reservierungsverlauf',
  inventory_reservations: 'Lager_Reservierungen',
  inventory_stock_count_lines: 'Lager_Zählpositionen',
  inventory_stock_counts: 'Lager_Zählungen',
  inventory_stock_levels: 'Lager_Bestände',
  inventory_supplier_catalog_articles: 'Lager_Großhandelskatalog',
  inventory_supplier_catalog_imports: 'Lager_Großhandelsimporte',
  inventory_supplier_rebate_groups: 'Lager_Rabattgruppen',
  inventory_supplier_rebates: 'Lager_Rabatte',
  inventory_suppliers: 'Lager_Lieferanten',
  invoice_allowances: 'Rechnungen_Skonto_für_Anzahlung',
  invoice_deductions: 'Rechnungen_Abzüge',
  invoice_events: 'Rechnungen_Verlauf',
  invoice_kind_series: 'Rechnungen_Nummernkreise_je_Art',
  invoice_lines: 'Rechnungen_Positionen',
  invoice_number_series: 'Rechnungen_Nummernkreise',
  invoice_payments: 'Rechnungen_Zahlungen',
  invoice_settings: 'Rechnungen_Einstellungen',
  invoices: 'Rechnungen',
  job_assignments: 'Aufträge_Zuweisungen',
  job_capability_requirement_origins: 'Aufträge_Qualifikationsanforderungen_Herkunft',
  job_capability_requirements: 'Aufträge_Qualifikationsanforderungen',
  job_instruction_item_dependencies: 'Aufträge_Arbeitsschritte_Abhängigkeiten',
  job_instruction_item_events: 'Aufträge_Arbeitsschritte_Ereignisse',
  job_instruction_item_evidence_fulfillments: 'Aufträge_Arbeitsschritte_Nachweise',
  job_instruction_item_evidence_requirements: 'Aufträge_Arbeitsschritte_Nachweisanforderungen',
  job_instruction_items: 'Aufträge_Arbeitsschritte',
  job_material_lines: 'Aufträge_Material',
  job_material_use_events: 'Aufträge_Material_Verbrauch',
  job_qualification_assessments: 'Aufträge_Qualifikationsprüfungen',
  job_visit_reports: 'Aufträge_Besuchsmeldungen',
  jobs: 'Aufträge',
  leistung_price_versions: 'Leistungen_Preise',
  leistungen: 'Leistungen',
  maintenance_coverage_events: 'Wartungsverträge_Ereignisse',
  maintenance_billing_decisions: 'Wartungsabrechnungsentscheidungen',
  maintenance_coverages: 'Wartungsverträge',
  maintenance_due_evidence_links: 'Wartungen_Nachweisverknüpfungen',
  maintenance_due_work: 'Wartungen_Fällige_Arbeiten',
  maintenance_due_work_events: 'Wartungen_Fällige_Arbeiten_Ereignisse',
  maintenance_plan_events: 'Wartungspläne_Ereignisse',
  maintenance_plan_revision_equipment: 'Wartungspläne_Anlagen',
  maintenance_plan_revisions: 'Wartungspläne_Fassungen',
  maintenance_plans: 'Wartungspläne',
  maintenance_service_case_links: 'Wartungen_Servicefälle',
  maintenance_service_reports: 'Wartungen_Serviceberichte',
  maintenance_visit_finding_resolutions: 'Wartungen_Befunde_geschlossen',
  maintenance_visit_findings: 'Wartungen_Befunde',
  offer_acceptance_documents: 'Angebote_Annahmen_Belege',
  offer_acceptance_withdrawals: 'Angebote_Annahmen_zurückgenommen',
  offer_acceptances: 'Angebote_Annahmen',
  offer_events: 'Angebote_Verlauf',
  offer_package_lines: 'Leistungspakete_Zeilen',
  offer_package_versions: 'Leistungspakete_Fassungen',
  offer_packages: 'Leistungspakete',
  offer_positions: 'Angebote_Positionen',
  offer_revisions: 'Angebote_Revisionen',
  offer_sections: 'Angebote_Titel',
  offer_text_blocks: 'Textbausteine',
  offers: 'Angebote',
  on_call_shift_events: 'Bereitschaften_Ereignisse',
  on_call_shift_members: 'Bereitschaften_Personen',
  on_call_shifts: 'Bereitschaften',
  order_change_lines: 'Nachtragsumfänge_Zeilen',
  order_extra_events: 'Nachträge_Verlauf',
  order_extra_offers: 'Nachtragsangebote',
  order_extra_rate_agreements: 'Nachträge_nach_Aufwand',
  order_extras: 'Nachträge',
  order_lines: 'Auftragsumfänge_Zeilen',
  orders: 'Auftragsumfänge',
  organization_capabilities: 'Organisation_Qualifikationen',
  organization_closure_days: 'Organisation_Schließtage',
  organization_export_events: 'Datenexporte_Protokoll',
  organization_exports: 'Datenexporte',
  organization_invites: 'Organisation_Einladungen',
  organization_join_requests: 'Organisation_Beitrittsanfragen',
  organization_members: 'Organisation_Mitglieder',
  organization_qualification_settings: 'Organisation_Qualifikationseinstellungen',
  organization_responsibility_assignments: 'Zuständigkeiten_Zuweisungen',
  organization_responsibility_configurations: 'Zuständigkeiten',
  organization_responsibility_delegations: 'Zuständigkeiten_Vertretungen',
  organization_responsibility_events: 'Zuständigkeiten_Ereignisse',
  organization_settings: 'Organisation_Einstellungen',
  organization_user_preferences: 'Organisation_Persönliche_Einstellungen',
  organizations: 'Organisation',
  payroll_code_mappings: 'Lohnexport_Lohnarten',
  payroll_employee_mappings: 'Lohnexport_Personalnummern',
  payroll_export_events: 'Lohnexporte_Ereignisse',
  payroll_exports: 'Lohnexporte',
  payroll_mapping_profiles: 'Lohnexport_Zuordnungen',
  payroll_mapping_versions: 'Lohnexport_Zuordnungen_Fassungen',
  personnel_access_lifecycles: 'Personal_Zugang',
  personnel_access_transitions: 'Personal_Zugang_Änderungen',
  personnel_acknowledgements: 'Personal_Bestätigungen',
  personnel_document_releases: 'Personal_Dokumentfreigaben',
  personnel_documents: 'Personal_Dokumente',
  personnel_employment_lifecycles: 'Personal_Beschäftigung',
  personnel_employment_transitions: 'Personal_Beschäftigung_Änderungen',
  personnel_lifecycle_operations: 'Personal_Vorgänge',
  personnel_onboarding_plans: 'Personal_Einarbeitungspläne',
  personnel_onboarding_requirements: 'Personal_Einarbeitung_Anforderungen',
  personnel_onboarding_template_items: 'Personal_Einarbeitungsvorlagen_Punkte',
  personnel_onboarding_template_versions: 'Personal_Einarbeitungsvorlagen_Fassungen',
  personnel_onboarding_templates: 'Personal_Einarbeitungsvorlagen',
  personnel_requirement_references: 'Personal_Anforderungen_Verweise',
  photo_case_rounds: 'Fotos_vor_der_Fahrt_Nachgereicht',
  photo_cases: 'Fotos_vor_der_Fahrt',
  planning_customer_commitment_events: 'Planung_Kundenzusagen_Ereignisse',
  planning_customer_commitments: 'Planung_Kundenzusagen',
  planning_dispatch_acknowledgements: 'Planung_Einsatzbestätigungen',
  planning_dispatch_events: 'Planung_Einsätze_Ereignisse',
  planning_dispatch_recipients: 'Planung_Einsätze_Empfänger',
  planning_dispatch_revisions: 'Planung_Einsätze_Fassungen',
  planning_dispatches: 'Planung_Einsätze',
  planning_events: 'Planung_Ereignisse',
  planning_occurrence_assessments: 'Planung_Termine_Prüfungen',
  planning_occurrence_assignments: 'Planung_Termine_Zuweisungen',
  planning_occurrences: 'Planung_Termine',
  planning_operation_assessments: 'Planung_Vorgangsprüfungen',
  planning_series: 'Planung_Serien',
  profiles: 'Personen',
  projects: 'Projekte',
  qualification_events: 'Qualifikationen_Ereignisse',
  school_days: 'Berufsschultage',
  service_case_equipment_links: 'Servicefälle_Anlagen',
  service_case_events: 'Servicefälle_Ereignisse',
  service_case_evidence_links: 'Servicefälle_Nachweise',
  service_case_relations: 'Servicefälle_Beziehungen',
  service_cases: 'Servicefälle',
  sickness_report_events: 'Krankmeldungen_Ereignisse',
  sickness_reports: 'Krankmeldungen',
  site_access_proposals: 'Kunden_Zugangsvorschläge',
  standby_allowance_rules: 'Zeiterfassung_Bereitschaftspauschale',
  standby_working_time_rules: 'Zeiterfassung_Bereitschaftsregel',
  supplier_credit_set_offs: 'Eingangsrechnungen_Verrechnungen',
  supplier_expected_credit_entries: 'Eingangsrechnungen_Gutschriften_Verlauf',
  supplier_expected_credits: 'Eingangsrechnungen_Erwartete_Gutschriften',
  supplier_invoice_events: 'Eingangsrechnungen_Verlauf',
  supplier_invoice_lines: 'Eingangsrechnungen_Positionen',
  supplier_invoice_orders: 'Eingangsrechnungen_Bestellungen',
  supplier_invoice_revisions: 'Eingangsrechnungen_Fassungen',
  supplier_invoice_taxes: 'Eingangsrechnungen_Umsatzsteuer',
  supplier_invoices: 'Eingangsrechnungen',
  team_events: 'Teams_Ereignisse',
  team_memberships: 'Teams_Mitglieder',
  teams: 'Teams',
  time_account_adjustment_events: 'Zeitkonten_Korrekturen_Ereignisse',
  time_account_adjustment_requests: 'Zeitkonten_Korrekturen',
  time_account_events: 'Zeitkonten_Buchungen',
  time_account_opening_corrections: 'Zeitkonten_Eröffnungskorrekturen',
  time_account_policies: 'Zeitkonten_Regeln',
  time_account_policy_assignments: 'Zeitkonten_Regeln_Zuweisungen',
  time_account_policy_credit_rules: 'Zeitkonten_Regeln_Anrechnung',
  time_account_policy_supplement_rules: 'Zeitkonten_Regeln_Zuschläge',
  time_account_policy_versions: 'Zeitkonten_Regeln_Fassungen',
  time_account_policy_warning_rules: 'Zeitkonten_Regeln_Warnungen',
  time_accounts: 'Zeitkonten',
  time_correction_applications: 'Zeitkorrekturen_Anwendungen',
  time_correction_events: 'Zeitkorrekturen_Ereignisse',
  time_correction_request_revisions: 'Zeitkorrekturen_Fassungen',
  time_correction_request_sources: 'Zeitkorrekturen_Quellen',
  time_correction_requests: 'Zeitkorrekturen',
  time_entries: 'Zeiterfassung_Buchungen',
  time_entry_audit_events: 'Zeiterfassung_Protokoll',
  time_entry_withdrawals: 'Zeiterfassung_Rücknahmen',
  time_operations: 'Zeiterfassung_Vorgänge',
  time_period_calculations: 'Perioden_Berechnungen',
  time_period_close_versions: 'Perioden_Abschlüsse',
  time_period_daily_results: 'Perioden_Tagesergebnisse',
  time_period_employee_results: 'Perioden_Mitarbeiterergebnisse',
  time_period_events: 'Perioden_Ereignisse',
  time_period_finding_decisions: 'Perioden_Befunde_Entscheidungen',
  time_period_findings: 'Perioden_Befunde',
  time_period_result_sources: 'Perioden_Ergebnisquellen',
  time_periods: 'Perioden',
  time_segment_events: 'Zeiterfassung_Abschnitte_Ereignisse',
  time_segments: 'Zeiterfassung_Abschnitte',
  time_sessions: 'Zeiterfassung_Sitzungen',
  time_timeline_revisions: 'Zeiterfassung_Zeitleistenstände',
  vacation_request_events: 'Urlaubsanträge_Ereignisse',
  vacation_requests: 'Urlaubsanträge',
  work_artifact_actions: 'Arbeitsnachweise_Aktionen',
  work_artifact_change_details: 'Arbeitsnachweise_Änderungen',
  work_artifact_defect_details: 'Arbeitsnachweise_Mängel',
  work_artifact_measurement_lines: 'Arbeitsnachweise_Messwerte',
  work_artifact_revision_documents: 'Arbeitsnachweise_Fassungen_Dokumente',
  work_artifact_revision_sources: 'Arbeitsnachweise_Fassungen_Quellen',
  work_artifact_revisions: 'Arbeitsnachweise_Fassungen',
  work_artifact_signature_uploads: 'Arbeitsnachweise_Unterschriften',
  work_artifacts: 'Arbeitsnachweise',
  work_billing_parties: 'Arbeit_Auftraggeber_und_Rechnungsempfänger',
  work_blocker_events: 'Arbeit_Hindernisse_Ereignisse',
  work_blockers: 'Arbeit_Hindernisse',
  work_charging_bases: 'Arbeit_Abrechnungsgrundlagen',
  work_dependencies: 'Arbeit_Abhängigkeiten',
  work_dependency_events: 'Arbeit_Abhängigkeiten_Ereignisse',
  work_execution_events: 'Arbeit_Ausführung_Ereignisse',
  work_handover_draft_items: 'Übergaben_Entwurf',
  work_handover_events: 'Übergaben_Ereignisse',
  work_handover_packages: 'Übergaben',
  work_handover_release_items: 'Übergaben_Freigaben_Inhalte',
  work_handover_releases: 'Übergaben_Freigaben',
  work_leads: 'Projektleitungen',
  work_request_entries: 'Arbeit_Hinzugefügte_Anfragen',
  work_schedules: 'Arbeitszeitmodelle',
  work_template_applications: 'Arbeitsvorlagen_Anwendungen',
  work_template_capability_requirements: 'Arbeitsvorlagen_Qualifikationsanforderungen',
  work_template_events: 'Arbeitsvorlagen_Ereignisse',
  work_template_item_dependencies: 'Arbeitsvorlagen_Schritte_Abhängigkeiten',
  work_template_item_evidence_requirements: 'Arbeitsvorlagen_Schritte_Nachweisanforderungen',
  work_template_items: 'Arbeitsvorlagen_Schritte',
  work_template_material_lines: 'Arbeitsvorlagen_Material',
  work_template_versions: 'Arbeitsvorlagen_Fassungen',
  work_templates: 'Arbeitsvorlagen',
};

function isExportTable(name: string): name is ExportTable {
  return Object.hasOwn(TABLE_FILES, name);
}

/** Every table the export writes, in name order. */
export const EXPORT_TABLES: readonly ExportTable[] = Object.keys(TABLE_FILES).filter(isExportTable).sort();

function isLabeledColumn(name: string): name is keyof typeof COLUMN_LABELS {
  return Object.hasOwn(COLUMN_LABELS, name);
}

/** Whether `lists` names `column` of `table`. */
function listed(lists: Record<string, readonly string[]>, table: ExportTable, column: string): boolean {
  return Object.entries(lists).some(
    ([listedTable, columns]) => listedTable === table && columns.some((name) => name === column),
  );
}

/**
 * Labels for a column that means something else in one table than in the
 * dictionary: `order_id` is a job scope elsewhere, a wholesaler order here.
 */
const TABLE_COLUMN_LABELS: Partial<Record<ExportTable, Readonly<Record<string, string>>>> = {
  accounting_export_events: { export_id: 'Übergabe (ID)' },
  accounting_export_facts: { export_id: 'Übergabe (ID)' },
  accounting_export_items: { export_id: 'Übergabe (ID)' },
  accounting_export_partners: { export_id: 'Übergabe (ID)' },
  inventory_goods_receipt_lines: { order_line_id: 'Bestellposition (ID)' },
  inventory_goods_receipts: { order_id: 'Bestellung (ID)' },
  inventory_ids_baskets: { order_id: 'Bestellung (ID)' },
  inventory_purchase_order_lines: { order_id: 'Bestellung (ID)' },
  supplier_credit_set_offs: { reverses_id: 'Zurückgenommene Verrechnung (ID)' },
  supplier_expected_credit_entries: { reverses_id: 'Zurückgenommener Eintrag (ID)' },
  supplier_invoice_lines: {
    price_quantity: 'Preismenge (angegebene Einheit)',
    unit_price_cents: 'Nettopreis je Preismenge (Cent)',
  },
  supplier_invoice_orders: { order_id: 'Bestellung (ID)', reverses_id: 'Zurückgenommene Zuordnung (ID)' },
};

/** One exported column: its database name and its label. */
export type ExportedColumn = { column: string; label: string };

/**
 * The exported columns of a table, in table order, without secrets or retired
 * columns. A column newer than the build's dictionary keeps its database name.
 */
export function exportedColumns(table: ExportTable, columns: readonly string[]): ExportedColumn[] {
  return columns.flatMap((column) => {
    if (listed(SECRET_COLUMNS, table, column) || listed(RETIRED_COLUMNS, table, column)) return [];
    const tableLabels = TABLE_COLUMN_LABELS[table];
    const tableLabel = tableLabels && Object.hasOwn(tableLabels, column) ? tableLabels[column] : undefined;
    if (tableLabel) return [{ column, label: tableLabel }];
    return [{ column, label: isLabeledColumn(column) ? COLUMN_LABELS[column] : column }];
  });
}
