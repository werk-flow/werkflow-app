import { StatusPill } from '@/components/shared/status-pill';
import {
  REQUEST_STATUS_LABELS,
  REQUEST_URGENCY_LABELS,
  type RequestStatus,
  type RequestUrgency,
} from '@/lib/requests/types';

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return (
    <StatusPill domain="request" state={status} size="sm">
      {REQUEST_STATUS_LABELS[status]}
    </StatusPill>
  );
}

/** An open request whose promised callback has passed. */
export function CallbackOverdueBadge() {
  return (
    <StatusPill domain="requestCallback" state="overdue" size="sm">
      Rückruf überfällig
    </StatusPill>
  );
}

export function RequestUrgencyBadge({ urgency }: { urgency: RequestUrgency }) {
  return (
    <StatusPill domain="requestUrgency" state={urgency} size="sm">
      {REQUEST_URGENCY_LABELS[urgency]}
    </StatusPill>
  );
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
