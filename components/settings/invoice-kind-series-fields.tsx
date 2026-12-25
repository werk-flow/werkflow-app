'use client';

import { KindSeriesPairs } from '@/components/settings/invoice-settings-parts';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type { InvoiceNumberSeries, KindSeries } from '@/lib/invoices/settings';

/** Which series each kind issues from; one series may serve several kinds, an inactive one none. */
export function KindSeriesFields({
  series,
  kinds,
  disabled,
  onChange,
}: {
  series: readonly InvoiceNumberSeries[];
  kinds: KindSeries;
  disabled: boolean;
  onChange: (kinds: Partial<KindSeries>) => void;
}) {
  const choices = series.filter((one) => one.active).map((one) => ({ value: one.id, label: one.name }));
  return (
    <KindSeriesPairs
      field={(kind, label) => (
        <Field density="form" label={label} htmlFor={`invoice-kind-series-${kind}`}>
          <SearchableSelect
            options={choices}
            value={kinds[kind]}
            onChange={(seriesId) => onChange({ [kind]: seriesId })}
            placeholder="Bitte wählen"
            searchPlaceholder="Nummernkreis suchen…"
            emptyMessage="Kein aktiver Nummernkreis gefunden"
            disabled={disabled}
          />
        </Field>
      )}
    />
  );
}
