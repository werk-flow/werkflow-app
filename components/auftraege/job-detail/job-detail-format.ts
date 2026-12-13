import { formatDuration } from '@/lib/time-tracking/helpers';
import { normalizeJobPlannedTime } from '@/lib/jobs/types';

export function formatPlannedTime(plannedTime: string | null): string {
  return normalizeJobPlannedTime(plannedTime) ?? '—';
}

export function formatDurationOrDash(minutes: number | null): string {
  if (minutes === null || minutes === undefined) return '—';
  return formatDuration(minutes);
}
