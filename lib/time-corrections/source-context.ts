import 'server-only';
import { logReadFailure } from '@/lib/data/read-request-cache';
import type { OrgRole } from '@/lib/roles';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { toTimeSegmentFact, type TimeSegmentFact } from '@/lib/time-tracking/segments';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { loadApprovedCorrectionProjection } from './approved-projection';
import { openFactOf, recordedAfterOpenFact, replacedSegmentIds } from './projection';
import { createSegmentCorrectionSnapshot } from './segment-snapshot';
import { correctionTimelineWindow } from './timeline-validation';
import {
  isTimeCorrectionSnapshot,
  normalizeTimestampSourceVersion,
  type TimeCorrectionFact,
  type TimeCorrectionSnapshot,
  type TimeCorrectionSource,
} from './types';
import { timeEntryTypeSchema, type SubmitTimeCorrectionInput } from './validation';

// The reads a correction submission starts from: who each employee record
// belongs to, and the facts and version of each source it names.

export type EmployeeIdentity = {
  id: string;
  userId: string;
  role: OrgRole;
};

export type SourceContext = {
  source: TimeCorrectionSource | null;
  snapshot: TimeCorrectionSnapshot;
  segment?: TimeSegmentFact;
  /** A live segment's whole session in time order, itself included: what a deletion may end. */
  session?: LiveSource[];
};

/** A live segment as the source of a correction. */
type LiveSource = { source: TimeCorrectionSource; segment: TimeSegmentFact };

/** Why a source has no context: it is gone or foreign, or a read of it failed. */
export type SourceRefusal = 'source_not_found' | 'correction_timeline_unavailable';

type SourceQuery = {
  organizationId: string;
  subject: EmployeeIdentity;
  sourceId: string;
};

/**
 * Who a correction's subject is. A read that cannot complete is `load_failed`,
 * which the caller answers as a retry, never as a missing or foreign record.
 */
export async function loadSubjectIdentity(
  organizationId: string,
  employeeRecordId: string,
): Promise<EmployeeIdentity | 'subject_not_found' | 'load_failed'> {
  const identities = await loadEmployeeIdentities(organizationId, [employeeRecordId]);
  if (identities === 'load_failed') return identities;
  return (
    (typeof identities === 'string' ? undefined : identities.get(employeeRecordId.toLowerCase())) ??
    'subject_not_found'
  );
}

/**
 * Who each employee record belongs to, keyed by the lowercase id the database
 * returns. `missing` when one is absent, foreign or unlinked; `load_failed`
 * when a read did not complete, which a caller answers as a retry.
 */
export async function loadEmployeeIdentities(
  organizationId: string,
  employeeRecordIds: readonly string[],
): Promise<Map<string, EmployeeIdentity> | 'missing' | 'load_failed'> {
  const uniqueIds = [...new Set(employeeRecordIds.map((id) => id.toLowerCase()))];
  if (uniqueIds.length === 0) return new Map();
  const admin = createSupabaseAdminClient();
  const { data: employees, error: employeeError } = await readInBatches(uniqueIds, (batch) =>
    admin
      .from('employee_records')
      .select('id, user_id')
      .eq('organization_id', organizationId)
      .in('id', [...batch])
      .not('user_id', 'is', null),
  );
  if (employeeError) logReadFailure('loadEmployeeIdentities: employee records failed', employeeError);
  if (employeeError) return 'load_failed';
  if (employees.length !== uniqueIds.length) return 'missing';
  // The query selects only linked records, so every row carries a user id.
  const linked = employees.flatMap(({ id, user_id: userId }) => (userId !== null ? [{ id, userId }] : []));
  const userIds = linked.map((employee) => employee.userId);
  const { data: memberships, error: membershipError } = await readInBatches(userIds, (batch) =>
    admin
      .from('organization_members')
      .select('user_id, role')
      .eq('organization_id', organizationId)
      .in('user_id', [...batch]),
  );
  if (membershipError) logReadFailure('loadEmployeeIdentities: memberships failed', membershipError);
  if (membershipError) return 'load_failed';
  if (memberships.length !== uniqueIds.length) return 'missing';
  const roleByUser = new Map(memberships.map((membership) => [membership.user_id, membership.role]));
  const identities = new Map<string, EmployeeIdentity>();
  // One record per person and one membership per person: the counts above leave no user without a role.
  for (const employee of linked) {
    const role = roleByUser.get(employee.userId);
    if (!role) return 'missing';
    identities.set(employee.id, { ...employee, role });
  }
  return identities;
}

async function loadLegacyEntryContext(input: SourceQuery): Promise<SourceContext | SourceRefusal> {
  const { data: entry, error } = await createSupabaseAdminClient()
    .from('time_entries')
    .select('id, user_id, entry_type, timestamp, job_id, is_manual, updated_at')
    .eq('id', input.sourceId)
    .eq('organization_id', input.organizationId)
    .maybeSingle();
  if (error) {
    logReadFailure('loadSourceContext: legacy entry failed', error);
    return 'correction_timeline_unavailable';
  }
  if (!entry || entry.user_id !== input.subject.userId) return 'source_not_found';
  return {
    source: {
      kind: 'legacy_entry',
      id: entry.id,
      version: normalizeTimestampSourceVersion(entry.updated_at),
    },
    snapshot: {
      schemaVersion: 1,
      facts: [
        {
          factId: entry.id,
          employeeRecordId: input.subject.id,
          userId: input.subject.userId,
          entryType: constrainedValue(
            timeEntryTypeSchema.options,
            entry.entry_type,
            'time_entries.entry_type',
          ),
          timestamp: entry.timestamp,
          jobId: entry.job_id,
          activityKind: null,
          isManual: entry.is_manual,
        },
      ],
    },
  };
}

async function loadSegmentContext(input: SourceQuery): Promise<SourceContext | SourceRefusal> {
  const admin = createSupabaseAdminClient();
  const { data: named, error } = await admin
    .from('time_segments')
    .select('session_id, employee_record_id')
    .eq('id', input.sourceId)
    .eq('organization_id', input.organizationId)
    .maybeSingle();
  if (error) {
    logReadFailure('loadSourceContext: segment failed', error);
    return 'correction_timeline_unavailable';
  }
  if (!named || named.employee_record_id !== input.subject.id) return 'source_not_found';
  const rows = await readCompleteRows(
    (from, to) =>
      admin
        .from('time_segments')
        .select('*')
        .eq('organization_id', input.organizationId)
        .eq('employee_record_id', input.subject.id)
        .eq('session_id', named.session_id)
        .order('started_at')
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (rows.error) {
    logReadFailure('loadSourceContext: session segments failed', rows.error);
    return 'correction_timeline_unavailable';
  }
  const session = rows.data.map(
    (row): LiveSource => ({
      source: {
        kind: 'canonical_segment',
        id: row.id,
        version: normalizeTimestampSourceVersion(row.updated_at),
      },
      segment: toTimeSegmentFact(row),
    }),
  );
  // One read gives the segment and its neighbours, so their versions belong together.
  const own = session.find(({ source }) => source.id.toLowerCase() === input.sourceId.toLowerCase());
  if (!own) return 'source_not_found';
  return {
    ...own,
    session,
    snapshot: createSegmentCorrectionSnapshot(
      own.segment,
      session.map(({ segment }) => segment),
      input.subject.userId,
    ),
  };
}

async function loadApplicationContext(input: SourceQuery): Promise<SourceContext | SourceRefusal> {
  const admin = createSupabaseAdminClient();
  const { data: application, error } = await admin
    .from('time_correction_applications')
    .select('id, source_fingerprint, applied_snapshot, request_id')
    .eq('id', input.sourceId)
    .eq('organization_id', input.organizationId)
    .maybeSingle();
  if (error) {
    logReadFailure('loadSourceContext: correction application failed', error);
    return 'correction_timeline_unavailable';
  }
  if (!application || !isTimeCorrectionSnapshot(application.applied_snapshot)) {
    return 'source_not_found';
  }
  const { data: request, error: requestError } = await admin
    .from('time_correction_requests')
    .select('subject_employee_record_id')
    .eq('id', application.request_id)
    .eq('organization_id', input.organizationId)
    .maybeSingle();
  if (requestError) {
    logReadFailure('loadSourceContext: correction request failed', requestError);
    return 'correction_timeline_unavailable';
  }
  const effectiveOwners = new Set(application.applied_snapshot.facts.map((fact) => fact.employeeRecordId));
  const effectiveOwner =
    effectiveOwners.size === 1 ? effectiveOwners.values().next().value : request?.subject_employee_record_id;
  if (effectiveOwner !== input.subject.id) return 'source_not_found';
  const recorded = await recordedAfterApplication(input, application.id, application.applied_snapshot.facts);
  if (typeof recorded === 'string') return recorded;
  return {
    source: {
      kind: 'correction_application',
      id: application.id,
      version: application.source_fingerprint,
    },
    snapshot: { schemaVersion: 1, facts: [...application.applied_snapshot.facts, ...recorded] },
  };
}

/**
 * What live capture recorded after a correction that left its time open, as the readers count it
 * (`recordedAfterOpenFact`): a next correction can change that end too.
 */
async function recordedAfterApplication(
  input: SourceQuery,
  applicationId: string,
  facts: readonly TimeCorrectionFact[],
): Promise<TimeCorrectionFact[] | 'correction_timeline_unavailable'> {
  const open = openFactOf(facts);
  const window = correctionTimelineWindow(facts);
  if (!open || !window) return [];
  const { from, to, userIds } = window;
  const applications = await loadApprovedCorrectionProjection(createSupabaseAdminClient(), {
    organizationId: input.organizationId,
    userIds,
    from,
    to,
  }).catch((error: unknown) => {
    logReadFailure('loadSourceContext: approved corrections failed', error);
    return null;
  });
  if (!applications) return 'correction_timeline_unavailable';
  const applicationById = new Map(applications.map((entry) => [entry.applicationId, entry]));
  const application = applicationById.get(applicationId);
  const segments = await Promise.all(
    (application ? replacedSegmentIds(application, applicationById) : []).map((sourceId) =>
      loadSegmentContext({ ...input, sourceId }),
    ),
  );
  if (segments.includes('correction_timeline_unavailable')) return 'correction_timeline_unavailable';
  return segments.flatMap((context) =>
    typeof context === 'string' || !context.segment
      ? []
      : recordedOfSegment(open, context.segment.id, context.snapshot.facts),
  );
}

const recordedOfSegment = (
  open: TimeCorrectionFact,
  segmentId: string,
  facts: readonly TimeCorrectionFact[],
) => facts.flatMap((fact) => recordedAfterOpenFact(open, segmentId, fact) ?? []);

/** The facts and version of one named source; no source reads as an empty snapshot. */
export async function loadSourceContext(input: {
  organizationId: string;
  subject: EmployeeIdentity;
  source: SubmitTimeCorrectionInput['source'];
}): Promise<SourceContext | SourceRefusal> {
  if (!input.source) return { source: null, snapshot: { schemaVersion: 1, facts: [] } };
  const query = { organizationId: input.organizationId, subject: input.subject, sourceId: input.source.id };
  if (input.source.kind === 'legacy_entry') return loadLegacyEntryContext(query);
  if (input.source.kind === 'canonical_segment') return loadSegmentContext(query);
  if (input.source.kind === 'correction_application') return loadApplicationContext(query);
  return 'source_not_found';
}
