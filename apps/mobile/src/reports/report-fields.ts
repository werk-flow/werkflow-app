import type { WorkArtifactContentInput, WorkArtifactKind } from '@werkflow/contracts/work-artifact-types';
import {
  AUTHORIZATION_STATE_LABELS,
  DEFECT_SEVERITY_LABELS,
  DEFECT_STATE_LABELS,
  EXTRA_AUTHORIZATION_CHANNEL_LABELS,
  EXTRA_PRICE_BASIS_LABELS,
} from '@werkflow/copy/work-artifacts';

// The fields of an Arbeitsnachweis in the web form's order and words (components/auftraege/artifacts/).
// lib/conventions/phone-report-words.test.ts compares both. The positions of an Aufmaß have their own list.

type ContentKey = Exclude<keyof WorkArtifactContentInput, 'measurementLines'>;
/** What the person typed, by field. A `moment` keeps its time under `<key>.time`. */
export type ReportTexts = Readonly<Record<string, string>>;

export type ReportField = {
  key: ContentKey | 'title' | 'capturedAt';
  label: string;
  hint?: string;
  /** Whether the field is there at all. One that is not is not sent. */
  when?: (texts: ReportTexts) => boolean;
} & (
  | { type: 'line' | 'text'; max: number }
  | { type: 'minutes' | 'day' | 'moment' | 'check' }
  | { type: 'choice'; options: Readonly<Record<string, string>>; initial: string }
);

const line = (key: ReportField['key'], label: string, max = 5000): ReportField => ({
  key,
  label,
  type: 'line',
  max,
});
const text = (key: ReportField['key'], label: string, max = 5000): ReportField => ({
  key,
  label,
  type: 'text',
  max,
});
const answered = ({ authorizationState }: ReportTexts): boolean =>
  authorizationState === 'authorized' || authorizationState === 'rejected';

/** Of every kind, before its own fields. */
export const COMMON_FIELDS: readonly ReportField[] = [
  line('title', 'Titel', 160),
  { key: 'capturedAt', label: 'Erfasst am', type: 'moment' },
  text('summary', 'Zusammenfassung'),
];

export const KIND_FIELDS: Readonly<Record<WorkArtifactKind, readonly ReportField[]>> = {
  site_diary: [
    { key: 'workDate', label: 'Arbeitstag', type: 'day' },
    text('progress', 'Fortschritt'),
    line('peoplePresent', 'Anwesende Personen'),
    line('weatherConditions', 'Wetter'),
    text('siteConditions', 'Bedingungen vor Ort'),
    text('deliveries', 'Lieferungen'),
    text('impediments', 'Behinderungen'),
    text('decisions', 'Entscheidungen'),
    text('notableEvents', 'Besondere Ereignisse'),
  ],
  work_report: [
    { key: 'visitStartedAt', label: 'Beginn', type: 'moment' },
    { key: 'visitEndedAt', label: 'Ende', type: 'moment' },
    text('performedWork', 'Ausgeführte Arbeiten'),
    text('outstandingWork', 'Offene Arbeiten'),
    text('materialsSummary', 'Materialhinweise'),
    { key: 'nextVisitAt', label: 'Nächster Besuch', type: 'moment' },
  ],
  measurement: [
    { key: 'measurementDate', label: 'Aufmaßdatum', type: 'day' },
    line('measurementLocation', 'Aufmaßort', 500),
    text('measurementNotes', 'Aufmaßhinweise'),
  ],
  defect: [
    text('defectDescription', 'Mangelbeschreibung'),
    line('defectLocation', 'Ort', 500),
    {
      key: 'defectSeverity',
      label: 'Schweregrad',
      type: 'choice',
      options: DEFECT_SEVERITY_LABELS,
      initial: 'medium',
    },
    { key: 'dueDate', label: 'Fällig am', type: 'day' },
    { key: 'defectState', label: 'Status', type: 'choice', options: DEFECT_STATE_LABELS, initial: 'open' },
    line('responsibilityContext', 'Zuständigkeit', 1000),
    text('proposedResolution', 'Vorgeschlagene Lösung'),
    { ...text('resolutionSummary', 'Behebung'), when: ({ defectState }) => defectState === 'resolved' },
  ],
  change_work: [
    text('changeDescription', 'Änderungs-/Regiearbeit'),
    text('changeReason', 'Grund', 2000),
    line('requestedByContext', 'Angefordert durch', 500),
    { key: 'expectedLaborMinutes', label: 'Erwartete Arbeitsminuten', type: 'minutes' },
    { key: 'actualLaborMinutes', label: 'Tatsächliche Arbeitsminuten', type: 'minutes' },
    text('expectedMaterialSummary', 'Erwartetes Material'),
    text('actualMaterialSummary', 'Tatsächliches Material'),
    {
      key: 'authorizationState',
      label: 'Autorisierungsstand',
      type: 'choice',
      options: AUTHORIZATION_STATE_LABELS,
      initial: 'not_requested',
    },
    { ...line('authorizedBy', 'Von wem', 200), when: answered },
    {
      key: 'authorizationChannel',
      label: 'Wie',
      type: 'choice',
      options: EXTRA_AUTHORIZATION_CHANNEL_LABELS,
      initial: '',
      when: answered,
    },
    { key: 'authorizedOn', label: 'Am', type: 'day', when: answered },
    {
      key: 'priceBasis',
      label: 'Abrechnung',
      hint: 'Den Betrag trägt das Büro ein.',
      type: 'choice',
      options: { '': 'Noch offen', ...EXTRA_PRICE_BASIS_LABELS },
      initial: '',
    },
    text('scheduleImpact', 'Terminauswirkung'),
  ],
};

/** Only of a report the customer gets to see. */
export const CUSTOMER_FIELDS: readonly ReportField[] = [
  text('customerStatement', 'Kundenaussage'),
  { key: 'requiresCustomerResponse', label: 'Kundenentscheidung erforderlich', type: 'check' },
  { key: 'requiresSignature', label: 'Unterschrift erforderlich', type: 'check' },
];
