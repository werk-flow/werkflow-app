'use client';

import { StatusPill } from '@/components/ui/badge';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { festpreisKey, festpreisOpenCents, rowFieldId } from '@/lib/orders/billing-form';
import type { FestpreisSource } from '@/lib/orders/billing-types';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { BillingFigures, BillingStepRow, BillingRowFields } from './billing-row';
import { ChoiceField, ReasonField, type RowFieldProps } from './billing-row-fields';

/**
 * The Festpreis of work without an order, by its newest Abrechnungsgrundlage
 * version: what was agreed and what steps handed on of it, and a part of what
 * remains by its amount, billed at most once in total.
 */
export function FestpreisRow({
  festpreis,
  form,
  errors,
  disabled,
  onChange,
}: RowFieldProps & { festpreis: FestpreisSource }) {
  const key = festpreisKey(festpreis);
  const open = festpreisOpenCents(festpreis);
  const { billable, excluded } = festpreis.handedOn;
  const over = billable + excluded > festpreis.fixedPriceCents;
  return (
    <BillingStepRow
      label={`Festpreis: ${festpreis.name}`}
      name={<span className="whitespace-pre-line">{festpreis.name}</span>}
      status={
        <StatusPill domain="billingReview" state={over ? 'over_reviewed' : open === 0 ? 'reviewed' : 'open'}>
          {over
            ? 'Mehr geprüft als vereinbart'
            : open === 0
              ? 'Vollständig geprüft'
              : `Offen ${formatScreenEuroCents(open)}`}
        </StatusPill>
      }
      figures={
        <BillingFigures
          figures={[
            `Festpreis ${formatScreenEuroCents(festpreis.fixedPriceCents)} netto, Fassung ${festpreis.version}`,
            `davon abrechenbar ${formatScreenEuroCents(billable)}`,
            `ausgeschlossen ${formatScreenEuroCents(excluded)}`,
          ]}
        />
      }
    >
      {over && (
        <p>
          Der Festpreis ist jetzt niedriger, als die Schritte schon geprüft haben. Korrigiere unten den
          passenden Schritt.
        </p>
      )}
      {open > 0 && (
        <BillingRowFields>
          <ChoiceField
            id={rowFieldId(key, 'choice')}
            form={form}
            errors={errors}
            disabled={disabled}
            onChange={onChange}
          />
          {form.choice !== 'skip' && (
            <Field
              density="form"
              label="Betrag netto"
              htmlFor={rowFieldId(key, 'price')}
              required
              error={errors[rowFieldId(key, 'price')]}
            >
              <Input
                kind={AMOUNT_KIND}
                id={rowFieldId(key, 'price')}
                value={form.price}
                disabled={disabled}
                onChange={(event) => onChange({ ...form, price: event.target.value })}
              />
            </Field>
          )}
          <ReasonField
            id={rowFieldId(key, 'reason')}
            form={form}
            errors={errors}
            disabled={disabled}
            onChange={onChange}
          />
        </BillingRowFields>
      )}
    </BillingStepRow>
  );
}
