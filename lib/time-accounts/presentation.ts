import { UNCALCULATED_CAUSE_LABELS } from '@werkflow/copy/time-account';

export { formatMinutes, formatPeriod, PERIOD_STATE_LABELS } from '@werkflow/copy/time-account';

export const FINDING_LABELS: Readonly<Record<TimeFindingKind, string>> = {
  ...UNCALCULATED_CAUSE_LABELS,
  missing_schedule: 'Arbeitsplan fehlt',
  open_session: 'Laufende Zeiterfassung',
  recovery_session: 'Zeiterfassung muss geklärt werden',
  missing_clock: 'Fehlende Buchung',
  overlap: 'Überlappende Zeiten',
  time_outside_employment: 'Zeit außerhalb der Beschäftigung',
  pending_correction: 'Offene Zeitkorrektur',
  pending_time: 'Nachgetragene Zeit wartet auf Freigabe',
  left_since_close: 'Nicht mehr in diesem Monat',
  absence_conflict: 'Abwesenheitskonflikt',
  unallocated_time: 'Zeit ohne Zuordnung',
  positive_overtime: 'Positive Mehrarbeit',
  stale_calculation: 'Berechnung ist veraltet',
  break_duration: 'Pausenregel prüfen',
  daily_duration: 'Tagesarbeitszeit prüfen',
  rest_duration: 'Ruhezeit prüfen',
  night_work: 'Nachtarbeit',
  sunday_work: 'Sonntagsarbeit',
  public_holiday_work: 'Feiertagsarbeit',
};

export const FINDING_DECISION_LABELS: Readonly<Record<TimeFindingDecision, string>> = {
  acknowledged: 'Bestätigt',
  approved: 'Freigegeben',
  rejected: 'Abgelehnt',
};

export const PAYROLL_EXPORT_STATE_LABELS: Readonly<Record<PayrollExportState, string>> = {
  requested: 'Angefordert',
  generating: 'Wird erstellt',
  ready: 'Bereit',
  failed: 'Fehlgeschlagen',
  superseded: 'Ersetzt',
};
import type { Database } from '@werkflow/database-types';

export type TimePeriodState = Database['public']['Enums']['time_period_state'];
export type TimeFindingKind = Database['public']['Enums']['time_period_finding_kind'];
export type TimeFindingDecision = Database['public']['Enums']['time_period_finding_decision'];
export type PayrollExportState = Database['public']['Enums']['payroll_export_state'];

/** The kinds a balance changes by, as the dialog offers them and an open request names its own. */
export const ADJUSTMENT_KIND_LABELS = {
  manual_adjustment: 'Korrektur',
  expiry: 'Verfall',
  payout: 'Auszahlung',
} as const satisfies Record<
  Database['public']['Tables']['time_account_adjustment_requests']['Row']['adjustment_kind'],
  string
>;

export const PREPARE_PERIOD = 'Periode vorbereiten';
