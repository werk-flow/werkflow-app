import { RecordRow } from '@/components/shared/record-rows';
import { StatusPill } from '@/components/ui/badge';
import { DELIVERY_STATE_LABELS } from '@/lib/delivery/delivery-types';

/** One send of a delivery list while it loads: when it went out, how, and its state. */
export function DeliveryRowSkeleton() {
  return (
    <RecordRow
      loading
      kind="dated"
      date=""
      time="12:00"
      title=""
      meta="E-Mail"
      status={
        <StatusPill domain="delivery" state="sent">
          {DELIVERY_STATE_LABELS.sent}
        </StatusPill>
      }
    />
  );
}
