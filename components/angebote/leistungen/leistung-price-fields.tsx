'use client';

import { FormPair } from '@/components/shared/form-layout';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import type { LeistungPriceForm } from './leistung-form-state';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

/**
 * First day, sale price and internal cost rate of one price version. The
 * control ids start with `prefix`, so the create dialog and the price dialog
 * keep their own.
 */
export function LeistungPriceFields({
  prefix,
  unitLabel,
  form,
  onChange,
  errors,
}: {
  prefix: string;
  /** The short unit label the amounts are per, „Std“. */
  unitLabel: string | null;
  form: LeistungPriceForm;
  onChange: (form: LeistungPriceForm) => void;
  errors: Record<string, string | undefined>;
}) {
  // The picker answers the chosen day as the browser's local midnight: keep that
  // calendar day (toLocalDateString), never the Berlin day of the instant.
  const perUnit = unitLabel ? `Netto je ${unitLabel}.` : 'Netto je Einheit.';
  return (
    <>
      <Field
        density="form"
        label="Gültig ab"
        htmlFor={`${prefix}-valid-from`}
        required
        error={errors[`${prefix}-valid-from`]}
      >
        <DatePicker
          id={`${prefix}-valid-from`}
          ariaLabel="Gültig ab"
          value={parseIsoLocalDate(form.validFrom)}
          onChange={(date) => onChange({ ...form, validFrom: date ? toLocalDateString(date) : '' })}
        />
      </Field>
      <FormPair>
        <Field
          density="form"
          label="Verkaufspreis"
          htmlFor={`${prefix}-sale-price`}
          required
          description={perUnit}
          error={errors[`${prefix}-sale-price`]}
        >
          <Input
            kind={AMOUNT_KIND}
            value={form.salePrice}
            onChange={(event) => onChange({ ...form, salePrice: event.target.value })}
            placeholder="0,00"
          />
        </Field>
        <Field
          density="form"
          label="Kostensatz"
          htmlFor={`${prefix}-cost-rate`}
          description="Intern, erscheint nie im Angebot."
          error={errors[`${prefix}-cost-rate`]}
        >
          <Input
            kind={AMOUNT_KIND}
            value={form.costRate}
            onChange={(event) => onChange({ ...form, costRate: event.target.value })}
            placeholder="0,00"
          />
        </Field>
      </FormPair>
    </>
  );
}
