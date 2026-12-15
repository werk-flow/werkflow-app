import type { CoverageStatus } from '@/lib/qualifications/types';
import type { IdsBasketDetail } from '@/lib/ids/basket-schemas';
import type { ReadinessDimension } from '@/lib/dispatch/types';
import type { AccessState, EmploymentState } from '@/lib/personnel/types';
import type { SicknessReportStatus } from '@/lib/sickness/types';
import type { SiteAccessProposalStatus } from '@/lib/site-access-proposals/types';
import type { Database } from '@werkflow/database-types';

// The one map from a state to its colour. `StatusPill` (components/ui/badge.tsx) draws it and
// takes a domain with its state, so no screen can pick a colour. Type imports only: every page
// downloads this file with the shell, so the German words stay with their domains.

type Enums = Database['public']['Enums'];

const TONES = {
  neutral: 'bg-secondary text-secondary-foreground',
  accent: 'bg-neutral-soft text-neutral-soft-foreground',
  muted: 'bg-muted text-muted-foreground',
  outline: 'border-border text-foreground',
  info: 'bg-info-soft text-info-soft-foreground',
  // Work that is being done (owner decision 2026-10-03); yellow `warning` means waiting.
  ongoing: 'bg-ongoing-soft text-ongoing-soft-foreground',
  warning: 'bg-warning-soft text-warning-soft-foreground',
  success: 'bg-success-soft text-success-soft-foreground',
  parked: 'bg-parked-soft text-parked-soft-foreground',
  danger: 'bg-destructive-soft text-destructive-soft-foreground',
  alert: 'bg-destructive-soft text-destructive-soft-foreground',
  solidDanger: 'bg-destructive text-destructive-foreground',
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
  employment: EmploymentState;
  /** Whether a person can sign in. */
  systemAccess: AccessState;
  sicknessReport: SicknessReportStatus;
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
  employment: { aktiv: 'success', geplant: 'info', ausgeschieden: 'muted' },
  systemAccess: { mit_zugang: 'neutral', eingeladen: 'warning', ohne_zugang: 'muted' },
  sicknessReport: { reported: 'info', cancelled: 'muted' },
};

/** A domain with one of its own states. */
export type StatusRef<D extends StatusDomain = StatusDomain> = {
  [K in D]: { domain: K; state: StatusStates[K] };
}[D];

/** For `StatusPill` alone (lib/conventions/status-colors.test.ts). */
export function statusPillColor<D extends StatusDomain>(domain: D, state: StatusStates[D]): string {
  return TONES[STATUS_TONES[domain][state]];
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
