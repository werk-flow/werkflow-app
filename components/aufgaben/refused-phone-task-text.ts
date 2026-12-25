import type { AttentionTask } from '@/lib/attention/types';
import { formatBerlinDateTime } from '@/lib/utils';

/** When the phone says the work was captured, and its job. The device's clock can be wrong, so the time is the phone's. */
export function refusedPhoneOrigin({
  capturedAt,
  jobLabel,
}: Extract<AttentionTask, { sourceType: 'field_sync_refusal' }>): string {
  const captured = `Laut Handy am ${formatBerlinDateTime(capturedAt)}`;
  return jobLabel ? `${captured} · ${jobLabel}` : captured;
}
