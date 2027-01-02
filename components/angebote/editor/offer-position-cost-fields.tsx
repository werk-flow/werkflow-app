'use client';

import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import type { PositionFigures } from '@/lib/offers/calculation';
import { markupSentence, withCostOrMarkup, type PositionForm } from '@/lib/offers/content-form';
import { formatMarginPercent } from './offer-calculation-panel';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

// Share label and input rows on desktop. An inline error takes a third row below the inputs.
const COST_FIELD = 'grid-cols-1 lg:row-span-2 lg:grid-rows-subgrid lg:has-[[role=alert]]:row-span-3';

/**
 * Kosten and Aufschlag, office-only: a markup on the cost sets the price,
 * and the Position's cost and margin follow every keystroke.
 */
export function PositionCostFields({
  costId,
  markupId,
  position,
  figures,
  onChange,
  errors,
  disabled,
}: {
  costId: string;
  markupId: string;
  position: PositionForm;
  /** The position's amount, cost and margin, or null while it cannot be read. */
  figures: PositionFigures | null;
  onChange: (position: PositionForm) => void;
  errors: Record<string, string | undefined>;
  disabled: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-y-4 lg:col-span-full lg:grid-cols-subgrid lg:gap-y-1.5">
      <Field
        density="form"
        className={COST_FIELD}
        label={
          position.costPriceQuantity === 1 ? 'Kosten netto' : `Kosten netto je ${position.costPriceQuantity}`
        }
        htmlFor={costId}
        error={errors[costId]}
      >
        <Input
          kind={AMOUNT_KIND}
          value={position.cost}
          onChange={(event) => onChange(withCostOrMarkup(position, { cost: event.target.value }))}
          placeholder="optional"
          disabled={disabled}
        />
      </Field>
      {/* Live, not on save: a markup is never stored, so it never stops a save. */}
      <Field
        density="form"
        className={COST_FIELD}
        label="Aufschlag %"
        htmlFor={markupId}
        error={markupSentence(position) ?? undefined}
      >
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={position.markup}
          onChange={(event) => onChange(withCostOrMarkup(position, { markup: event.target.value }))}
          placeholder="setzt den Preis"
          disabled={disabled}
        />
      </Field>
      <p className="min-w-0 text-right text-sm text-balance text-muted-foreground tabular-nums lg:col-span-3 lg:col-start-3 lg:row-start-2 lg:self-center">
        {positionMarginSentence(figures)}
      </p>
    </div>
  );
}

/** „Kosten 17,26 € · Marge 9,28 € (35 %)“; without a cost, the whole amount counts as margin, as in „Kalkulation“. */
function positionMarginSentence(figures: PositionFigures | null): string {
  if (figures === null) return 'Marge: –';
  if (figures.costCents === null)
    return `Ohne Kosten · Marge ${formatScreenEuroCents(figures.saleCents)} (ganzer Betrag)`;
  if (figures.marginCents === null) return 'Marge: –';
  const percent = figures.marginPermille === null ? '' : ` (${formatMarginPercent(figures.marginPermille)})`;
  return `Kosten ${formatScreenEuroCents(figures.costCents)} · Marge ${formatScreenEuroCents(figures.marginCents)}${percent}`;
}
