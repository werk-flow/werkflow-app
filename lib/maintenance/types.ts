import type { ActionResult } from '@/lib/action-result';
import type { ManagerAssigneeOption } from '@/lib/members/manager-assignees';
import type { Database } from '@werkflow/database-types';

export const MAINTENANCE_COVERAGE_STATUSES = [
  'active',
  'suspended',
  'terminated',
] as const satisfies readonly Database['public']['Enums']['maintenance_coverage_status'][];

export const MAINTENANCE_SCOPE_OUTCOMES = [
  'complete',
  'partial',
  'unresolved',
] as const satisfies readonly Database['public']['Enums']['maintenance_scope_outcome'][];

export const MAINTENANCE_NEXT_DUE_BASES = [
  'planned_due_date',
  'actual_completion_date',
] as const satisfies readonly Database['public']['Enums']['maintenance_next_due_basis'][];

/** The reasons a manager records for a visit that did not happen; `job_cancelled` is recorded by the job's cancellation. */
export const MAINTENANCE_MISSED_VISIT_REASONS = [
  'customer_absent',
  'customer_cancelled',
  'postponed',
  'other',
] as const satisfies readonly Database['public']['Enums']['maintenance_missed_visit_reason'][];

/** What follows a partial or unresolved visit; every action but `none` has an owner and a target date. */
export const MAINTENANCE_NEXT_ACTIONS = [
  'return_visit',
  'warranty_check',
  'offer_replacement',
  'none',
] as const satisfies readonly Database['public']['Enums']['maintenance_next_action'][];

export type MaintenanceNextAction = (typeof MAINTENANCE_NEXT_ACTIONS)[number];

export const MAINTENANCE_NEXT_ACTION_LABELS: Record<MaintenanceNextAction, string> = {
  return_visit: 'Rückkehr',
  warranty_check: 'Garantieprüfung',
  offer_replacement: 'Austausch anbieten',
  none: 'Keine',
};

export type MaintenanceMissedVisitReason = (typeof MAINTENANCE_MISSED_VISIT_REASONS)[number];

export const MAINTENANCE_MISSED_VISIT_REASON_LABELS: Record<MaintenanceMissedVisitReason, string> = {
  customer_absent: 'Kunde nicht angetroffen',
  customer_cancelled: 'Abgesagt',
  postponed: 'Verschoben',
  other: 'Anderer Grund',
};

export type MaintenancePlanStatus = Database['public']['Enums']['maintenance_plan_status'];
export type MaintenanceCoverageStatus = Database['public']['Enums']['maintenance_coverage_status'];
export type MaintenanceDueStatus = Database['public']['Enums']['maintenance_due_status'];
export type MaintenanceScopeOutcome = Database['public']['Enums']['maintenance_scope_outcome'];
export type MaintenanceNextDueBasis = Database['public']['Enums']['maintenance_next_due_basis'];
export type MaintenanceRenewalSignal = 'unknown' | 'scheduled' | 'due_soon' | 'overdue';

export const MAINTENANCE_PLAN_STATUS_LABELS: Record<MaintenancePlanStatus, string> = {
  draft: 'Entwurf',
  active: 'Aktiv',
  suspended: 'Pausiert',
  terminated: 'Beendet',
};

export const MAINTENANCE_COVERAGE_STATUS_LABELS: Record<MaintenanceCoverageStatus, string> = {
  active: 'Aktiv',
  suspended: 'Pausiert',
  terminated: 'Beendet',
};

export const MAINTENANCE_DUE_STATUS_LABELS: Record<MaintenanceDueStatus, string> = {
  open: 'Offen',
  visit_created: 'Auftrag angelegt',
  completed: 'Abgeschlossen',
  skipped: 'Übersprungen',
  cancelled: 'Abgesagt',
  superseded: 'Ersetzt',
};

export const MAINTENANCE_SCOPE_OUTCOME_LABELS: Record<MaintenanceScopeOutcome, string> = {
  complete: 'Erledigt',
  partial: 'Teilweise erledigt',
  unresolved: 'Nicht erledigt',
};

export const MAINTENANCE_NEXT_DUE_BASIS_LABELS: Record<MaintenanceNextDueBasis, string> = {
  planned_due_date: 'Ab geplantem Fälligkeitsdatum',
  actual_completion_date: 'Ab tatsächlichem Abschluss',
};

export const MAINTENANCE_RENEWAL_SIGNAL_LABELS: Record<MaintenanceRenewalSignal, string> = {
  unknown: 'Frist nicht festgelegt',
  scheduled: 'Prüfung vorgemerkt',
  due_soon: 'Prüfung bald fällig',
  overdue: 'Prüfung überfällig',
};

export type MaintenanceEquipmentOption = {
  id: string;
  equipmentNumber: string;
  name: string;
};

export type MaintenanceTemplateOption = {
  versionId: string;
  name: string;
  versionNumber: number;
};

export type MaintenanceCoverageItem = {
  id: string;
  coverageNumber: string;
  clientId: string;
  clientName: string;
  /** Null: the contract covers every Einsatzort of its customer. */
  siteId: string | null;
  siteName: string | null;
  reference: string | null;
  description: string | null;
  status: MaintenanceCoverageStatus;
  validFrom: string | null;
  validUntil: string | null;
  noticeDate: string | null;
  renewalDate: string | null;
  reviewDueDate: string | null;
  operationalNote: string | null;
  renewalSignal: MaintenanceRenewalSignal;
  /** The contract's active, unarchived plans. */
  runningPlanCount: number;
  version: number;
};

/** A coverage the plan editor can reference; the catalog lists every coverage of the organization. */
export type MaintenancePlanItem = {
  id: string;
  planNumber: string;
  clientId: string;
  clientName: string;
  siteId: string;
  siteName: string;
  maintenanceCoverageId: string | null;
  coverageNumber: string | null;
  status: MaintenancePlanStatus;
  version: number;
  archivedAt: string | null;
  generationThroughDate: string | null;
  revisionId: string;
  revisionNumber: number;
  templateVersionId: string;
  templateName: string;
  effectiveFromDate: string;
  firstDueDate: string;
  intervalMonths: number;
  dueWindowBeforeDays: number;
  dueWindowAfterDays: number;
  plannedDurationMinutes: number;
  nextDueBasis: MaintenanceNextDueBasis;
  operationalInstructions: string | null;
  overlapReason: string | null;
  equipment: MaintenanceEquipmentOption[];
  openDueCount: number;
  nextDueDate: string | null;
};

export type MaintenanceDueItem = {
  id: string;
  planId: string;
  planNumber: string;
  clientId: string;
  clientName: string;
  siteId: string;
  siteName: string;
  dueDate: string;
  windowStartDate: string;
  windowEndDate: string;
  status: MaintenanceDueStatus;
  jobId: string | null;
  jobNumber: string | null;
  /** The visit job has a scheduled visit, wherever the office planned it. */
  hasScheduledVisit: boolean;
  /** A parked visit job takes no visit until it goes back into the schedule. */
  jobParked: boolean;
  scopeOutcome: MaintenanceScopeOutcome | null;
  completedOn: string | null;
  exceptionReason: string | null;
  version: number;
  /** Still owed and due before today in Berlin (`isMaintenanceDueOverdue`). */
  overdue: boolean;
  equipment: MaintenanceEquipmentOption[];
  /** The plan's current planned visit duration, the default of the scheduling step. */
  plannedDurationMinutes: number;
};

export type MaintenanceEvidenceOption = {
  revisionId: string;
  title: string;
  revisionNumber: number;
};

/** A list's matching rows before the page boundary, and whether the organization has any row at all. */
type MaintenanceListTotal = { total: number; hasAny: boolean };

export type MaintenanceWorkspace = {
  /** One page of each list; the totals count every matching row of the organization. */
  plans: MaintenancePlanItem[];
  dueWork: MaintenanceDueItem[];
  coverages: MaintenanceCoverageItem[];
  totals: Record<'plans' | 'coverages', MaintenanceListTotal> & {
    /** `total` counts the shown filter; `overdue` the overdue rows the search matches. */
    due: MaintenanceListTotal & { overdue: number };
  };
  currentActorId: string;
};

/**
 * The workspace's small, complete catalogs: published job templates and the
 * people who may own a follow-up. The page reads them once, outside the live
 * refresh of the lists. Customers, sites, equipment, coverages and service
 * cases are searched or read per chosen customer instead.
 */
export type MaintenanceCatalogs = {
  templates: MaintenanceTemplateOption[];
  followUpOwners: ManagerAssigneeOption[];
};

export type MaintenancePlanInput = {
  planId: string;
  revisionId: string;
  clientId: string;
  siteId: string;
  maintenanceCoverageId?: string | null;
  status: Extract<MaintenancePlanStatus, 'draft' | 'active'>;
  templateVersionId: string;
  effectiveFromDate: string;
  firstDueDate: string;
  intervalMonths: number;
  dueWindowBeforeDays: number;
  dueWindowAfterDays: number;
  plannedDurationMinutes: number;
  nextDueBasis: MaintenanceNextDueBasis;
  operationalInstructions?: string | null;
  overlapReason?: string | null;
  reason: string;
  equipmentIds: string[];
  idempotencyKey: string;
};

export type MaintenanceCoverageInput = {
  coverageId: string;
  clientId: string;
  /** Null: the contract covers every Einsatzort of its customer. */
  siteId: string | null;
  reference?: string | null;
  description?: string | null;
  status: MaintenanceCoverageStatus;
  validFrom?: string | null;
  validUntil?: string | null;
  noticeDate?: string | null;
  renewalDate?: string | null;
  reviewDueDate?: string | null;
  operationalNote?: string | null;
  idempotencyKey: string;
};

export type FieldMaintenanceContext = {
  planNumber: string;
  dueDate: string;
  windowStartDate: string;
  windowEndDate: string;
  templateName: string;
  templateVersionNumber: number;
  operationalInstructions: string | null;
  equipment: MaintenanceEquipmentOption[];
};

export type MaintenanceActionResult = ActionResult;

export type MaintenanceWorkspaceResult = ActionResult<{ workspace: MaintenanceWorkspace }>;

export type MaintenanceCatalogsResult = ActionResult<{ catalogs: MaintenanceCatalogs }>;
