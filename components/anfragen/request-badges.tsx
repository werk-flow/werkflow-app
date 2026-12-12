import {
  REQUEST_STATUS_CLASSES,
  REQUEST_URGENCY_CLASSES,
  REQUEST_ALERT_CLASSES,
} from '@/components/auftraege/status-classes';
import { cn } from '@/lib/utils';
import {
  REQUEST_STATUS_LABELS,
  REQUEST_URGENCY_LABELS,
  type RequestStatus,
  type RequestUrgency,
} from '@/lib/requests/types';

// Quiet, semantic badges: status stays neutral except the two states that
// carry meaning at a glance (converted or attached = done-green, emergency = red).

function RequestPill({ tone, label }: { tone: string; label: string }) {
  return (
    <span
      className={cn('inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium', tone)}
    >
      {label}
    </span>
  );
}

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return <RequestPill tone={REQUEST_STATUS_CLASSES[status]} label={REQUEST_STATUS_LABELS[status]} />;
}

/** An open request whose promised callback has passed. */
export function CallbackOverdueBadge() {
  return <RequestPill tone={REQUEST_ALERT_CLASSES} label="Rückruf überfällig" />;
}

export function RequestUrgencyBadge({ urgency }: { urgency: RequestUrgency }) {
  return <RequestPill tone={REQUEST_URGENCY_CLASSES[urgency]} label={REQUEST_URGENCY_LABELS[urgency]} />;
}

/**
 * The detail header's status and urgency, kept on one line: `PageHeader`
 * wraps each top-level badge on its own, so this group wraps as a whole.
 */
export function RequestHeaderBadges({ status, urgency }: { status: RequestStatus; urgency: RequestUrgency }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <RequestStatusBadge status={status} />
      <RequestUrgencyBadge urgency={urgency} />
    </span>
  );
}
