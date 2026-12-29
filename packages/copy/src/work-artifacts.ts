import type { CUSTOMER_DECISION_TYPES } from '@werkflow/contracts/customer-decision-types';
import {
  WORK_ARTIFACT_AUTHORIZED_BY_MAX_LENGTH,
  type WorkArtifactRuleField,
} from '@werkflow/contracts/work-artifact-field-rules';
import type {
  WorkArtifactContentInput,
  WorkArtifactKind,
  WorkArtifactMeasurementUnit,
} from '@werkflow/contracts/work-artifact-types';

// How an Arbeitsnachweis names its stored values and the rules a field breaks: the web's form and
// read view and the phone's form say the same.

type Labels<Key extends keyof WorkArtifactContentInput> = Readonly<
  Record<NonNullable<WorkArtifactContentInput[Key]> & string, string>
>;

export const WORK_ARTIFACT_KIND_LABELS: Readonly<Record<WorkArtifactKind, string>> = {
  site_diary: 'Bautagebuch',
  work_report: 'Arbeitsbericht',
  measurement: 'Aufmaß',
  defect: 'Mangel',
  change_work: 'Regie-/Änderungsnachweis',
};

export const DEFECT_SEVERITY_LABELS: Labels<'defectSeverity'> = {
  low: 'Niedrig',
  medium: 'Mittel',
  high: 'Hoch',
  critical: 'Kritisch',
};
export const DEFECT_STATE_LABELS: Labels<'defectState'> = {
  open: 'Offen',
  in_progress: 'In Bearbeitung',
  resolved: 'Behoben',
};

export const WORK_ARTIFACT_UNIT_LABELS: Readonly<Record<WorkArtifactMeasurementUnit, string>> = {
  piece: 'Stk.',
  meter: 'm',
  square_meter: 'm²',
  cubic_meter: 'm³',
  liter: 'l',
  kilogram: 'kg',
  hour: 'Std.',
  flat_rate: 'Pauschale',
};

export const AUTHORIZATION_STATE_LABELS: Labels<'authorizationState'> = {
  not_requested: 'Nicht angefragt',
  requested: 'Angefragt',
  authorized: 'Autorisiert',
  rejected: 'Abgelehnt',
};
export const EXTRA_AUTHORIZATION_CHANNEL_LABELS: Labels<'authorizationChannel'> = {
  verbal: 'Mündlich',
  written_on_record: 'Schriftlich auf dem Nachweis',
};
export const EXTRA_PRICE_BASIS_LABELS: Labels<'priceBasis'> = {
  time_and_material: 'Nach Aufwand',
  agreed_price: 'Preis vereinbart',
};

const REQUIRED_MESSAGES: Readonly<Record<WorkArtifactRuleField, string>> = {
  title: 'Bitte gib einen Titel mit mindestens 3 Zeichen an.',
  workDate: 'Bitte wähle den Arbeitstag.',
  progress: 'Bitte beschreibe den Fortschritt.',
  visitStartedAt: 'Bitte gib den Beginn an.',
  visitEndedAt: 'Bitte gib das Ende an.',
  performedWork: 'Bitte beschreibe die ausgeführten Arbeiten.',
  measurementDate: 'Bitte wähle das Aufmaßdatum.',
  measurementLocation: 'Bitte gib den Aufmaßort an.',
  measurementLines: 'Bitte ergänze mindestens eine Position.',
  defectDescription: 'Bitte beschreibe den Mangel.',
  defectLocation: 'Bitte gib den Ort des Mangels an.',
  defectSeverity: 'Bitte wähle den Schweregrad.',
  changeDescription: 'Bitte beschreibe die Änderungs- oder Regiearbeit.',
  changeReason: 'Bitte gib den Grund an.',
  requestedByContext: 'Bitte gib an, wer die Arbeit angefordert hat.',
  authorizedBy: 'Bitte gib an, wer zu- oder abgesagt hat.',
  authorizationChannel: 'Bitte wähle, wie zu- oder abgesagt wurde.',
  authorizedOn: 'Bitte wähle den Tag der Zu- oder Absage.',
};
export const MEASUREMENT_LINE_MESSAGES = {
  measurementLineDescription: 'Bitte gib eine Bezeichnung an.',
  measurementLineQuantity: 'Bitte gib eine Menge über 0 an.',
};

/** Why a field of the form is refused: what a broken rule says to the person. */
export function workArtifactRuleMessage({
  field,
  code,
}: {
  field: WorkArtifactRuleField;
  code: string;
}): string {
  if (code === 'authorized_by_too_long')
    return `Bitte kürze den Namen auf höchstens ${WORK_ARTIFACT_AUTHORIZED_BY_MAX_LENGTH} Zeichen.`;
  return code === 'visit_end_must_be_after_start'
    ? 'Das Ende muss nach dem Beginn liegen.'
    : REQUIRED_MESSAGES[field];
}

export const CUSTOMER_DECISION_LABELS: Readonly<Record<(typeof CUSTOMER_DECISION_TYPES)[number], string>> = {
  customer_acknowledged: 'Bestätigt',
  customer_reserved: 'Mit Vorbehalt bestätigt',
  customer_refused: 'Abgelehnt',
};

export const WORK_ARTIFACT_LEGAL_NOTICE =
  'Die erfasste Bestätigung oder Unterschrift dokumentiert den Vorgang zu genau dieser Version. WerkFlow bestätigt damit keine besondere Rechtswirksamkeit und keine qualifizierte elektronische Signatur.';
