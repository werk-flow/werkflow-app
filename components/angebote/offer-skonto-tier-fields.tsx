'use client';

import { Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { MAX_SKONTO_TIERS, skontoTierFieldIds, type SkontoTierForm } from '@/lib/offers/skonto-tiers';

/**
 * „Skonto für Anzahlung“ in the offer's header: each tier a share paid in
 * advance and the Skonto it earns, in percent. The save sorts them by share.
 */
export function OfferSkontoTierFields({
  tiers,
  onChange,
  errors,
  pending,
}: {
  tiers: readonly SkontoTierForm[];
  onChange: (tiers: SkontoTierForm[]) => void;
  errors: Record<string, string | undefined>;
  pending: boolean;
}) {
  const change = (index: number, tier: SkontoTierForm) =>
    onChange(tiers.map((current, place) => (place === index ? tier : current)));
  return (
    <section className="space-y-4 border-t pt-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Skonto für Anzahlung</h3>
        <p className="text-sm text-muted-foreground">
          {tiers.length === 0
            ? 'Keine Stufen. Das Angebot nennt keinen Skonto für eine Anzahlung.'
            : 'Das Angebot nennt jede Stufe, zum Beispiel 2 % Skonto bei 20 % Anzahlung.'}
        </p>
      </div>
      {tiers.length > 0 && (
        <ul className="space-y-3">
          {tiers.map((tier, index) => {
            const ids = skontoTierFieldIds(index);
            return (
              // A tier has no id of its own; every value is controlled, so a removal re-renders the rows after it.
              <li key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-3">
                <Field label="Anzahlung in %" htmlFor={ids.share} required error={errors[ids.share]}>
                  <Input
                    inputMode="decimal"
                    autoComplete="off"
                    value={tier.share}
                    onChange={(event) => change(index, { ...tier, share: event.target.value })}
                    placeholder="zum Beispiel 20"
                    disabled={pending}
                  />
                </Field>
                <Field label="Skonto in %" htmlFor={ids.skonto} required error={errors[ids.skonto]}>
                  <Input
                    inputMode="decimal"
                    autoComplete="off"
                    value={tier.skonto}
                    onChange={(event) => change(index, { ...tier, skonto: event.target.value })}
                    placeholder="zum Beispiel 2"
                    disabled={pending}
                  />
                </Field>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="mt-7"
                  onClick={() => onChange(tiers.filter((_, place) => place !== index))}
                  aria-label={`Stufe ${index + 1} entfernen`}
                  disabled={pending}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {tiers.length < MAX_SKONTO_TIERS && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...tiers, { share: '', skonto: '' }])}
          disabled={pending}
        >
          <Plus className="size-4" />
          Stufe hinzufügen
        </Button>
      )}
    </section>
  );
}
