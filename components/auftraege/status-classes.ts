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
import type { OfferStatus } from '@/lib/offers/types';
import type { ShiftPhase } from '@/lib/on-call/rules';
import type { CoverageStatus } from '@/lib/qualifications/types';
import type { SiteAccessProposalStatus } from '@/lib/site-access-proposals/types';
import type { Database } from '@werkflow/database-types';
import type { AiApprovalState } from '@/lib/ai/thread-types';

// The one map from a state to its colour. `StatusPill` (components/ui/badge.tsx) draws it and
// takes a domain with its state, so no screen can pick a colour. Type imports only: every page
// downloads this file with the shell, so the German words stay with their domains.

type Enums = Database['public']['Enums'];

const TONES = {
  neutral: 'bg-secondary text-secondary-foreground',
  accent: 'bg-accent text-accent-foreground',
  muted: 'bg-muted text-muted-foreground',
  outline: 'border-border text-foreground',
  info: 'bg-info-soft text-info-soft-foreground',
  // Work that is being done (owner decision 2026-10-03); yellow `warning` means waiting.
  ongoing: 'bg-ongoing-soft text-ongoing-soft-foreground',
  warning: 'bg-warning-soft text-warning-soft-foreground',
  success: 'bg-success-soft text-success-soft-foreground',
  parked: 'bg-brand-purple/15 text-brand-purple-dark dark:text-brand-purple-light',
  danger: 'bg-destructive-soft text-destructive-soft-foreground',
  alert: 'bg-destructive/10 text-destructive dark:bg-destructive/20',
  solidDanger: 'bg-destructive text-destructive-foreground',
  plain: 'bg-muted text-foreground',
  planned: 'bg-calendar-planning text-calendar-planning-foreground',
  // With an edge in their own colour.
  successEdge: 'border-success/40 bg-success-soft text-success-soft-foreground',
  warningEdge: 'border-warning/40 bg-warning-soft text-warning-soft-foreground',
  dangerEdge: 'border-destructive/40 bg-destructive-soft text-destructive-soft-foreground',
} as const;

type Tone = keyof typeof TONES;

/** Every domain whose states show as a pill, with its states. A new state fails the map below. */
export type StatusStates = {
  /** The work state wins over the legacy `job` and `project` status wherever both exist. */
  work: Enums['work_execution_state'] | 'unknown';
  job: Enums['job_status'];
  project: Enums['project_status'];
  priority: Enums['job_priority'];
  /** The priority as the field worker's work pack shows it. */
  fieldPriority: Enums['job_priority'];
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
  maintenanceOutcome: Enums['maintenance_scope_outcome'];
  /** A received shop basket: ordered in the shop, or only a basket the office still orders. */
  shopBasket: IdsBasketDetail['returnKind'];
  request: Enums['request_status'];
  requestUrgency: Enums['request_urgency'];
  requestCallback: 'overdue';

  // Angebote, Rechnungen and what both bill from
  offer: OfferStatus | 'expired';
  offerAcceptance: 'late' | 'withdrawn';
  offerRevision: 'replaced';
  /** What WerkFlow KI drafted and no person has taken over yet. */
  aiDraft: 'draft';
  /** A price or a customer's terms, on their own time line. */
  priceVersion: 'aktuell' | 'kommend' | 'frueher' | 'ersetzt';
  articlePrice: ArticlePriceState;
  archive: 'archived';
  workTemplate: 'draft' | 'published' | 'archived';
  invoice: InvoiceStatus | 'submitted';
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
  followUp: 'overdue' | 'reassign';

  // Zeiterfassung
  /** The clock events on this device; `set_aside` is a chain that only the person can delete. */
  clockEvent: StoppedStatus | 'pending' | 'set_aside';
  timeEntry: Enums['time_entry_status'] | 'draft';
};

export type StatusDomain = keyof StatusStates;

const STATUS_TONES: { readonly [D in StatusDomain]: Readonly<Record<StatusStates[D], Tone>> } = {
  work: {
    not_started: 'neutral',
    in_progress: 'ongoing',
    interrupted: 'warning',
    execution_complete: 'success',
    handed_over: 'success',
    cancelled: 'danger',
    unknown: 'neutral',
  },
  job: { nicht_bearbeitet: 'neutral', in_bearbeitung: 'ongoing', fertig: 'success', geparkt: 'parked' },
  project: {
    nicht_begonnen: 'neutral',
    in_bearbeitung: 'ongoing',
    abgeschlossen: 'success',
    geparkt: 'parked',
  },
  priority: { niedrig: 'neutral', mittel: 'info', hoch: 'danger' },
  fieldPriority: { niedrig: 'outline', mittel: 'outline', hoch: 'outline' },
  planning: { planned: 'outline', unplanned: 'outline' },
  startReadiness: { ready: 'neutral', not_ready: 'outline', unplanned: 'outline', unknown: 'outline' },
  readinessCheck: { ok: 'outline', warning: 'outline', unknown: 'outline' },
  blocker: { blocker: 'solidDanger', parking: 'neutral' },
  qualificationCoverage: {
    covered: 'neutral',
    unconfirmed: 'outline',
    expired: 'outline',
    not_yet_valid: 'outline',
    missing: 'outline',
  },
  instruction: { done: 'success' },
  artifact: {
    draft: 'outline',
    submitted: 'outline',
    approved: 'outline',
    rejected: 'outline',
    correction_requested: 'outline',
    voided: 'outline',
  },
  deviceDraft: {
    on_device: 'outline',
    sending: 'outline',
    not_sent: 'solidDanger',
    no_access: 'outline',
    unreadable: 'solidDanger',
  },
  handover: { missing: 'neutral', draft: 'neutral', released: 'success', reopened: 'neutral' },
  extraPrice: { unpriced: 'warning', priced: 'neutral', agreed: 'success', disputed: 'solidDanger' },
  extraDecision: { open: 'outline', released: 'success', declined: 'neutral' },
  extraLead: { reported: 'outline', confirmed: 'outline', returned: 'outline', withdrawn: 'outline' },
  billingReview: { open: 'neutral', reviewed: 'success', credit: 'warning', over_reviewed: 'warning' },
  siteAccessProposal: { open: 'warning', accepted: 'success', rejected: 'outline' },
  maintenanceOutcome: { complete: 'success', partial: 'warning', unresolved: 'warning' },
  shopBasket: { bestellt: 'success', warenkorb: 'neutral' },
  request: {
    offen: 'accent',
    in_klaerung: 'warning',
    umgewandelt: 'success',
    geschlossen: 'muted',
    hinzugefuegt: 'success',
  },
  requestUrgency: { niedrig: 'muted', normal: 'accent', hoch: 'warning', notfall: 'alert' },
  requestCallback: { overdue: 'alert' },

  offer: {
    entwurf: 'outline',
    gesendet: 'neutral',
    angenommen: 'success',
    abgelehnt: 'neutral',
    zurueckgezogen: 'neutral',
    expired: 'warning',
  },
  offerAcceptance: { late: 'warning', withdrawn: 'outline' },
  offerRevision: { replaced: 'outline' },
  aiDraft: { draft: 'warning' },
  priceVersion: { aktuell: 'success', kommend: 'neutral', frueher: 'outline', ersetzt: 'outline' },
  articlePrice: { current: 'success', upcoming: 'neutral', earlier: 'outline' },
  archive: { archived: 'outline' },
  workTemplate: { draft: 'outline', published: 'success', archived: 'neutral' },
  invoice: { entwurf: 'outline', submitted: 'warning', ausgestellt: 'success', storniert: 'neutral' },
  invoiceSource: { archived: 'neutral' },
  invoiceSeries: { inactive: 'neutral' },
  delivery: { sending: 'neutral', sent: 'success', failed: 'solidDanger' },

  supplierReference: { preferred: 'success' },
  articleUnit: { check: 'warningEdge' },
  stock: {
    in_stock: 'successEdge',
    low_stock: 'warningEdge',
    shortfall: 'dangerEdge',
    out_of_stock: 'dangerEdge',
  },
  jobMaterial: {
    planned: 'info',
    partially_taken: 'warning',
    taken: 'success',
    returned: 'success',
    cancelled: 'muted',
  },
  jobMaterialTake: { unplanned: 'outline', reservation_shortened: 'warningEdge' },
  materialQuantity: { planned: 'info', booked: 'muted', billable: 'info' },
  // A basket waits for the office to order it.
  purchaseOrder: {
    warenkorb: 'warning',
    bestellt: 'neutral',
    teilweise_geliefert: 'neutral',
    geliefert: 'success',
    storniert: 'outline',
  },
  stockCount: { open: 'neutral', booked: 'success' },
  importRow: { rejected: 'solidDanger', missing_location: 'warning', new: 'neutral', existing: 'outline' },

  calendarVisit: { scheduled: 'planned', skipped: 'muted', cancelled: 'muted' },
  calendarDispatch: {
    nicht_gesendet: 'outline',
    ausstehend: 'neutral',
    bestaetigt: 'neutral',
    uebernommen: 'neutral',
    rueckfrage: 'neutral',
    nicht_moeglich: 'neutral',
  },
  dispatchRecipient: {
    ausstehend: 'plain',
    bestaetigt: 'plain',
    uebernommen: 'plain',
    rueckfrage: 'plain',
    nicht_moeglich: 'plain',
  },
  onCallShift: { running: 'success', planned: 'outline', over: 'neutral', cancelled: 'neutral' },

  communicationPreference: { allowed: 'outline', disallowed: 'solidDanger', unknown: 'outline' },
  followUp: { overdue: 'warningEdge', reassign: 'outline' },

  clockEvent: {
    pending: 'outline',
    set_aside: 'outline',
    failed: 'solidDanger',
    conflict: 'warning',
    correction: 'warning',
    unreadable: 'warning',
  },
  timeEntry: {
    approved: 'success',
    pending: 'warning',
    rejected: 'danger',
    pending_delete: 'warning',
    draft: 'info',
  },
};

/** A domain with one of its own states. */
export type StatusRef<D extends StatusDomain = StatusDomain> = {
  [K in D]: { domain: K; state: StatusStates[K] };
}[D];

/** For `StatusPill` alone (lib/conventions/status-colors.test.ts). */
export function statusPillColor<D extends StatusDomain>(domain: D, state: StatusStates[D]): string {
  return TONES[STATUS_TONES[domain][state]];
}

const SCHEDULE_LAMPS = { red: 'bg-destructive', yellow: 'bg-warning', green: 'bg-success' } as const;
export type ScheduleState = keyof typeof SCHEDULE_LAMPS;

/** One lamp of a project's Terminampel: lit in its colour, or dark. */
export function scheduleLampColor(lamp: ScheduleState, state: ScheduleState): string {
  return lamp === state ? SCHEDULE_LAMPS[lamp] : 'bg-muted-foreground/20';
}

type MarkStates = {
  aiApproval: AiApprovalState;
  capacity: CapacityState;
  /** The clock dock's sentence. */
  clock: 'clocked_in' | 'clocked_out';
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
  upload: { queued: '', uploading: '', done: '', error: 'text-destructive' },
};

/** The colour of a state that shows as a dot, an icon, a sentence or a cell instead of a pill. */
export function statusMarkColor<D extends keyof MarkStates>(domain: D, state: MarkStates[D]): string {
  return STATUS_MARKS[domain][state];
}
