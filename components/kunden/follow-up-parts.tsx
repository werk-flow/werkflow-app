import { Marker } from '@/components/ui/marker';
import { isFollowUpOverdue } from '@/lib/customer-relationships/resolution';
import type { ClientFollowUp } from '@/lib/customer-relationships/types';
import { formatBerlinDateTime } from '@/lib/utils';

/** The signs a follow-up carries wherever it stands: late, or without a person who can do it. */
export function FollowUpMarkers({ followUp }: { followUp: ClientFollowUp }) {
  return (
    <>
      {isFollowUpOverdue(followUp.dueAt, followUp.status) && <Marker name="overdue">Überfällig</Marker>}
      {!followUp.ownerIsActiveManager && <Marker family="waiting">Neu zuweisen</Marker>}
    </>
  );
}

/** „Anna Büro · fällig 10.12.2026, 16:00“ */
export function followUpDueText(followUp: ClientFollowUp): string {
  return `${followUp.ownerName} · fällig ${formatBerlinDateTime(followUp.dueAt)}`;
}
