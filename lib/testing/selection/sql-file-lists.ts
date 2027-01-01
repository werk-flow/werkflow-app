// SQL groups whose file lists live here, so each group stays one line under
// test-groups.ts's line cap (werk-flow/werkflow-planning#502).

export const PLANNING_SQL_FILES: readonly string[] = [
  'planning_occurrences.sql',
  'planning_parked_job.sql',
  'planning_parked_job_concurrency.sql',
  'planning_dispatch.sql',
  'planning_operation_assessments.sql',
];

/** Work execution boundaries, a project's handover and its state from its jobs, the customer's decisions on work artifacts, the draft attachment and the handover's time warning (`sql:work-execution`). */
export const WORK_EXECUTION_SQL_FILES: readonly string[] = [
  'work_execution_boundaries.sql',
  'work_handover_reviewer_exit.sql',
  'work_handover_project_state.sql',
  'work_handover_project_state_concurrency.sql',
  'project_state_from_jobs.sql',
  'project_state_from_jobs_concurrency.sql',
  'project_job_locks_concurrency.sql',
  'work_artifact_customer_decisions.sql',
  'work_artifact_customer_decision_operations.sql',
  'work_artifact_signature_discard_concurrency.sql',
  'work_artifact_draft_attach.sql',
  'handover_time_warning.sql',
];

/** Asking to join, asking for the account's deletion, and deleting the login against either at the same moment (`sql:join-requests`). */
export const JOIN_REQUEST_SQL_FILES: readonly string[] = [
  'organization_join_requests.sql',
  'account_deletion.sql',
  'account_login_deletion.sql',
  'account_login_deletion_concurrency.sql',
];

/** Service boundaries, the assigned technician's Anlagen search and the Wartungsverträge (`sql:service`). */
export const SERVICE_SQL_FILES: readonly string[] = [
  'service_boundaries.sql',
  'assigned_equipment_search.sql',
  'maintenance_contracts.sql',
];

/**
 * Writes into a closed month, against its first close, the changes it misses, and the rules a
 * closed month freezes (`sql:closed-period-writes`).
 */
export const CLOSED_PERIOD_SQL_FILES: readonly string[] = [
  'closed_period_writes.sql',
  'closed_months_missing_absences.sql',
  'closed_month_changes.sql',
  'closed_month_absence_concurrency.sql',
  'first_period_close_concurrency.sql',
  'period_close_pending_corrections.sql',
  'period_close_left_out_people.sql',
  'standby_working_time_rules.sql',
  'standby_allowance_rules.sql',
];

/** Direct changes of recorded entries: an Admin's own ones, a withdrawal, a whole block, corrected time, the end at sign-out (`sql:own-time-entry-changes`). */
export const TIME_ENTRY_CHANGE_SQL_FILES: readonly string[] = [
  'own_time_entry_changes.sql',
  'manual_time_entries.sql',
  'manual_time_entries_concurrency.sql',
  'sign_out_clock_out.sql',
  'sign_out_and_open_start_concurrency.sql',
  'pending_entry_withdrawals.sql',
  'time_entry_block_saves.sql',
  'time_entry_block_saves_concurrency.sql',
  'corrected_entry_direct_changes.sql',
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
 * An offer's header, content, Positionsarten, Nachlässe, Skonto für Anzahlung,
 * sending, Annahme, conversion into work, the billing steps and the Nachträge of that
 * work, and the Abrechnungsgrundlage of work without one (`sql:offers`).
 */
export const OFFER_SQL_FILES: readonly string[] = [
  'offers.sql',
  'offers_concurrency.sql',
  'offer_sending.sql',
  'offer_position_types.sql',
  'offer_adjustments.sql',
  'offer_skonto_tiers.sql',
  'offer_acceptance.sql',
  'offer_acceptance_document.sql',
  'offer_acceptance_skonto_tier.sql',
  'offer_conversion.sql',
  'offer_conversion_concurrency.sql',
  'billing_steps.sql',
  'billing_steps_concurrency.sql',
  'work_charging_basis_skonto_tiers.sql',
  'work_charging_bases.sql',
  'work_charging_bases_concurrency.sql',
  'billing_step_time.sql',
  'billing_charging_basis.sql',
  'order_extras.sql',
  'order_changes.sql',
  'order_extra_rates.sql',
  'billing_order_changes.sql',
  'order_extras_festpreis.sql',
];

/** An invoice draft, its catalog lines, and the customer's terms it starts with (`sql:invoice-drafts`). */
export const INVOICE_DRAFT_SQL_FILES: readonly string[] = [
  'invoice_drafts.sql',
  'invoice_line_sources.sql',
  'client_payment_terms.sql',
  'invoice_billing_positions.sql',
  'invoice_billing_positions_concurrency.sql',
];

/**
 * An invoice's issue, its original, and its number series, under concurrency and as the previous release
 * calls them (`sql:invoice-issue`).
 */
export const INVOICE_ISSUE_SQL_FILES: readonly string[] = [
  'invoice_issue.sql',
  'invoice_issue_concurrency.sql',
  'invoice_number_series.sql',
  'invoice_number_series_rollback.sql',
];

/**
 * Payments on issued invoices and on supplier invoices, set-offs of credit notes, and the list of what they leave
 * open, also with two sessions at once (`sql:invoice-payments`).
 */
export const INVOICE_PAYMENT_SQL_FILES: readonly string[] = [
  'invoice_payments.sql',
  'invoice_payments_concurrency.sql',
  'open_items.sql',
  'open_items_concurrency.sql',
  'supplier_invoice_payments.sql',
  'supplier_invoice_payments_set_off.sql',
];

/** Prices of a Leistung and what an offer draws from the catalog (`sql:leistung-prices`). */
export const LEISTUNG_PRICE_SQL_FILES: readonly string[] = [
  'leistung_prices.sql',
  'client_price_conditions.sql',
  'offer_packages.sql',
  'offer_text_blocks.sql',
];

/** The account mapping and the fixed batches for the accountant, also with two sessions at once (`sql:accounting-exports`). */
export const ACCOUNTING_EXPORT_SQL_FILES: readonly string[] = [
  'accounting_accounts.sql',
  'accounting_accounts_concurrency.sql',
  'accounting_exports.sql',
  'accounting_exports_concurrency.sql',
  'accounting_months.sql',
];

/**
 * A supplier invoice's record, what its pages read and write, its comparison with orders and receipts, and its expected
 * credits, alone and with two sessions at once (`sql:supplier-invoices`).
 */
export const SUPPLIER_INVOICE_SQL_FILES: readonly string[] = [
  'supplier_invoice_comparison.sql',
  'supplier_invoice_comparison_concurrency.sql',
  'supplier_invoice_comparison_credits.sql',
  'supplier_invoice_comparison_volume.sql',
  'supplier_invoice_credit_assignment.sql',
  'supplier_invoice_pages.sql',
  'supplier_invoice_pages_volume.sql',
  'supplier_invoice_reversals.sql',
  'supplier_invoice_writes.sql',
  'supplier_invoices.sql',
  'supplier_invoices_concurrency.sql',
];

/**
 * An invoice's Storno and correction, its kind, a Schlussrechnung's deductions and Skonto für Anzahlung, who
 * issues and cancels while invoices need release, and the Admin's release list (`sql:invoice-cancel`).
 */
export const INVOICE_CANCEL_SQL_FILES: readonly string[] = [
  'invoice_cancel.sql',
  'invoice_kinds.sql',
  'invoice_final.sql',
  'invoice_final_skonto.sql',
  'invoice_release.sql',
  'invoice_release_concurrency.sql',
  'invoice_release_queue.sql',
];

/** Rate limits and WerkFlow KI's threads, turn charges, tool rows, files, approvals, drafts, notes and organization memory (`sql:rate-limits`). */
export const RATE_LIMIT_SQL_FILES: readonly string[] = [
  'rate_limits.sql',
  'ai_threads.sql',
  'ai_turn_charges.sql',
  'ai_tool_items.sql',
  'ai_thread_files.sql',
  'ai_approvals.sql',
  'ai_turn_declines_cards.sql',
  'ai_goods_receipt.sql',
  'ai_drafts.sql',
  'ai_memories.sql',
  'ai_organization_memory.sql',
];

/** Stock, its movements and counts, article prices, the supplier catalog and job material (`sql:inventory-ledger`). */
export const INVENTORY_LEDGER_SQL_FILES: readonly string[] = [
  'inventory_ledger.sql',
  'inventory_project_signals.sql',
  'inventory_transfers.sql',
  'inventory_transfers_concurrency.sql',
  'inventory_access_after_locks_concurrency.sql',
  'inventory_reservations.sql',
  'inventory_reservations_concurrency.sql',
  'inventory_purchase_orders.sql',
  'inventory_goods_receipts.sql',
  'inventory_goods_receipts_concurrency.sql',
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
  'job_material_device_line.sql',
  'job_material_planning.sql',
  'job_material_planning_concurrency.sql',
  'inventory_supplier_catalog_concurrency.sql',
  'inventory_supplier_connections.sql',
  'inventory_supplier_connections_concurrency.sql',
  'inventory_ids_baskets.sql',
  'inventory_ids_baskets_concurrency.sql',
  'inventory_ids_shop_openings.sql',
  'inventory_ids_basket_takeovers.sql',
  'inventory_ids_basket_takeovers_concurrency.sql',
];

/** A replacement's plan choices, carry, leave and end, each with its correction (`sql:equipment-replacement`). */
export const EQUIPMENT_REPLACEMENT_SQL_FILES: readonly string[] = [
  'equipment_replacement_carry_over.sql',
  'equipment_replacement_concurrency.sql',
  'maintenance_saves_concurrency.sql',
  'equipment_replacement_ends_plans.sql',
];

/** A payroll export after a failed or abandoned one, and against a reopen of its month (`sql:payroll-export-recovery`). */
export const PAYROLL_EXPORT_SQL_FILES: readonly string[] = [
  'payroll_export_recovery.sql',
  'payroll_export_reopen_concurrency.sql',
];

/** A Zeitkorrektur from filing to approval, the job its running time holds, and the jobs recorded time keeps (`sql:p1-22`). */
export const TIME_CORRECTION_SQL_FILES: readonly string[] = [
  'p1_22_time_corrections.sql',
  'open_session_past_day_addition.sql',
  'late_chain_replacement.sql',
  'time_correction_shift_end.sql',
  'clock_switch_after_correction.sql',
  'clock_open_start_of_earlier_day.sql',
  'job_completion_running_clock.sql',
  'job_delete_recorded_time.sql',
  'job_delete_recorded_time_concurrency.sql',
];

/** The clock's live segments, the job they start on or leave as it is, and the rule a captured break follows (`sql:p1-21`). */
export const TIME_SEGMENT_SQL_FILES: readonly string[] = [
  'p1_21_time_segments.sql',
  'clock_job_row_lock.sql',
  'captured_break_rule.sql',
  'late_clock_in_job_state.sql',
];
