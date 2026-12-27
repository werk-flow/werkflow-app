import type { CalendarWorkBlock } from '@/lib/time-tracking/calendar-blocks';
import { TIME_ENTRY_STATUS_LABELS, type EntryChangeRequestMap } from '@/lib/time-tracking/types';

const PENDING = {
  deletion: { kind: 'deletion', label: TIME_ENTRY_STATUS_LABELS.pending_delete },
  correction: { kind: 'correction', label: 'Korrektur ausstehend' },
  approval: { kind: 'approval', label: 'Freigabe ausstehend' },
} as const;

/** A submission and a correction both set isPending. Read the source before naming either one. */
export function dayBlockPending(
  block: CalendarWorkBlock,
  requests: EntryChangeRequestMap,
): (typeof PENDING)[keyof typeof PENDING] | null {
  let correction = false;
  let approval = block.isPending;
  for (const entry of block.sourceEntries) {
    const kind = entry.pendingCorrectionKind ?? requests[entry.id]?.changeType;
    if (entry.status === 'pending_delete' || kind === 'delete') return PENDING.deletion;
    if ((kind || entry.pendingCorrectionRequestId) && kind !== 'add' && kind !== 'missed_clock')
      correction = true;
    if (entry.status === 'pending') approval = true;
  }
  if (correction) return PENDING.correction;
  return approval ? PENDING.approval : null;
}
