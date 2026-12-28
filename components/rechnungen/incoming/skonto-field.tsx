import { useMemo } from 'react';
import { MetadataSaveError, type MetadataField } from '@/components/shared/metadata-section';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { saveSkontoDay } from '@/lib/incoming-invoices/decision-actions';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { invoiceRefusalText } from '@/lib/incoming-invoices/write-refusals';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { formatGermanDate } from '@/lib/utils';

export function useSkontoDay(record: InvoiceRecord, organizationId: string) {
  const { id, version, values, state } = record;
  const saved = values?.skonto_until ?? null;
  const items = useMemo(() => [{ id, day: saved }], [id, saved]);
  const dates = useOptimisticList({ items, getId: (item) => item.id, placement: { strategy: 'no-inserts' } });
  const attempt = usePayloadAttemptKey();
  const settle = useSettleOnChange(version);
  const [entry] = dates.items;
  const editable = values && (state === 'to_check' || state === 'disputed');
  const day = entry ? entry.item.day : saved;
  const field: MetadataField = {
    label: 'Skonto bis',
    value: <span {...unconfirmedMarker(entry?.isOptimistic)}>{day ? formatGermanDate(day) : '—'}</span>,
    editableConfig: {
      type: 'date',
      currentValue: saved ?? '',
      nullable: !!saved,
      onSave: async (value) => {
        const since = settle.markChange();
        const payload = { invoiceId: id, organizationId, version, day: value || null };
        dates.update(id, { id, day: payload.day });
        const result = await saveSkontoDay({
          ...payload,
          attemptKey: attempt.keyFor(JSON.stringify(payload)),
        }).catch(() => null);
        if (!result?.success) {
          dates.revert(id, invoiceRefusalText(result?.error ?? 'unconfirmed'), (message) => {
            throw new MetadataSaveError(message);
          });
          return;
        }
        attempt.settle();
        await settle(since);
        dates.discard(id);
      },
    },
  };
  return { field: editable ? field : null, day, saving: dates.hasPending };
}
