'use client';

import { StatusPill } from '@/components/shared/status-pill';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { festpreisKey, festpreisOpenCents, rowFieldId } from '@/lib/orders/billing-form';
import type { BillingReview, FestpreisSource } from '@/lib/orders/billing-types';
import { ChoiceField, ReasonField, type RowFieldProps } from './billing-row-fields';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

// The review of work without an order, by its newest Abrechnungsgrundlage
// version: what the version says, and its Festpreis.

/**
 * The Festpreis of work without an order: what was agreed and what steps
 * handed on of it, and a part of what remains by its amount, billed at most
 * once in total.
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
    <div
      role="group"
      aria-label={`Festpreis: ${festpreis.name}`}
      className="space-y-3 rounded-lg border bg-card p-4 text-sm shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium whitespace-pre-line wrap-anywhere">{festpreis.name}</p>
        <StatusPill domain="billingReview" state={over ? 'over_reviewed' : open === 0 ? 'reviewed' : 'open'}>
          {over
            ? 'Mehr geprüft als vereinbart'
            : open === 0
              ? 'Vollständig geprüft'
              : `Offen ${formatEuroCents(open)}`}
        </StatusPill>
      </div>
      <p className="text-muted-foreground">
        {[
          `Festpreis ${formatEuroCents(festpreis.fixedPriceCents)} netto, Fassung ${festpreis.version}`,
          `davon abrechenbar ${formatEuroCents(billable)}`,
          `ausgeschlossen ${formatEuroCents(excluded)}`,
        ].join(' · ')}
      </p>
      {over && (
        <p>
          Der Festpreis ist jetzt niedriger, als die Schritte schon geprüft haben. Korrigiere unten den
          passenden Schritt.
        </p>
      )}
      {open > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <ChoiceField
            id={rowFieldId(key, 'choice')}
            form={form}
            errors={errors}
            disabled={disabled}
            onChange={onChange}
          />
          {form.choice !== 'skip' && (
            <Field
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
        </div>
      )}
    </div>
  );
}

/** How the work without an order is reviewed, by its newest Abrechnungsgrundlage version. */
export function ChargingBasisNote({ basis }: { basis: NonNullable<BillingReview['chargingBasis']> }) {
  return (
    <p className="text-sm text-muted-foreground">
      {basis.kind === 'festpreis'
        ? `Abrechnungsgrundlage, Fassung ${basis.version}: Festpreis. Arbeitszeit, Fahrtzeit und Material sind als „Im Festpreis enthalten“ vorbelegt. Du kannst sie auch abrechnen.`
        : `Abrechnungsgrundlage, Fassung ${basis.version}: nach Aufwand. Arbeitszeit, Fahrtzeit und Material sind zu den vereinbarten Sätzen vorbelegt.`}
    </p>
  );
}
