import type { ActionResult } from '@/lib/action-result';
import type { QualificationWarningResult } from '@/lib/jobs/types';
import {
  CLIENT_MATCH_REASON_LABELS,
  toClientMatch,
  type ClientMatch,
  type ClientMatchList,
} from '@/lib/clients/types';
import type { ServiceCaseEquipment } from '@/lib/service-cases/types';
import type { PlanningWarningFailure } from '@/lib/planning/conflict-acknowledgement';
import type { Database, Json } from '@werkflow/database-types';
import { jsonRecordOrEmpty } from '@/lib/supabase/json';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { z } from '@/lib/zod';

// ============================================
// Database Row Aliases
// ============================================

export type ClientRequestRow = Database['public']['Tables']['client_requests']['Row'];
export type ClientRequestEventRow = Database['public']['Tables']['client_request_events']['Row'];

export type RequestStatus = Database['public']['Enums']['request_status'];
export type RequestCategory = Database['public']['Enums']['request_category'];
export type RequestUrgency = Database['public']['Enums']['request_urgency'];
export type RequestSource = Database['public']['Enums']['request_source'];
export type RequestCloseReason = Database['public']['Enums']['request_close_reason'];

// ============================================
// Application-Level Types (camelCase)
// ============================================

export const REQUEST_DETAILS_MAX_LENGTH = 20_000;

export type ClientRequest = {
  id: string;
  organizationId: string;
  requestNumber: string | null;
  clientId: string | null;
  contactId: string | null;
  siteId: string | null;
  /** The Anlage of the request's site the caller named. */
  equipmentId: string | null;
  callerName: string | null;
  callerPhone: string | null;
  callerEmail: string | null;
  callerAddress: string | null;
  summary: string;
  details: string | null;
  category: RequestCategory;
  urgency: RequestUrgency;
  source: RequestSource;
  status: RequestStatus;
  assignedTo: string | null;
  receivedAt: string;
  /** The promised callback („Rückruf bis“). */
  callbackDueAt: string | null;
  closedReason: RequestCloseReason | null;
  closedNote: string | null;
  closedBy: string | null;
  closedAt: string | null;
  convertedJobId: string | null;
  convertedProjectId: string | null;
  convertedOfferId: string | null;
  convertedBy: string | null;
  convertedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ClientRequestEvent = {
  id: string;
  organizationId: string;
  requestId: string;
  eventType: string;
  eventPayload: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
};

// ============================================
// German UI Vocabulary (owner-approved)
// ============================================

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  offen: 'Offen',
  in_klaerung: 'In Klärung',
  umgewandelt: 'Umgewandelt',
  geschlossen: 'Geschlossen',
  hinzugefuegt: 'Hinzugefügt',
};

export const REQUEST_CATEGORY_LABELS: Record<RequestCategory, string> = {
  notfall: 'Notfall',
  stoerung_reparatur: 'Störung / Reparatur',
  wartung: 'Wartung',
  angebotsanfrage: 'Angebotsanfrage',
  installation_umbau: 'Installation / Umbau',
  garantie_mangel: 'Garantie / Mangel',
  allgemeine_frage: 'Allgemeine Frage',
  sonstiges: 'Sonstiges',
};

export const REQUEST_URGENCY_LABELS: Record<RequestUrgency, string> = {
  niedrig: 'Niedrig',
  normal: 'Normal',
  hoch: 'Hoch',
  notfall: 'Notfall',
};

export const REQUEST_SOURCE_LABELS: Record<RequestSource, string> = {
  telefon: 'Telefon',
  email: 'E-Mail',
  vor_ort: 'Vor Ort',
  sonstiges: 'Sonstiges',
};

export const REQUEST_CLOSE_REASON_LABELS: Record<RequestCloseReason, string> = {
  kein_bedarf: 'Kein Bedarf mehr',
  abgelehnt: 'Abgelehnt',
  duplikat: 'Duplikat',
  anderweitig_geloest: 'Anderweitig gelöst',
  sonstiges: 'Sonstiges',
};

export const REQUEST_CATEGORY_ORDER: RequestCategory[] = [
  'notfall',
  'stoerung_reparatur',
  'wartung',
  'angebotsanfrage',
  'installation_umbau',
  'garantie_mangel',
  'allgemeine_frage',
  'sonstiges',
];

export const REQUEST_URGENCY_ORDER: RequestUrgency[] = ['niedrig', 'normal', 'hoch', 'notfall'];

export const REQUEST_SOURCE_ORDER: RequestSource[] = ['telefon', 'email', 'vor_ort', 'sonstiges'];

export const REQUEST_CLOSE_REASON_ORDER: RequestCloseReason[] = [
  'kein_bedarf',
  'abgelehnt',
  'duplikat',
  'anderweitig_geloest',
  'sonstiges',
];

/** Work on the request goes on: it is neither converted, added to other work nor closed. */
export function isRequestOpen({ status }: Pick<ClientRequest, 'status'>): boolean {
  return status === 'offen' || status === 'in_klaerung';
}

/**
 * An open request whose promised callback has passed. The overdue read of
 * `Aufgaben` (list_overdue_request_callbacks) applies the same rule.
 */
export function isCallbackOverdue(
  request: Pick<ClientRequest, 'status' | 'callbackDueAt'>,
  now: Date,
): boolean {
  return (
    isRequestOpen(request) &&
    request.callbackDueAt !== null &&
    Date.parse(request.callbackDueAt) < now.getTime()
  );
}

/**
 * The Anlagen a request form offers: the site's active ones, and a saved
 * Anlage that is no longer active, so the form can still clear it.
 */
export function requestEquipmentOptions(
  activeEquipment: readonly ServiceCaseEquipment[],
  savedEquipmentId: string,
): Array<{ value: string; label: string; description?: string }> {
  const options = activeEquipment.map((item) => {
    const description = [item.manufacturer, item.model, item.locationDetail].filter(Boolean).join(' · ');
    return {
      value: item.id,
      label: `${item.equipmentNumber} · ${item.name}`,
      ...(description ? { description } : {}),
    };
  });
  return savedEquipmentId && !activeEquipment.some((item) => item.id === savedEquipmentId)
    ? [...options, { value: savedEquipmentId, label: 'Bisherige Anlage (nicht mehr aktiv)' }]
    : options;
}

// Conversion maps the request urgency onto the existing job priority
// vocabulary; "notfall" has no job equivalent and becomes "hoch".
export function requestUrgencyToJobPriority(
  urgency: RequestUrgency,
): Database['public']['Enums']['job_priority'] {
  switch (urgency) {
    case 'niedrig':
      return 'niedrig';
    case 'normal':
      return 'mittel';
    case 'hoch':
    case 'notfall':
      return 'hoch';
  }
}

/**
 * A customer of the organization the caller of an unmatched request may
 * already be. The customer matcher owns the reasons and their labels.
 */
export type CallerMatch = ClientMatch;

export const CALLER_MATCH_FIELD_LABELS = CLIENT_MATCH_REASON_LABELS;

// ============================================
// Result Types
// ============================================

export type ClientRequestResult = ActionResult<{ request: ClientRequest }>;

export type CallerMatchList = ClientMatchList;

export type CallerMatchesResult = ActionResult<CallerMatchList>;

/** A job conversion forwards createJob's failures, including its qualification warning. */
export type ConvertRequestResult =
  | { success: true; target: 'job'; jobId: string; jobNumber: string | null }
  | QualificationWarningResult
  | PlanningWarningFailure
  | ActionResult<{ target: 'project'; projectId: string; projectNumber: string | null }>;

/** The offer draft a request became. */
export type ConvertRequestToOfferResult = ActionResult<{ offerId: string; offerNumber: string }>;

/** The detail page of an offer. */
export const offerDetailHref = (offerId: string): string => `/angebote/${encodeURIComponent(offerId)}`;

export const requestDetailHref = (requestId: string): string => `/anfragen/${encodeURIComponent(requestId)}`;

/** The kinds of existing work a request can be attached to. */
export const WORK_TARGET_KINDS = ['job', 'project', 'service_case'] as const;
export type WorkTargetKind = (typeof WORK_TARGET_KINDS)[number];

export const WORK_TARGET_KIND_LABELS: Record<WorkTargetKind, string> = {
  job: 'Auftrag',
  project: 'Projekt',
  service_case: 'Servicefall',
};

/** One open job, project or Servicefall of the request's customer the attach dialog offers. */
export type RequestWorkTarget = {
  kind: WorkTargetKind;
  id: string;
  number: string | null;
  title: string;
  /** The work's site as one line, when it has one. */
  siteLabel: string | null;
  /** The work is at the request's site; the dialog lists these first. */
  atRequestSite: boolean;
};

export type RequestWorkTargetPage = ActionResult<{ targets: RequestWorkTarget[]; hasMore: boolean }>;

export type AttachRequestResult = ActionResult<{ entryId: string }>;

/** A request attached to a job, project or Servicefall, as that work's history shows it. */
export type WorkRequestEntry = {
  id: string;
  requestId: string;
  requestNumber: string | null;
  /** The request's summary and details when it was attached. */
  summary: string;
  details: string | null;
  createdAt: string;
  actorName: string | null;
};

export type WorkRequestEntriesResult = ActionResult<{ entries: WorkRequestEntry[] }>;

/** The detail page of a job, project or Servicefall. */
export function requestWorkHref(work: { kind: WorkTargetKind; id: string; number: string | null }): string {
  switch (work.kind) {
    case 'job':
      return jobDetailHref({ id: work.id, jobNumber: work.number });
    case 'project':
      return projectDetailHref({ id: work.id, projectNumber: work.number });
    case 'service_case':
      return `/service/faelle/${encodeURIComponent(work.number ?? work.id)}`;
  }
}

/** The history label of a request added to existing work whose work the event does not name. */
export const REQUEST_ATTACHED_LABEL = 'Zu bestehender Arbeit hinzugefügt';

const workNumberSchema = z.string().min(1).nullable().optional();
const attachedPayloadSchema = z.discriminatedUnion('target', [
  z.object({ target: z.literal('job'), workNumber: workNumberSchema, jobId: z.string().min(1) }),
  z.object({ target: z.literal('project'), workNumber: workNumberSchema, projectId: z.string().min(1) }),
  z.object({
    target: z.literal('service_case'),
    workNumber: workNumberSchema,
    serviceCaseId: z.string().min(1),
  }),
]);

/** The `attached` request event as one line naming the work, and that work's detail page. */
export function describeAttachedRequestEvent(payload: unknown): { label: string; workHref: string | null } {
  const parsed = attachedPayloadSchema.safeParse(payload);
  if (!parsed.success) return { label: REQUEST_ATTACHED_LABEL, workHref: null };
  const event = parsed.data;
  const number = event.workNumber ?? null;
  const id =
    event.target === 'job' ? event.jobId : event.target === 'project' ? event.projectId : event.serviceCaseId;
  return {
    label: number
      ? `Zu ${WORK_TARGET_KIND_LABELS[event.target]} ${number} hinzugefügt`
      : REQUEST_ATTACHED_LABEL,
    workHref: requestWorkHref({ kind: event.target, id, number }),
  };
}

// The 'converted' history row of a conversion into an offer, which never
// changes its number. A job or project number can change, so their
// conversions keep the request's link.
const convertedToOfferSchema = z.object({
  target: z.literal('offer'),
  offerId: z.string().min(1),
  offerNumber: z.string().min(1),
});

/** A `converted` request event that made an offer, as one line naming the offer and its page; null otherwise. */
export function describeConversionToOffer(payload: unknown): { label: string; href: string } | null {
  const parsed = convertedToOfferSchema.safeParse(payload);
  if (!parsed.success) return null;
  return {
    label: `In Angebot ${parsed.data.offerNumber} umgewandelt`,
    href: offerDetailHref(parsed.data.offerId),
  };
}

// ============================================
// Converters
// ============================================

export function toClientRequest(row: ClientRequestRow): ClientRequest {
  return {
    id: row.id,
    organizationId: row.organization_id,
    requestNumber: row.request_number,
    clientId: row.client_id,
    contactId: row.contact_id,
    siteId: row.site_id,
    equipmentId: row.equipment_id,
    callerName: row.caller_name,
    callerPhone: row.caller_phone,
    callerEmail: row.caller_email,
    callerAddress: row.caller_address,
    summary: row.summary,
    details: row.details,
    category: row.category,
    urgency: row.urgency,
    source: row.source,
    status: row.status,
    assignedTo: row.assigned_to,
    receivedAt: row.received_at,
    callbackDueAt: row.callback_due_at,
    closedReason: row.closed_reason,
    closedNote: row.closed_note,
    closedBy: row.closed_by,
    closedAt: row.closed_at,
    convertedJobId: row.converted_job_id,
    convertedProjectId: row.converted_project_id,
    convertedOfferId: row.converted_offer_id,
    convertedBy: row.converted_by,
    convertedAt: row.converted_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** What tells one caller of a request from another. The page sends it with every press for a new customer and the server compares it. */
export function requestCallerKey({
  callerName,
  callerPhone,
  callerEmail,
  callerAddress,
}: Pick<ClientRequest, 'callerName' | 'callerPhone' | 'callerEmail' | 'callerAddress'>): string {
  return JSON.stringify([callerName, callerPhone, callerEmail, callerAddress]);
}

/** The caller matches come from the customer matcher, so they read as its rows. */
export const toCallerMatch = toClientMatch;

export function toClientRequestEvent(
  row: Omit<ClientRequestEventRow, 'event_payload'> & { event_payload: Json },
): ClientRequestEvent {
  return {
    id: row.id,
    organizationId: row.organization_id,
    requestId: row.request_id,
    eventType: row.event_type,
    eventPayload: jsonRecordOrEmpty(row.event_payload),
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}
