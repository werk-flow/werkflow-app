'use client';

import { StatusPill } from '@/components/ui/badge';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { openOf, overReviewed, quantityLabel, rowFieldId, sourceKey } from '@/lib/orders/billing-form';
import { hasFixedPrice, isTimeKind, type BillingPrice, type BillingSource } from '@/lib/orders/billing-types';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { BillingFigures, BillingStepRow, BillingRowFields } from './billing-row';
import { ChoiceField, ReasonField, type RowFieldProps } from './billing-row-fields';

function priceLabel(price: Pick<BillingPrice, 'priceQuantity'> & { amountCents: number }, unitLabel: string) {
  return `${formatScreenEuroCents(price.amountCents)} je ${price.priceQuantity === 1 ? '' : `${price.priceQuantity} `}${unitLabel}`;
}

type RowProps = RowFieldProps & { source: BillingSource };

/** A source's decision, quantity, price (but an order line's, which is fixed) and exclusion reason. */
function SourceControls({ source, form, errors, disabled, onChange }: RowProps) {
  const key = sourceKey(source);
  return (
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
          label={`Menge (${source.unitLabel})`}
          htmlFor={rowFieldId(key, 'quantity')}
          required
          error={errors[rowFieldId(key, 'quantity')]}
        >
          <Input
            id={rowFieldId(key, 'quantity')}
            inputMode="decimal"
            value={form.quantity}
            disabled={disabled}
            onChange={(event) => onChange({ ...form, quantity: event.target.value })}
          />
        </Field>
      )}
      {form.choice !== 'skip' && !hasFixedPrice(source.kind) && (
        <Field
          density="form"
          label={`Preis netto je ${source.price && source.price.priceQuantity !== 1 ? `${source.price.priceQuantity} ` : ''}${source.unitLabel}`}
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
  );
}

/**
 * The row's state: what is open, all reviewed, more reviewed than its lowered
 * use left, or time a Zeitkorrektur lowered to credit.
 */
function SourceBadge({ source }: { source: BillingSource }) {
  const open = openOf(source);
  const [state, label] = overReviewed(source)
    ? (['over_reviewed', 'Mehr geprüft als verbraucht'] as const)
    : open < 0
      ? (['credit', `Gutschrift ${quantityLabel(-open, source.unitLabel)}`] as const)
      : open === 0
        ? (['reviewed', 'Vollständig geprüft'] as const)
        : (['open', `Offen ${quantityLabel(open, source.unitLabel)}`] as const);
  return (
    <StatusPill domain="billingReview" state={state}>
      {label}
    </StatusPill>
  );
}

const AVAILABLE_LABELS: Record<BillingSource['kind'], string> = {
  auftragsumfang: 'Bestellt',
  nachtrag: 'Bestellt',
  material: 'Verbraucht',
  time: 'Freigegeben',
  travel: 'Freigegeben',
};

/** One order line, material or approved time of the step, with its decision while something is open. */
export function SourceRow({ source, form, errors, disabled, onChange }: RowProps) {
  const title = [[source.number, source.name].filter(Boolean).join(' '), source.detail]
    .filter(Boolean)
    .join(' · ');
  const figures = [
    `${AVAILABLE_LABELS[source.kind]} ${quantityLabel(source.available, source.unitLabel)}`,
    `davon abrechenbar ${quantityLabel(source.handedOn.billable, source.unitLabel)}`,
    `ausgeschlossen ${quantityLabel(source.handedOn.excluded, source.unitLabel)}`,
    ...(source.price
      ? [priceLabel({ ...source.price, amountCents: source.price.unitPriceCents }, source.unitLabel)]
      : []),
    ...(source.cost ? [`Kosten ${priceLabel(source.cost, source.unitLabel)}`] : []),
  ];
  return (
    <BillingStepRow
      label={title}
      name={title}
      status={<SourceBadge source={source} />}
      figures={<BillingFigures figures={figures} />}
    >
      {openOf(source) < 0 && isTimeKind(source.kind) && (
        <p>
          Eine Zeitkorrektur hat die freigegebene Zeit gesenkt. Die Differenz geht als Gutschrift in diesen
          Schritt.
        </p>
      )}
      {overReviewed(source) && (
        <p>
          Verbraucht ist jetzt weniger, als die Schritte schon geprüft haben. Korrigiere unten den passenden
          Schritt.
        </p>
      )}
      {openOf(source) !== 0 && (
        <SourceControls source={source} form={form} errors={errors} disabled={disabled} onChange={onChange} />
      )}
    </BillingStepRow>
  );
}
