// Isolated server state of the time approval cards and the entry details
// dialog: the reads return the current lists, and every decision waits in the
// write gate until the spec answers it. An accepted decision leaves the list,
// so the follow-up read agrees with the server.
import type {
  ChangeRequest,
  ChangeRequestWithDetails,
  PendingSession,
  ReviewEntryResult,
  TimeEntry,
  UpdateEntryResult,
  WorkSession,
} from '@/lib/time-tracking/types';
import type { TimeCorrectionRequest, TimeCorrectionResult } from '@/lib/time-corrections/types';
import { holdWrite } from './held-write-boundary';

const organizationId = 'contract-organization';
const createdAt = '2026-10-01T16:00:00.000Z';

function contractEntry(
  id: string,
  entryType: TimeEntry['entryType'],
  timestamp: string,
  status: TimeEntry['status'],
): TimeEntry {
  return {
    id,
    userId: 'contract-worker',
    organizationId,
    entryType,
    timestamp,
    isManual: true,
    jobId: null,
    status,
    reviewedBy: null,
    reviewedAt: null,
    createdAt,
    updatedAt: createdAt,
  };
}

const sessionClockIn = contractEntry(
  'contract-session-in',
  'clock_in',
  '2026-10-01T06:00:00.000Z',
  'pending',
);
const sessionClockOut = contractEntry(
  'contract-session-out',
  'clock_out',
  '2026-10-01T14:00:00.000Z',
  'pending',
);

const pendingSession: PendingSession = {
  id: sessionClockIn.id,
  userId: 'contract-worker',
  firstName: 'Svenja',
  lastName: 'Sommer',
  clockIn: sessionClockIn,
  clockOut: sessionClockOut,
  entryIds: [sessionClockIn.id, sessionClockOut.id],
  date: '2026-10-01',
  createdAt,
  jobTitle: null,
};

const changeRequest: ChangeRequestWithDetails = {
  id: 'contract-change-request',
  entryId: 'contract-change-entry',
  pairedEntryId: null,
  organizationId,
  requestedBy: 'contract-worker',
  changeType: 'edit',
  proposedTimestamp: '2026-10-01T05:30:00.000Z',
  originalTimestamp: '2026-10-01T06:30:00.000Z',
  status: 'pending',
  reviewedBy: null,
  reviewedAt: null,
  createdAt,
  updatedAt: createdAt,
  entry: contractEntry('contract-change-entry', 'clock_in', '2026-10-01T06:30:00.000Z', 'approved'),
  pairedEntry: null,
  requesterFirstName: 'Clemens',
  requesterLastName: 'Clausen',
};

const correctionRequest: TimeCorrectionRequest = {
  id: 'contract-correction',
  organizationId,
  subjectEmployeeRecordId: 'contract-worker-record',
  subjectUserId: 'contract-worker',
  requestedBy: 'contract-worker',
  kind: 'edit',
  status: 'submitted',
  currentRevision: 1,
  reviewedBy: null,
  reviewedAt: null,
  decisionComment: null,
  createdAt,
  updatedAt: createdAt,
  revision: {
    revision: 1,
    reason: 'Baustelle früher verlassen',
    beforeSnapshot: { schemaVersion: 1, facts: [] },
    proposedSnapshot: { schemaVersion: 1, facts: [] },
    createdBy: 'contract-worker',
    createdAt,
  },
  requesterName: 'Karla Kaiser',
  subjectName: 'Karla Kaiser',
  canReview: true,
  canWithdraw: false,
  canResubmit: false,
  activities: { before: [], proposed: [] },
};

/** The recorded instants of the work block the entry details dialog edits. */
export type RecordedWorkBlock = Record<'clock_in' | 'break_start' | 'break_end' | 'clock_out', string>;

declare global {
  interface Window {
    /** The block „Eintrag öffnen“ shows; without one it shows the orphan clock-in. */
    uiContractWorkBlock?: RecordedWorkBlock;
    /** Each accepted `updateEntry`: the entry and its new instant, in order. */
    uiContractEntryTimes: Array<[entryId: string, timestamp: string]>;
    uiContractTimeApprovals: {
      sessions: PendingSession[];
      changeRequests: ChangeRequestWithDetails[];
      corrections: TimeCorrectionRequest[];
      /** Reads of the pending sessions so far. */
      sessionReads: number;
    };
  }
}

/** The `updated_at` every review writes: its transaction's stamp. */
export const REVIEW_STAMP = '2026-10-02T08:00:00.123456+00:00';

window.uiContractEntryTimes = [];
window.uiContractTimeApprovals = {
  sessions: [pendingSession],
  changeRequests: [changeRequest],
  corrections: [correctionRequest],
  sessionReads: 0,
};

export function readTimeApprovalContract(
  kind: 'pending-sessions' | 'pending-change-requests' | 'time-correction-requests',
):
  | { success: true; sessions: PendingSession[] }
  | { success: true; requests: ChangeRequestWithDetails[] }
  | { success: true; requests: TimeCorrectionRequest[] } {
  const state = window.uiContractTimeApprovals;
  if (kind === 'pending-sessions') {
    state.sessionReads += 1;
    return { success: true, sessions: structuredClone(state.sessions) };
  }
  if (kind === 'pending-change-requests')
    return { success: true, requests: structuredClone(state.changeRequests) };
  return { success: true, requests: structuredClone(state.corrections) };
}

export async function reviewEntriesContract(
  entryIds: string[],
  decision: 'approved' | 'rejected',
): Promise<ReviewEntryResult> {
  const refusal = await holdWrite('review-entries', { entryIds, decision });
  if (refusal) return { success: false, error: refusal };
  const state = window.uiContractTimeApprovals;
  state.sessions = state.sessions.filter((session) => !session.entryIds.some((id) => entryIds.includes(id)));
  const [entryId = ''] = entryIds;
  return { success: true, reviewed: entryIds.length, stamp: { entryId, updatedAt: REVIEW_STAMP } };
}

export async function reviewChangeRequestContract(
  requestId: string,
  action: 'approve' | 'reject',
): Promise<{ success: true; request: ChangeRequest } | { success: false; error: string }> {
  const refusal = await holdWrite('review-change-request', { requestId, action });
  if (refusal) return { success: false, error: refusal };
  const state = window.uiContractTimeApprovals;
  state.changeRequests = state.changeRequests.filter((request) => request.id !== requestId);
  return {
    success: true,
    request: { ...changeRequest, status: action === 'approve' ? 'approved' : 'rejected' },
  };
}

export async function reviewTimeCorrectionContract(input: {
  requestId: string;
  decision: 'approve' | 'reject' | 'clarify';
}): Promise<TimeCorrectionResult> {
  const refusal = await holdWrite('review-time-correction', input);
  if (refusal) return { success: false, error: refusal };
  const state = window.uiContractTimeApprovals;
  state.corrections = state.corrections.filter((request) => request.id !== input.requestId);
  return {
    success: true,
    requestId: input.requestId,
    status:
      input.decision === 'approve'
        ? 'approved'
        : input.decision === 'reject'
          ? 'rejected'
          : 'clarification_required',
    replayed: false,
  };
}

/** The scripted work block as the calendar's session, each entry named after its type. */
export function workBlockSession(block: RecordedWorkBlock): WorkSession & { sourceEntries: TimeEntry[] } {
  const entry = (entryType: TimeEntry['entryType']) =>
    contractEntry(entryType, entryType, block[entryType], 'approved');
  const clockIn = entry('clock_in');
  const clockOut = entry('clock_out');
  return {
    clockIn,
    clockOut,
    sourceEntries: [clockIn, entry('break_start'), entry('break_end'), clockOut],
    durationMinutes: null,
    jobId: null,
    isOrphan: false,
    pendingState: 'none',
  };
}

/** The dialog's change of one recorded time. */
export async function updateEntryContract(
  entryId: string,
  { timestamp = '' }: { timestamp?: string },
): Promise<UpdateEntryResult> {
  const refusal = await holdWrite('update-entry', { entryId, timestamp });
  if (refusal) return { success: false, error: refusal };
  window.uiContractEntryTimes.push([entryId, timestamp]);
  return { success: true, entry: contractEntry(entryId, 'clock_in', timestamp, 'approved') };
}

/** A deletion the server turns into a change request for the office to approve. */
export async function deleteEntryContract(
  entryId: string,
): Promise<{ success: true; request: ChangeRequest } | { success: false; error: string }> {
  const refusal = await holdWrite('delete-entry', { entryId });
  if (refusal) return { success: false, error: refusal };
  return {
    success: true,
    request: {
      ...changeRequest,
      id: 'contract-delete-request',
      entryId,
      changeType: 'delete',
      proposedTimestamp: null,
    },
  };
}
