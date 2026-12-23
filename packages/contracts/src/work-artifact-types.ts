// What an Arbeitsnachweis holds, without a schema, so a browser module that only needs its kinds or
// types loads no zod; work-artifact-draft.ts parses it. The enum values are written out, because this
// package never depends on the generated database types: the web app's
// lib/work-artifacts/contract-enums.test.ts fails `typecheck` when one differs from the database.

export const WORK_ARTIFACT_KINDS = [
  'site_diary',
  'work_report',
  'measurement',
  'defect',
  'change_work',
] as const;

export const WORK_ARTIFACT_MEASUREMENT_UNITS = [
  'piece',
  'meter',
  'square_meter',
  'cubic_meter',
  'liter',
  'kilogram',
  'hour',
  'flat_rate',
] as const;

export const WORK_ARTIFACT_AUTHORIZATION_CHANNELS = ['verbal', 'written_on_record'] as const;

export const WORK_ARTIFACT_PRICE_BASES = ['time_and_material', 'agreed_price'] as const;

export type WorkArtifactKind = (typeof WORK_ARTIFACT_KINDS)[number];
export type WorkArtifactVisibility = 'internal_only' | 'customer_facing';
export type WorkArtifactMeasurementUnit = (typeof WORK_ARTIFACT_MEASUREMENT_UNITS)[number];

export type MeasurementLineInput = {
  id?: string;
  description: string;
  location?: string;
  quantity: string;
  unit: WorkArtifactMeasurementUnit;
  note?: string;
};

export type WorkArtifactContentInput = {
  siteId?: string;
  instructionItemId?: string;
  summary?: string;
  customerStatement?: string;
  requiresCustomerResponse?: boolean;
  requiresSignature?: boolean;
  workDate?: string;
  progress?: string;
  peoplePresent?: string;
  weatherConditions?: string;
  siteConditions?: string;
  deliveries?: string;
  impediments?: string;
  decisions?: string;
  notableEvents?: string;
  visitStartedAt?: string;
  visitEndedAt?: string;
  performedWork?: string;
  outstandingWork?: string;
  materialsSummary?: string;
  nextVisitAt?: string;
  measurementDate?: string;
  measurementLocation?: string;
  measurementNotes?: string;
  measurementLines?: MeasurementLineInput[];
  defectDescription?: string;
  defectSeverity?: 'low' | 'medium' | 'high' | 'critical';
  defectLocation?: string;
  responsibleEmployeeRecordId?: string;
  responsibilityContext?: string;
  dueDate?: string;
  defectState?: 'open' | 'in_progress' | 'resolved';
  proposedResolution?: string;
  resolutionSummary?: string;
  changeDescription?: string;
  changeReason?: string;
  requestedByContext?: string;
  expectedLaborMinutes?: string;
  actualLaborMinutes?: string;
  expectedMaterialSummary?: string;
  actualMaterialSummary?: string;
  authorizationState?: 'not_requested' | 'requested' | 'authorized' | 'rejected';
  /** Who authorized or refused it for the customer, how and on which day, as recorded on site. */
  authorizedBy?: string;
  authorizationChannel?: (typeof WORK_ARTIFACT_AUTHORIZATION_CHANNELS)[number];
  authorizedOn?: string;
  /** How it will be charged; never an amount, which only the office enters on the Nachtrag. */
  priceBasis?: (typeof WORK_ARTIFACT_PRICE_BASES)[number];
  scheduleImpact?: string;
};

/** The rows of the organization a report draft names besides its job, as `not_found` names the one it does not hold. */
export const WORK_ARTIFACT_DRAFT_REFERENCES = [
  'siteId',
  'instructionItemId',
  'responsibleEmployeeRecordId',
] as const satisfies ReadonlyArray<keyof WorkArtifactContentInput>;
export type WorkArtifactDraftReference = (typeof WORK_ARTIFACT_DRAFT_REFERENCES)[number];

/** The most photos one report draft carries from a phone (field sync `work_artifact.draft`). */
export const WORK_ARTIFACT_DRAFT_PHOTO_LIMIT = 20;
