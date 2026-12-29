import { useMemo, useRef } from 'react';
import { MetadataSaveError, type MetadataField } from '@/components/shared/metadata-section';
import { useBanner } from '@/components/ui/banner';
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
  const { showBanner } = useBanner();
  const dismissConflict = useRef<() => void>(null);
  const attempt = usePayloadAttemptKey();
  const settle = useSettleOnChange(version);
  const [entry] = dates.items;
  const editable = values && (state === 'to_check' || state === 'disputed');
  const day = entry ? entry.item.day : saved;
  // The editor replaces the value span. Its draft belongs to the last version shown there.
  const displayed = useRef(version);
  const text = day ? formatGermanDate(day) : '—';
  const field: MetadataField = {
    label: 'Skonto bis',
    value: (
      <span
        {...unconfirmedMarker(entry?.isOptimistic)}
        ref={(node) => {
          if (node) displayed.current = version;
        }}
      >
        {text}
      </span>
    ),
    editableConfig: {
      type: 'date',
      currentValue: saved ?? '',
      nullable: !!saved,
      onSave: async (value) => {
        dismissConflict.current?.();
        const since = settle.markChange();
        const payload = { invoiceId: id, organizationId, version: displayed.current, day: value || null };
        dates.update(id, { id, day: payload.day });
        const result = await saveSkontoDay({
          ...payload,
          attemptKey: attempt.keyFor(JSON.stringify(payload)),
        }).catch(() => null);
        if (!result?.success) {
          dates.revert(id, invoiceRefusalText(result?.error ?? 'unconfirmed'), (message) => {
            // The refresh can remove both the finding and its inline error.
            if (result?.error === 'stale_version') {
              dismissConflict.current = showBanner({
                variant: 'error',
                message: payload.day
                  ? 'Die Skontofrist bis zum ' + formatGermanDate(payload.day) + ' wurde nicht gespeichert.'
                  : 'Die Skontofrist wurde nicht gelöscht.',
              });
            }
            throw new MetadataSaveError(message);
          });
          return;
        }
        attempt.settle();
        // A repeated save can answer for a version that was on screen before it started.
        if (version < result.version) await settle(since);
        dates.discard(id);
      },
    },
  };
  const finding = record.reading?.findings.some((f) => f.code === 'skonto_terms');
  const facts = finding
    ? { label: field.label, value: <span {...unconfirmedMarker(entry?.isOptimistic)}>{text}</span> }
    : field;
  return { field: editable ? field : null, facts: editable ? facts : null, day, saving: dates.hasPending };
}
