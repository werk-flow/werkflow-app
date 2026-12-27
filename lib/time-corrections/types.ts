import type { ActionFailure } from '@/lib/action-result';
import type { Database, Json } from '@werkflow/database-types';
import { isJsonRecord } from '@/lib/supabase/json';
import { timeActivitySelectionSchema } from '@werkflow/contracts/activity-selection-schema';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { TimeEntry, TimeEntryType, TimeSegmentKind } from '@/lib/time-tracking/types';

export type TimeCorrectionKind = Database['public']['Enums']['time_correction_kind'];
export type TimeCorrectionStatus = Database['public']['Enums']['time_correction_status'];
type TimeCorrectionSourceKind = Database['public']['Enums']['time_correction_source_kind'];

export const TIME_CORRECTION_KIND_LABELS = {
  add: 'Zeit nachtragen',
  edit: 'Zeit ändern',
  delete: 'Zeit entfernen',
  split: 'Zeit aufteilen',
  reclassify: 'Tätigkeit ändern',
  reallocate: 'Auftrag ändern',
  reassign: 'Mitarbeiter ändern',
  missed_clock: 'Vergessene Buchung nachtragen',
} as const satisfies Record<TimeCorrectionKind, string>;

export const TIME_CORRECTION_STATUS_LABELS = {
  submitted: 'Zur Prüfung',
  clarification_required: 'Rückfrage',
  approved: 'Freigegeben',
  rejected: 'Abgelehnt',
  withdrawn: 'Zurückgezogen',
  application_failed: 'Anwendung fehlgeschlagen',
} as const satisfies Record<TimeCorrectionStatus, string>;

export type TimeCorrectionFact = {
  factId: string;
  employeeRecordId: string;
  userId: string;
  entryType: TimeEntryType;
  timestamp: string;
  jobId: string | null;
  activityKind: TimeSegmentKind | null;
  isManual: boolean;
  activity?: TimeActivitySelection;
};

/** A planned job visit of a forgotten day, its times clipped to the day; an all-day visit has none. */
export type PlannedCorrectionVisit = { jobId: string; startAt: string | null; endAt: string | null };

export type TimeCorrectionSnapshot = {
  schemaVersion: 1;
  facts: TimeCorrectionFact[];
};

export type TimeCorrectionSource = {
  kind: TimeCorrectionSourceKind;
  id: string;
  version: string;
};

export type TimeCorrectionApplicationProjection = {
  applicationId: string;
  requestId: string;
  appliedAt: string;
  appliedBy: string;
  sourceFingerprint: string;
  snapshot: TimeCorrectionSnapshot;
  sources: TimeCorrectionSource[];
  /** What the correction replaced, as recorded with it: also facts of a removed employee. Server only. */
  before?: TimeCorrectionSnapshot;
};

type TimeCorrectionRevision = {
  revision: number;
  reason: string;
  beforeSnapshot: TimeCorrectionSnapshot;
  proposedSnapshot: TimeCorrectionSnapshot;
  createdBy: string;
  createdAt: string;
};

export type TimeCorrectionRequest = {
  id: string;
  organizationId: string;
  subjectEmployeeRecordId: string;
  subjectUserId: string;
  requestedBy: string;
  kind: TimeCorrectionKind;
  status: TimeCorrectionStatus;
  currentRevision: number;
  reviewedBy: string | null;
  reviewedAt: string | null;
  decisionComment: string | null;
  createdAt: string;
  updatedAt: string;
  revision: TimeCorrectionRevision;
  requesterName: string;
  subjectName: string;
  canReview: boolean;
  canWithdraw: boolean;
  canResubmit: boolean;
  /** Each recorded and proposed activity, as the card lists them. */
  activities: { before: CorrectionActivity[]; proposed: CorrectionActivity[] };
};

/**
 * One activity of a correction snapshot as the card prints it: its Berlin
 * times („07:00–11:30“, an open one „07:00–offen“), its kind and the number
 * and title of its job.
 */
export type CorrectionActivity = { times: string; kind: string; job: string | null };

/** Work whose end the approval card needs from the recorded day, if a break holds it. */
export function approvalWorkWithoutEnd(request: TimeCorrectionRequest): TimeCorrectionFact | undefined {
  const fact = request.revision.beforeSnapshot.facts.at(-1);
  return request.canReview &&
    fact &&
    fact.entryType !== 'clock_out' &&
    fact.entryType !== 'break_start' &&
    fact.userId === request.subjectUserId &&
    fact.employeeRecordId === request.subjectEmployeeRecordId
    ? fact
    : undefined;
}

/** Whether a value is a complete wall time `HH:MM`. */
export function isClockTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export type TimeCorrectionResult =
  | {
      success: true;
      requestId: string;
      status: TimeCorrectionStatus;
      applicationId?: string | null | undefined;
      replayed: boolean;
    }
  | ActionFailure;

export type TimeCorrectionListResult = { success: true; requests: TimeCorrectionRequest[] } | ActionFailure;

/** One page of the correction history and how many requests the caller sees in all. */
export type TimeCorrectionHistoryResult =
  | { success: true; page: { requests: TimeCorrectionRequest[]; total: number } }
  | ActionFailure;

/** A source version as the database writes a timestamp: `2026-01-02 03:04:05+00`. */
export function normalizeTimestampSourceVersion(value: string): string {
  return value
    .replace('T', ' ')
    .replace(/Z$/, '+00')
    .replace(/\+00:00$/, '+00');
}

/** Whether a version a client read names the source version the server loaded, in either timestamp spelling. */
export function isSameSourceVersion(read: string, loaded: string): boolean {
  return normalizeTimestampSourceVersion(read) === normalizeTimestampSourceVersion(loaded);
}

/** The source a request source row links, whichever of its id columns is set. */
export function correctionSourceId(
  source: Pick<
    Database['public']['Tables']['time_correction_request_sources']['Row'],
    'time_entry_id' | 'time_session_id' | 'time_segment_id' | 'correction_application_id'
  >,
): string | null {
  return (
    source.time_entry_id ??
    source.time_session_id ??
    source.time_segment_id ??
    source.correction_application_id
  );
}

export function isTimeCorrectionSnapshot(value: Json): value is TimeCorrectionSnapshot {
  if (!isJsonRecord(value)) return false;
  const facts = value.facts;
  return (
    value.schemaVersion === 1 &&
    Array.isArray(facts) &&
    facts.every(
      (fact: unknown) =>
        isJsonRecord(fact) &&
        (fact.activity === undefined || timeActivitySelectionSchema.safeParse(fact.activity).success),
    )
  );
}

const correctionEntryIdPrefix = (applicationId: string) => `correction:${applicationId}:`;

/** The end that time before `boundary` gets, a start or end of a corrected break. It shares the boundary's source. */
export const addedEnd = (boundary: TimeEntry, ended: Partial<TimeEntry> = {}): TimeEntry => ({
  ...boundary,
  ...ended,
  id: `${boundary.id}:added-end`,
  entryType: 'clock_out',
  recorded: [boundary],
});

/** Whether an entry is such an end. */
export const isAddedEnd = ({ entryType, recorded }: TimeEntry): boolean =>
  entryType === 'clock_out' && recorded?.length === 1;

/** The boundary, as its source holds it, that a correction of the entry changes. */
export const boundaryOf = (entry: TimeEntry): TimeEntry =>
  (entry.recorded?.length === 1 ? entry.recorded[0] : undefined) ?? entry;

/** The applied fact an entry of an approved correction shows (`correctionFactToEntry`); null for any other entry. */
export function correctionFactIdOf(entry: TimeEntry): string | null {
  if (!entry.correctionApplicationId) return null;
  const prefix = correctionEntryIdPrefix(entry.correctionApplicationId);
  const { id } = boundaryOf(entry);
  return id.startsWith(prefix) ? id.slice(prefix.length) || null : null;
}

export function correctionFactToEntry(
  fact: TimeCorrectionFact,
  application: Pick<
    TimeCorrectionApplicationProjection,
    'applicationId' | 'appliedAt' | 'appliedBy' | 'sourceFingerprint'
  >,
): TimeEntry {
  return {
    id: `${correctionEntryIdPrefix(application.applicationId)}${fact.factId}`,
    userId: fact.userId,
    organizationId: '',
    entryType: fact.entryType,
    timestamp: fact.timestamp,
    isManual: fact.isManual,
    jobId: fact.jobId,
    status: 'approved',
    reviewedBy: application.appliedBy,
    reviewedAt: application.appliedAt,
    createdAt: application.appliedAt,
    updatedAt: application.appliedAt,
    activityKind: fact.activityKind ?? undefined,
    ...(fact.activity ? { activitySelection: fact.activity } : {}),
    correctionApplicationId: application.applicationId,
    correctionSourceFingerprint: application.sourceFingerprint,
  };
}

/**
 * Whether a stored proposal names someone other than its request's subject.
 * A request stored before the subject rule may; only a reassignment names
 * another person, so any other such proposal is never resubmitted.
 */
export function namesAnotherPerson(
  request: { kind: TimeCorrectionKind; subject_user_id: string },
  proposed: Json,
): boolean {
  if (request.kind === 'reassign') return false;
  return (
    !isTimeCorrectionSnapshot(proposed) ||
    proposed.facts.some((fact) => fact.userId !== request.subject_user_id)
  );
}
