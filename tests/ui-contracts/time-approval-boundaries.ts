// Isolated server state of the time approval cards and the entry details
// dialog: the reads return the current lists, and every decision waits in the
// write gate until the spec answers it. An accepted decision leaves the list,
// so the follow-up read agrees with the server.
import type {
  ChangeRequest,
  ChangeRequestWithDetails,
  PendingSession,
  ReviewEntryResult,
  SeenEntry,
  TimeEntry,
} from '@/lib/time-tracking/types';
import { calculateCalendarWorkBlocks, type CalendarWorkBlock } from '@/lib/time-tracking/calendar-blocks';
import {
  getDefaultTimeTrackingSettings,
  type OrganizationTimeTrackingSettings,
} from '@/lib/time-tracking/settings';
import { approvalBlocks } from '@/lib/time-tracking/pending-sessions';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { z } from '@/lib/zod';
import { submittedEntries } from '@/lib/time-tracking/types';
import type { getPendingSessionDetails } from '@/lib/time-tracking/review-actions';
import type { deleteEntry, saveEntryBlock } from '@/lib/time-tracking/entry-block-actions';
import type { TimeCorrectionRequest, TimeCorrectionResult } from '@/lib/time-corrections/types';
import { holdWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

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
  breaks: [],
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
export type RecordedWorkBlock = {
  clock_in: string;
  /** Absent while the block runs. */
  clock_out?: string;
  break_start?: string;
  break_end?: string;
  /** A second break after the first. */
  laterBreak?: { start: string; end: string };
  /** Its entries wait for their approval. */
  pending?: true;
  /** The break ends on another job, so the block ends with it. */
  jobAfterBreak?: string;
  /** The organization deducts the automatic break instead of recorded ones. */
  automaticBreak?: boolean;
  /** Whose block it is, when the dialog names the person. */
  employeeName?: string;
  /** The employee opens their own block; else the office opens it. */
  own?: true;
  /** The block's job; the dialog reads its title. */
  jobId?: string;
  /** The version of its entries once somebody changed the block. */
  version?: string;
};

const WORK_BLOCK_IDS = {
  clock_in: '40000000-0000-4000-8000-000000000001',
  break_start: '40000000-0000-4000-8000-000000000002',
  break_end: '40000000-0000-4000-8000-000000000003',
  clock_out: '40000000-0000-4000-8000-000000000004',
} as const;
const WORK_ENTRY_TYPES = ['clock_in', 'break_start', 'break_end', 'clock_out'] as const;
const WORK_BLOCK_TYPES: ReadonlyMap<string, string> = new Map(
  Object.entries(WORK_BLOCK_IDS).map(([entryType, id]) => [id, entryType]),
);

declare global {
  interface Window {
    /** The block „Eintrag öffnen“ shows; without one it shows the orphan clock-in. */
    uiContractWorkBlock?: RecordedWorkBlock;
    /** The entries the accepted saves of a block changed, with their new instants. */
    uiContractEntryTimes: Array<[entryId: string, timestamp: string]>;
    correctionHistory?: { total: number; fail?: boolean; submitted?: 'own' | 'office' };
    releaseCorrections: () => void;
    correctionRead?: 'fail' | 'pair';
    uiContractTimeApprovals: {
      detailReads: number;
      failDetails?: boolean;
      savedBreaks?: Parameters<typeof saveEntryBlock>[0]['addedBreaks'];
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
  detailReads: 0,
};

function readTimeApprovalContract(
  kind: 'pending-sessions' | 'pending-change-requests' | 'time-correction-requests',
):
  | { success: false; error: 'fetch_failed' }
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
  if (window.correctionRead === 'fail') return { success: false, error: 'fetch_failed' };
  const requests = structuredClone(state.corrections);
  if (window.correctionRead === 'pair')
    requests.push({ ...correctionRequest, id: 'second', currentRevision: 2, subjectName: 'Max Muster' });
  return { success: true, requests };
}

async function readOwnCorrectionContract(input: unknown) {
  const { page } = z.object({ page: z.number().int().positive() }).parse(input);
  if (window.holdHistory)
    await new Promise<void>((resolve) => {
      window.releaseCorrections = resolve;
    });
  const { total, fail, submitted } = window.correctionHistory ?? { total: 1 };
  if (fail) return { success: false, error: 'fetch_failed' };
  const request: TimeCorrectionRequest = {
    ...correctionRequest,
    canReview: false,
    canWithdraw: true,
    canResubmit: true,
    status: 'clarification_required',
    decisionComment: 'Um wie viel Uhr?',
  };
  const offset = (page - 1) * LIST_PAGE_SIZE;
  const requests = Array.from(
    { length: Math.min(total - offset, LIST_PAGE_SIZE) },
    (_, index): TimeCorrectionRequest => {
      const position = offset + index + 1;
      if (submitted) {
        const office = submitted === 'office';
        const fact = {
          employeeRecordId: correctionRequest.subjectEmployeeRecordId,
          userId: correctionRequest.subjectUserId,
          jobId: null,
          isManual: true,
        };
        return {
          ...correctionRequest,
          id: 'history-' + position,
          kind: 'add',
          canReview: office,
          canWithdraw: !office,
          revision: {
            ...correctionRequest.revision,
            reason: 'Arbeitsbeginn nach dem Materialeinkauf nachgetragen.',
            proposedSnapshot: {
              schemaVersion: 1,
              facts: [
                {
                  ...fact,
                  factId: 'in',
                  entryType: 'clock_in',
                  timestamp: '2026-10-01T05:00:00Z',
                  activityKind: 'work',
                },
                {
                  ...fact,
                  factId: 'out',
                  entryType: 'clock_out',
                  timestamp: '2026-10-01T07:30:00Z',
                  activityKind: null,
                },
              ],
            },
          },
          activities: {
            before: [],
            proposed: [
              {
                times: '07:00–09:30',
                kind: 'Arbeit',
                job: position === 1 ? null : 'Heizung im Dachgeschoss des Hinterhauses instand setzen',
              },
            ],
          },
        };
      }
      return position === 1 ? request : { ...request, id: 'history-' + position, currentRevision: position };
    },
  );
  return { success: true, page: { requests, total } };
}

async function pendingDetailsContract(input: unknown): ReturnType<typeof getPendingSessionDetails> {
  const state = window.uiContractTimeApprovals;
  state.detailReads += 1;
  const entries = z.array(z.object({ id: z.string() })).parse(input);
  const session = state.sessions.find((item) => item.id === entries[0]?.id);
  if (!session || state.failDetails) {
    state.failDetails = false;
    return { success: false, error: 'fetch_failed' };
  }
  const breaks = state.savedBreaks?.flatMap(({ start, end }) =>
    recordedEntries({ break_start: start, break_end: end }),
  );
  const day = [...submittedEntries(session), ...(breaks ?? [])];
  const blocks = approvalBlocks(session, day, getDefaultTimeTrackingSettings(organizationId));
  return { success: true, blocks: blocks.map((block) => ({ ...block, jobTitle: block.jobId })) };
}

/** The decision on entries as the person saw them: refused as the server does when one has a later version. */
export async function reviewEntriesContract(
  seen: SeenEntry[],
  decision: 'approved' | 'rejected',
): Promise<ReviewEntryResult> {
  const refusal = await holdWrite('review-entries', { entries: seen, decision });
  if (refusal) return { success: false, error: refusal };
  const state = window.uiContractTimeApprovals;
  const blockVersion = window.uiContractWorkBlock?.version ?? createdAt;
  const current = new Map([
    ...[...WORK_BLOCK_TYPES.keys()].map((id) => [id, blockVersion] as const),
    ...state.sessions.flatMap(submittedEntries).map(({ id, updatedAt }) => [id, updatedAt] as const),
  ]);
  if (seen.some(({ id, version }) => current.get(id) !== version))
    return { success: false, error: 'stale_version' };
  const entryIds = seen.map(({ id }) => id);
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

function recordedEntries(recorded: Partial<RecordedWorkBlock>): TimeEntry[] {
  const status = recorded.pending ? 'pending' : 'approved';
  const { laterBreak } = recorded;
  const later = laterBreak
    ? [
        contractEntry('contract-later-break-start', 'break_start', laterBreak.start, status),
        contractEntry('contract-later-break-end', 'break_end', laterBreak.end, status),
      ]
    : [];
  const entries = WORK_ENTRY_TYPES.flatMap((entryType) => {
    const timestamp = recorded[entryType];
    if (!timestamp) return [];
    const entry = contractEntry(WORK_BLOCK_IDS[entryType], entryType, timestamp, status);
    const jobId = entryType === 'break_end' ? (recorded.jobAfterBreak ?? null) : null;
    return [{ ...entry, jobId, updatedAt: recorded.version ?? createdAt }];
  });
  return [...entries, ...later].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

/** The scripted work block as the calendar builds it, with the organization's break rule. */
export function calendarWorkBlock(recorded: RecordedWorkBlock): {
  block: CalendarWorkBlock;
  settings: OrganizationTimeTrackingSettings;
} {
  const [block] = calculateCalendarWorkBlocks(recordedEntries(recorded));
  if (!block) throw new Error('The recorded instants make no block.');
  const settings = getDefaultTimeTrackingSettings(organizationId);
  return { block, settings: recorded.automaticBreak ? { ...settings, breakMode: 'automatic' } : settings };
}

/** The dialog's save of the block: refused as the server does when a named entry has a later version. */
export async function saveEntryBlockContract(
  edit: Parameters<typeof saveEntryBlock>[0],
): ReturnType<typeof saveEntryBlock> {
  const refusal = await holdWrite('save-entry-block', edit);
  if (refusal) return { success: false, error: refusal };
  const { version } = window.uiContractWorkBlock ?? {};
  if (edit.entries.some((entry) => entry.version !== (version ?? createdAt)))
    return { success: false, error: 'stale_version' };
  if (edit.addedBreaks.length) window.uiContractTimeApprovals.savedBreaks = edit.addedBreaks;
  for (const { id, timestamp } of edit.changes)
    if (timestamp) window.uiContractEntryTimes.push([WORK_BLOCK_TYPES.get(id) ?? id, timestamp]);
  return { success: true };
}

/** The dialog's deletion of the block. */
export async function deleteEntryBlockContract(
  block: Parameters<typeof deleteEntry>[0],
): ReturnType<typeof deleteEntry> {
  const refusal = await holdWrite('delete-entry-block', block);
  return refusal ? { success: false, error: refusal } : { success: true };
}

answerReads({
  'pending-session-details': (input) => pendingDetailsContract(input),
  'time-correction-history': (input) => readOwnCorrectionContract(input),
  'pending-sessions': () => readTimeApprovalContract('pending-sessions'),
  'pending-change-requests': () => readTimeApprovalContract('pending-change-requests'),
  'time-correction-requests': () => readTimeApprovalContract('time-correction-requests'),
});
