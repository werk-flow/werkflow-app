import { StatusPill } from '@/components/ui/badge';
import { Marker } from '@/components/ui/marker';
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
  return <Marker name="overdue">Rückruf überfällig</Marker>;
}

export function RequestUrgencyBadge({ urgency }: { urgency: RequestUrgency }) {
  const label = REQUEST_URGENCY_LABELS[urgency];
  if (urgency === 'hoch' || urgency === 'notfall')
    return <Marker name={urgency === 'hoch' ? 'high' : 'emergency'}>{label}</Marker>;
  return (
    <StatusPill domain="requestUrgency" state={urgency} size="sm">
      {label}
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
