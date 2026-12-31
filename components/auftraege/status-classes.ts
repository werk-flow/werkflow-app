import type { AccountingMonth } from '@/lib/accounting/months-read';
import type { StoppedStatus } from '@werkflow/copy/field-sync';
import type { CalendarDispatchState, CapacityState } from '@/lib/calendar/board';
import type { CommunicationPreferenceState } from '@/lib/customer-relationships/types';
import type { DeliveryState } from '@/lib/delivery/delivery-types';
import type { DispatchRecipientDerivedState, ReadinessDimension } from '@/lib/dispatch/types';
import type { IdsBasketDetail } from '@/lib/ids/basket-schemas';
import type { ArticlePriceState } from '@/lib/inventory/article-terms-format';
import type { PurchaseOrderState } from '@/lib/inventory/order-schemas';
import type { InventoryStockStatus, JobMaterialStatus } from '@/lib/inventory/types';
import type { InvoiceStatus } from '@/lib/invoices/types';
import type { IncomingState } from '@/lib/incoming-invoices/list';
import type { OfferStatus } from '@/lib/offers/types';
import type { ShiftPhase } from '@/lib/on-call/rules';
import type { PartState } from '@/lib/org-export/view';
import type { AccessState, EmploymentState } from '@/lib/personnel/types';
import type { ProblemReportBucket, ProblemReportStatus } from '@/lib/problem-reports/types';
import type { CoverageStatus } from '@/lib/qualifications/types';
import type { DelegationWindowState } from '@/lib/responsibilities/delegation-window';
import type { SiteAccessProposalStatus } from '@/lib/site-access-proposals/types';
import type { ClockActivityTone } from '@/lib/time-tracking/clock-day-summary';
import type { VacationRequestStatus } from '@/lib/vacation/types';
import type { SubscriptionState } from '@/lib/werkflow-billing/billing-view';
import type { Database } from '@werkflow/database-types';
import type { AiApprovalState } from '@/lib/ai/thread-types';

// The one map from a state to its family. `StatusPill` (components/ui/badge.tsx) draws it and
// takes a domain with its state, so no screen can pick a colour or a glyph. Type imports only: every page
// downloads this file with the shell, so the German words stay with their domains.

type Enums = Database['public']['Enums'];

// A family is one colour, one glyph and one meaning. The word in the pill may fit its place. The glyphs
// are drawn by `app/globals.css`, so a pill needs no extra element and no page downloads an icon.
const FAMILIES = {
  /** Nothing has happened yet. */
  open: ['glyph-open', 'bg-neutral-soft text-neutral-soft-foreground'],
  /** It has a date. */
  planned: ['glyph-planned', 'bg-info-soft text-info-soft-foreground'],
  /** Someone or something is at it right now. */
  running: ['glyph-running', 'bg-ongoing-soft text-ongoing-soft-foreground'],
  /** Interrupted, or it waits for somebody. */
  waiting: ['glyph-waiting', 'bg-warning-soft text-warning-soft-foreground'],
  /** Nothing is left to do. */
  done: ['glyph-done', 'bg-success-soft text-success-soft-foreground'],
  /** Set aside on purpose, without a date. */
  parked: ['glyph-parked', 'bg-parked-soft text-parked-soft-foreground'],
  /** It goes wrong or did not go through: somebody has to look at it soon. */
  problem: ['glyph-problem', 'bg-destructive-soft text-destructive-soft-foreground'],
} as const;

/**
 * No family, so no glyph: a kind, a number, a version, whether something is in force or no longer is,
 * or a state that nobody knows.
 */
const QUIET = 'bg-neutral-soft text-neutral-soft-foreground';

export type StatusFamily = keyof typeof FAMILIES;
type Family = StatusFamily | 'quiet';

/**
 * A family's glyph in its colours, or `glyph` in them: a marker's own sign on the family's disc. An empty
 * one leaves the colours alone, because the `glyph` class without a mask paints a filled square.
 */
export function familyColor(family: StatusFamily, glyph: string = FAMILIES[family][0]): string {
  return `${glyph && `glyph ${glyph} `}${FAMILIES[family][1]}`;
}

/** Every domain whose states show as a pill, with its states. A new state fails the map below. */
export type StatusStates = {
  /** The work state wins over the legacy `job` and `project` status wherever both exist. */
  work: Enums['work_execution_state'] | 'unknown';
  job: Enums['job_status'];
  project: Enums['project_status'];
  /** „Hoch“ is a marker (`jobPriorityMark`). */
  priority: Exclude<Enums['job_priority'], 'hoch'>;
  planning: 'planned' | 'unplanned';
  startReadiness: 'ready' | 'not_ready' | 'unplanned' | 'unknown';
  readinessCheck: ReadinessDimension['state'];
  blocker: Enums['work_blocker_kind'];
  qualificationCoverage: CoverageStatus;
  instruction: 'done';
  artifact: Enums['work_artifact_status'];
  /** An Arbeitsnachweis that is only on this device. */
  deviceDraft: 'on_device' | 'sending' | 'not_sent' | 'no_access' | 'unreadable';
  handover: Enums['work_handover_package_state'] | 'missing';
  extraPrice: Enums['order_extra_price_status'];
  extraDecision: Enums['order_extra_decision'];
  extraLead: Enums['order_extra_lead_state'];
  /** What the Abrechnungsprüfung has left of a source. */
  billingReview: 'open' | 'reviewed' | 'credit' | 'over_reviewed';
  siteAccessProposal: SiteAccessProposalStatus;
  /** What a maintenance visit achieved. */
  maintenanceOutcome: Enums['maintenance_scope_outcome'];
  /** A received shop basket: ordered in the shop, or only a basket the office still orders. */
  /** `unklar`: the shop did not say whether it ordered. */
  shopBasket: IdsBasketDetail['returnKind'] | 'unklar';
  request: Enums['request_status'];
  /** „Hoch“ and „Notfall“ are markers. */
  requestUrgency: Exclude<Enums['request_urgency'], 'hoch' | 'notfall'>;

  // Angebote, Rechnungen and what both bill from
  offer: OfferStatus | 'expired';
  offerAcceptance: 'late' | 'withdrawn';
  offerRevision: 'replaced';
  /** What WerkFlow KI drafted and no person has taken over yet. */
  aiDraft: 'draft';
  /** A change WerkFlow KI proposed that waits for its author to confirm it. */
  aiApproval: 'pending';
  /** A price or a customer's terms, on their own time line. */
  priceVersion: 'aktuell' | 'kommend' | 'frueher' | 'ersetzt';
  articlePrice: ArticlePriceState;
  archive: 'archived';
  workTemplate: 'draft' | 'published' | 'archived';
  accountingHandover: AccountingMonth['state'];
  invoice: InvoiceStatus | 'submitted';
  incomingInvoice: IncomingState;
  invoiceSource: 'archived';
  invoiceSeries: 'inactive';
  delivery: DeliveryState;

  // Inventar
  supplierReference: 'preferred';
  articleUnit: 'check';
  stock: InventoryStockStatus;
  jobMaterial: JobMaterialStatus;
  jobMaterialTake: 'unplanned' | 'reservation_shortened';
  materialQuantity: 'planned' | 'booked' | 'billable';
  purchaseOrder: PurchaseOrderState;
  stockCount: 'open' | 'booked';
  importRow: 'rejected' | 'missing_location' | 'new' | 'existing';

  // Kalender
  calendarVisit: Enums['planning_occurrence_status'];
  calendarDispatch: CalendarDispatchState;
  dispatchRecipient: DispatchRecipientDerivedState;
  onCallShift: ShiftPhase;

  // Kunden
  communicationPreference: CommunicationPreferenceState;

  // Mitarbeiter
  invitation: Enums['invite_status'];
  employment: EmploymentState;
  employmentLifecycle: Enums['personnel_employment_state'] | 'not_set_up';
  access: AccessState;
  organizationAccess: Enums['personnel_access_state'];
  requirement: Enums['personnel_requirement_state'];
  onboardingTemplate: Enums['personnel_template_state'];
  ownQualification: 'valid' | 'future' | 'expired';
  presence: 'working' | 'working_pending' | 'on_break' | 'clocked_out' | 'unknown';
  /** A dated version of someone's employment terms or work schedule. */
  validity: 'current' | 'scheduled' | 'past';
  sickness: 'reported' | 'cancelled';
  schoolDays: 'active' | 'ended' | 'cancelled';
  delegation: DelegationWindowState;
  responsibility: 'held' | 'not_held';

  // Service
  maintenancePlan: Enums['maintenance_plan_status'] | 'archived';
  maintenanceCoverage: Enums['maintenance_coverage_status'];
  maintenanceDue: Enums['maintenance_due_status'];
  serviceCase: Enums['service_case_status'];
  contractRenewal: 'done';

  // Einstellungen and WerkFlow support
  subscription: SubscriptionState['kind'];
  exportPart: PartState | 'building';
  wholesalerAccess: 'set_up' | 'missing';
  problemReport: ProblemReportStatus;
  problemReportBucket: ProblemReportBucket;

  // Zeiterfassung
  /** The clock events on this device; `set_aside` is a chain that only the person can delete. „Konflikt“ is a marker. */
  clockEvent: Exclude<StoppedStatus, 'conflict'> | 'pending' | 'set_aside';
  timeEntry: Enums['time_entry_status'] | 'draft';
  timeCorrection: Enums['time_correction_status'];
  timePeriod: Enums['time_period_state'];
  timePolicy: 'in_force' | 'planned';
  vacation: VacationRequestStatus;
};

export type StatusDomain = keyof StatusStates;

const STATUS_FAMILIES: { readonly [D in StatusDomain]: Readonly<Record<StatusStates[D], Family>> } = {
  work: {
    not_started: 'open',
    in_progress: 'running',
    interrupted: 'waiting',
    // The work is finished; the handover to the office is what is missing.
    execution_complete: 'waiting',
    handed_over: 'done',
    cancelled: 'problem',
    unknown: 'quiet',
  },
  job: { nicht_bearbeitet: 'open', in_bearbeitung: 'running', fertig: 'done', geparkt: 'parked' },
  project: { nicht_begonnen: 'open', in_bearbeitung: 'running', abgeschlossen: 'done', geparkt: 'parked' },
  priority: { niedrig: 'quiet', mittel: 'quiet' },
  planning: { planned: 'planned', unplanned: 'open' },
  startReadiness: { ready: 'done', not_ready: 'waiting', unplanned: 'open', unknown: 'quiet' },
  readinessCheck: { ok: 'done', warning: 'waiting', unknown: 'quiet' },
  blocker: { blocker: 'problem', parking: 'parked' },
  qualificationCoverage: {
    covered: 'done',
    unconfirmed: 'waiting',
    expired: 'problem',
    not_yet_valid: 'planned',
    // Nobody assigned holds it, the weakest coverage there is: somebody has to record it or plan someone else.
    missing: 'waiting',
  },
  instruction: { done: 'done' },
  artifact: {
    draft: 'open',
    submitted: 'waiting',
    approved: 'done',
    rejected: 'problem',
    correction_requested: 'waiting',
    voided: 'problem',
  },
  deviceDraft: {
    on_device: 'open',
    sending: 'running',
    not_sent: 'problem',
    no_access: 'problem',
    unreadable: 'problem',
  },
  handover: { missing: 'open', draft: 'open', released: 'done', reopened: 'waiting' },
  extraPrice: { unpriced: 'open', priced: 'waiting', agreed: 'done', disputed: 'problem' },
  extraDecision: { open: 'open', released: 'done', declined: 'problem' },
  extraLead: { reported: 'waiting', confirmed: 'done', returned: 'waiting', withdrawn: 'quiet' },
  billingReview: { open: 'open', reviewed: 'done', credit: 'waiting', over_reviewed: 'problem' },
  siteAccessProposal: { open: 'waiting', accepted: 'done', rejected: 'problem' },
  // A visit that left work behind waits for the next one.
  maintenanceOutcome: { complete: 'done', partial: 'waiting', unresolved: 'waiting' },
  shopBasket: { bestellt: 'waiting', warenkorb: 'open', unklar: 'open' },
  request: {
    offen: 'open',
    in_klaerung: 'waiting',
    umgewandelt: 'done',
    geschlossen: 'done',
    hinzugefuegt: 'done',
  },
  requestUrgency: { niedrig: 'quiet', normal: 'quiet' },

  offer: {
    entwurf: 'open',
    gesendet: 'waiting',
    angenommen: 'done',
    abgelehnt: 'problem',
    zurueckgezogen: 'quiet',
    expired: 'problem',
  },
  offerAcceptance: { late: 'waiting', withdrawn: 'quiet' },
  offerRevision: { replaced: 'quiet' },
  aiDraft: { draft: 'open' },
  aiApproval: { pending: 'waiting' },
  priceVersion: { aktuell: 'quiet', kommend: 'planned', frueher: 'quiet', ersetzt: 'quiet' },
  articlePrice: { current: 'quiet', upcoming: 'planned', earlier: 'quiet' },
  archive: { archived: 'quiet' },
  workTemplate: { draft: 'open', published: 'quiet', archived: 'quiet' },
  accountingHandover: {
    open: 'open',
    draft: 'waiting',
    handed_over: 'waiting',
    accepted: 'done',
    rejected: 'problem',
    replaced: 'quiet',
  },
  invoice: { entwurf: 'open', submitted: 'waiting', ausgestellt: 'done', storniert: 'problem' },
  incomingInvoice: { to_check: 'waiting', approved: 'done', disputed: 'problem', rejected: 'problem' },
  invoiceSource: { archived: 'quiet' },
  invoiceSeries: { inactive: 'quiet' },
  delivery: { sending: 'running', sent: 'done', failed: 'problem' },

  supplierReference: { preferred: 'quiet' },
  articleUnit: { check: 'waiting' },
  stock: { in_stock: 'done', low_stock: 'waiting', shortfall: 'problem', out_of_stock: 'problem' },
  // Planned material is a need, with or without a date: nobody has taken it yet.
  jobMaterial: {
    planned: 'open',
    partially_taken: 'waiting',
    taken: 'done',
    returned: 'done',
    cancelled: 'problem',
  },
  jobMaterialTake: { unplanned: 'quiet', reservation_shortened: 'waiting' },
  materialQuantity: { planned: 'quiet', booked: 'quiet', billable: 'quiet' },
  // What is ordered waits for its delivery.
  purchaseOrder: {
    warenkorb: 'open',
    bestellt: 'waiting',
    teilweise_geliefert: 'waiting',
    geliefert: 'done',
    storniert: 'problem',
  },
  stockCount: { open: 'open', booked: 'done' },
  importRow: { rejected: 'problem', missing_location: 'waiting', new: 'open', existing: 'quiet' },

  calendarVisit: { scheduled: 'planned', skipped: 'quiet', cancelled: 'problem' },
  // A sent visit has its date, whether or not somebody confirmed it. Without a login nobody can confirm.
  calendarDispatch: {
    nicht_gesendet: 'open',
    ausstehend: 'planned',
    bestaetigt: 'planned',
    uebernommen: 'planned',
    rueckfrage: 'waiting',
    nicht_moeglich: 'quiet',
  },
  // One person's answer to it.
  dispatchRecipient: {
    ausstehend: 'waiting',
    bestaetigt: 'planned',
    uebernommen: 'planned',
    rueckfrage: 'waiting',
    nicht_moeglich: 'quiet',
  },
  onCallShift: { running: 'running', planned: 'planned', over: 'done', cancelled: 'problem' },

  // „Nicht erlaubt“ has to stop the person who is about to write or call.
  communicationPreference: { allowed: 'quiet', disallowed: 'problem', unknown: 'quiet' },

  invitation: { pending: 'waiting', accepted: 'done', expired: 'problem', cancelled: 'problem' },
  employment: { aktiv: 'quiet', geplant: 'planned', ausgeschieden: 'quiet' },
  // A planned exit has its date, as a planned entry has.
  employmentLifecycle: {
    planned: 'planned',
    active: 'quiet',
    notice: 'planned',
    inactive: 'quiet',
    exited: 'quiet',
    not_set_up: 'open',
  },
  access: { mit_zugang: 'quiet', eingeladen: 'waiting', ohne_zugang: 'quiet' },
  organizationAccess: {
    not_configured: 'open',
    scheduled: 'planned',
    active: 'quiet',
    suspended: 'problem',
    ended: 'quiet',
  },
  // A waived requirement must not look fulfilled.
  requirement: {
    missing: 'open',
    pending: 'open',
    fulfilled: 'done',
    blocked: 'problem',
    waived: 'quiet',
    cancelled: 'problem',
  },
  onboardingTemplate: { draft: 'open', published: 'quiet', archived: 'quiet' },
  ownQualification: { valid: 'quiet', future: 'planned', expired: 'problem' },
  presence: {
    working: 'running',
    working_pending: 'waiting',
    on_break: 'waiting',
    clocked_out: 'quiet',
    unknown: 'quiet',
  },
  validity: { current: 'quiet', scheduled: 'planned', past: 'quiet' },
  sickness: { reported: 'quiet', cancelled: 'problem' },
  schoolDays: { active: 'quiet', ended: 'quiet', cancelled: 'problem' },
  delegation: { planned: 'planned', active: 'quiet', ended: 'quiet', removed: 'quiet' },
  responsibility: { held: 'quiet', not_held: 'quiet' },

  maintenancePlan: {
    draft: 'open',
    active: 'quiet',
    suspended: 'parked',
    terminated: 'quiet',
    archived: 'quiet',
  },
  maintenanceCoverage: { active: 'quiet', suspended: 'parked', terminated: 'quiet' },
  maintenanceDue: {
    open: 'open',
    // Its job may still lack an appointment, so it is not `planned`.
    visit_created: 'quiet',
    completed: 'done',
    skipped: 'quiet',
    cancelled: 'problem',
    superseded: 'quiet',
  },
  serviceCase: {
    new: 'open',
    clarification_needed: 'waiting',
    visit_required: 'waiting',
    follow_up_required: 'waiting',
    resolved: 'done',
    closed_without_visit: 'done',
    duplicate: 'done',
  },
  contractRenewal: { done: 'done' },

  subscription: {
    active: 'quiet',
    ending: 'planned',
    payment_open: 'waiting',
    ended: 'quiet',
    unknown: 'quiet',
  },
  exportPart: {
    pending: 'waiting',
    building: 'running',
    ready: 'done',
    failed: 'problem',
    expired: 'quiet',
  },
  wholesalerAccess: { set_up: 'done', missing: 'open' },
  problemReport: {
    eingegangen: 'open',
    in_bearbeitung: 'running',
    erledigt: 'done',
    abgelehnt: 'problem',
  },
  problemReportBucket: { blocker: 'problem', fehler: 'quiet', unklarheit: 'quiet', wunsch: 'quiet' },

  clockEvent: {
    pending: 'waiting',
    set_aside: 'parked',
    failed: 'problem',
    correction: 'waiting',
    unreadable: 'problem',
  },
  timeEntry: {
    approved: 'done',
    pending: 'waiting',
    rejected: 'problem',
    pending_delete: 'waiting',
    draft: 'open',
  },
  timeCorrection: {
    submitted: 'waiting',
    clarification_required: 'waiting',
    approved: 'done',
    rejected: 'problem',
    withdrawn: 'quiet',
    application_failed: 'problem',
  },
  timePeriod: { prepared: 'waiting', closed: 'done', reopened: 'waiting' },
  timePolicy: { in_force: 'quiet', planned: 'planned' },
  vacation: {
    pending: 'waiting',
    approved: 'done',
    rejected: 'problem',
    withdrawn: 'quiet',
    cancelled: 'problem',
  },
};

/** A domain with one of its own states. */
export type StatusRef<D extends StatusDomain = StatusDomain> = {
  [K in D]: { domain: K; state: StatusStates[K] };
}[D];

/** For `StatusPill` alone (lib/conventions/status-colors.test.ts). */
export function statusPillColor<D extends StatusDomain>(domain: D, state: StatusStates[D]): string {
  const family: Family = STATUS_FAMILIES[domain][state];
  return family === 'quiet' ? QUIET : familyColor(family);
}

const SCHEDULE_LAMPS = {
  red: 'bg-destructive-mid',
  yellow: 'bg-warning-mid',
  green: 'bg-success-mid',
} as const;
export type ScheduleState = keyof typeof SCHEDULE_LAMPS;

/** One lamp of a project's Terminampel: lit in its colour, or dark. */
export function scheduleLampColor(lamp: ScheduleState, state: ScheduleState): string {
  return lamp === state ? SCHEDULE_LAMPS[lamp] : 'bg-muted';
}

type MarkStates = {
  aiApproval: AiApprovalState;
  capacity: CapacityState;
  /** The clock dock's sentence. */
  clock: 'clocked_in' | 'clocked_out';
  /** The day's sentence above the Arbeitszeit. */
  clockActivitySentence: ClockActivityTone;
  readiness: ReadinessDimension['state'];
  currentVisit: 'running';
  upload: 'queued' | 'uploading' | 'done' | 'error';
};

const STATUS_MARKS: { readonly [D in keyof MarkStates]: Readonly<Record<MarkStates[D], string>> } = {
  aiApproval: {
    pending: '',
    executed: 'text-success-text',
    denied: 'text-muted-foreground',
    failed: 'text-warning-text',
    expired: 'text-muted-foreground',
  },
  capacity: {
    off: '',
    free: 'text-muted-foreground',
    partial: 'text-muted-foreground',
    full: 'bg-calendar-capacity-full text-calendar-capacity-full-foreground',
    overbooked: 'bg-calendar-capacity-over text-calendar-capacity-over-foreground',
  },
  clock: { clocked_in: 'text-foreground', clocked_out: 'text-muted-foreground' },
  clockActivitySentence: {
    active: 'text-ongoing',
    break: 'text-warning-text',
    idle: 'text-muted-foreground',
  },
  readiness: { ok: 'text-success-text', warning: 'text-warning-text', unknown: 'text-muted-foreground' },
  currentVisit: { running: 'bg-ongoing-soft' },
  upload: { queued: '', uploading: '', done: '', error: 'text-destructive' },
};

/** The colour of a state that shows as a dot, an icon, a sentence or a cell instead of a pill. */
export function statusMarkColor<D extends keyof MarkStates>(domain: D, state: MarkStates[D]): string {
  return STATUS_MARKS[domain][state];
}
