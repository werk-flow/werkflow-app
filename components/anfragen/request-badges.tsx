import { StatusPill } from '@/components/ui/badge';
import { Marker } from '@/components/ui/marker';
import {
  REQUEST_STATUS_LABELS,
  REQUEST_URGENCY_LABELS,
  type RequestStatus,
  type RequestUrgency,
} from '@/lib/requests/types';

export function RequestStatusBadge({ status, list = false }: { status: RequestStatus; list?: boolean }) {
  return (
    <StatusPill domain="request" state={status} size={list ? 'md' : 'sm'}>
      {REQUEST_STATUS_LABELS[status]}
    </StatusPill>
  );
}

/** An open request whose promised callback has passed. */
export function CallbackOverdueBadge({ secondary = false }: { secondary?: boolean }) {
  return (
    <Marker name="overdue" secondary={secondary}>
      Rückruf überfällig
    </Marker>
  );
}

export function RequestUrgencyBadge({
  urgency,
  secondary = false,
}: {
  urgency: RequestUrgency;
  secondary?: boolean;
}) {
  const label = REQUEST_URGENCY_LABELS[urgency];
  if (urgency === 'hoch' || urgency === 'notfall')
    return (
      <Marker secondary={secondary} name={urgency === 'hoch' ? 'high' : 'emergency'}>
        {label}
      </Marker>
    );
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
