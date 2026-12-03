// SQL groups whose file lists live here, so each group stays one line under
// test-groups.ts's line cap (werk-flow/werkflow-planning#502).

/** Service boundaries, the assigned technician's Anlagen search and the Wartungsverträge (`sql:service`). */
export const SERVICE_SQL_FILES: readonly string[] = [
  'service_boundaries.sql',
  'assigned_equipment_search.sql',
  'maintenance_contracts.sql',
];

/** A maintenance visit's due work, completion and follow-up (`sql:maintenance-visit-next-actions`). */
export const MAINTENANCE_VISIT_SQL_FILES: readonly string[] = [
  'maintenance_missed_visits.sql',
  'maintenance_visit_next_actions.sql',
  'maintenance_service_reports.sql',
  'maintenance_open_findings.sql',
  'maintenance_billing.sql',
];

/** The areas whose changes select the group. */
export const MAINTENANCE_VISIT_SQL_SCOPES: readonly string[] = ['service', 'work', 'attention', 'documents'];

/**
 * An offer's header, content, Positionsarten, Nachlässe, sending, Annahme,
 * conversion into work and the billing steps of that work (`sql:offers`).
 */
export const OFFER_SQL_FILES: readonly string[] = [
  'offers.sql',
  'offers_concurrency.sql',
  'offer_sending.sql',
  'offer_position_types.sql',
  'offer_adjustments.sql',
  'offer_acceptance.sql',
  'offer_conversion.sql',
  'offer_conversion_concurrency.sql',
  'billing_steps.sql',
  'billing_steps_concurrency.sql',
];

/** An invoice's Storno and correction, its kind, and a Schlussrechnung's deductions (`sql:invoice-cancel`). */
export const INVOICE_CANCEL_SQL_FILES: readonly string[] = [
  'invoice_cancel.sql',
  'invoice_kinds.sql',
  'invoice_final.sql',
];

/** Rate limits and WerkFlow KI's threads, turn charges, tool rows and files (`sql:rate-limits`). */
export const RATE_LIMIT_SQL_FILES: readonly string[] = [
  'rate_limits.sql',
  'ai_threads.sql',
  'ai_turn_charges.sql',
  'ai_tool_items.sql',
  'ai_thread_files.sql',
];

/** Stock, its movements and counts, article prices, the supplier catalog and job material (`sql:inventory-ledger`). */
export const INVENTORY_LEDGER_SQL_FILES: readonly string[] = [
  'inventory_ledger.sql',
  'inventory_transfers.sql',
  'inventory_transfers_concurrency.sql',
  'inventory_atomic_writes.sql',
  'inventory_import_preview.sql',
  'inventory_stock_counts.sql',
  'inventory_stock_counts_concurrency.sql',
  'inventory_article_prices.sql',
  'inventory_article_prices_concurrency.sql',
  'inventory_supplier_catalog.sql',
  'inventory_supplier_catalog_search.sql',
  'inventory_supplier_catalog_prices.sql',
  'inventory_item_units.sql',
  'inventory_item_units_concurrency.sql',
  'job_material_use.sql',
  'job_material_use_concurrency.sql',
  'job_material_retries.sql',
  'job_material_retries_concurrency.sql',
  'job_material_planning.sql',
  'job_material_planning_concurrency.sql',
  'inventory_supplier_catalog_concurrency.sql',
];
