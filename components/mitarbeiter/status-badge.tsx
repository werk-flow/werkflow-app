'use client';

import { StatusPill } from '@/components/ui/badge';
import { HIDDEN_STATUS_HINT, type StatusVisibility } from './member-status-visibility';

const PRESENCE_LABELS = {
  working: 'Arbeitet',
  working_pending: 'Arbeitet (ausstehend)',
  on_break: 'Macht Pause',
  clocked_out: 'Nicht eingestempelt',
} as const;

interface StatusBadgeProps {
  status?: 'clocked_out' | 'working' | 'on_break' | undefined;
  isClockedIn: boolean;
  /** Whether the current working status is based on a pending entry */
  isPending?: boolean;
  visibility?: StatusVisibility | undefined;
}

export function StatusBadge({
  isClockedIn,
  status,
  isPending = false,
  visibility = 'visible',
}: StatusBadgeProps) {
  const effectiveStatus = status ?? (isClockedIn ? 'working' : 'clocked_out');
  const presence =
    visibility !== 'visible'
      ? 'unknown'
      : effectiveStatus === 'working' && isPending
        ? 'working_pending'
        : effectiveStatus;
  const hint = visibility === 'hidden' ? HIDDEN_STATUS_HINT : undefined;

  return (
    <span title={hint} className="inline-flex">
      <StatusPill domain="presence" state={presence} size="sm">
        {/* A neutral label, never one that reads as „this person is unavailable“. */}
        {visibility === 'hidden'
          ? 'Status nicht sichtbar'
          : presence === 'unknown'
            ? 'Status nicht geladen'
            : PRESENCE_LABELS[presence]}
        {hint ? <span className="sr-only">. {hint}</span> : null}
      </StatusPill>
    </span>
  );
}
