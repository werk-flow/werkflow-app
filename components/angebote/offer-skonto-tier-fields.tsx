'use client';

import { Plus, Trash2 } from 'lucide-react';

import { FormPair } from '@/components/shared/form-body';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { skontoTierFieldIds, type SkontoTierForm } from '@/lib/offers/skonto-tier-form';
import { MAX_SKONTO_TIERS } from '@/lib/offers/skonto-tiers';

/**
 * „Skonto für Anzahlung“ in the offer's header: each tier a share paid in
 * advance and the Skonto it earns, in percent. The save sorts them by share.
 */
type TierFieldsProps = {
  inForm?: boolean;
  tiers: readonly SkontoTierForm[];
  onChange: (tiers: SkontoTierForm[]) => void;
  errors: Record<string, string | undefined>;
  pending: boolean;
};

export function OfferSkontoTierFields(props: TierFieldsProps) {
  const hint = (
    <p className="text-sm text-muted-foreground">
      Jede Stufe nennt, wie viel Skonto eine Anzahlung bringt, zum Beispiel 2 % Skonto bei 20 % Anzahlung.
    </p>
  );
  const fields = <TierRows {...props} />;
  // The offer form supplies the section heading. The charging basis keeps its compact rows.
  if (props.inForm)
    return (
      <>
        {hint}
        {fields}
      </>
    );
  return (
    <section className="space-y-4 border-t pt-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Skonto für Anzahlung</h3>
        {hint}
      </div>
      {fields}
    </section>
  );
}

function TierRows({ tiers, onChange, errors, pending, inForm }: TierFieldsProps) {
  const change = (index: number, tier: SkontoTierForm) =>
    onChange(tiers.map((current, place) => (place === index ? tier : current)));
  return (
    <>
      {tiers.length > 0 && (
        <ul className={inForm ? 'grid grid-cols-1 gap-4 md:gap-4.5' : 'space-y-3'}>
          {tiers.map((tier, index) => {
            const ids = skontoTierFieldIds(index);
            const input = (key: keyof SkontoTierForm, label: string, placeholder: string) => (
              <Field
                key={key}
                {...(inForm && { density: 'form' })}
                label={label}
                htmlFor={ids[key]}
                required
                error={errors[ids[key]]}
              >
                <Input
                  inputMode="decimal"
                  autoComplete="off"
                  value={tier[key]}
                  onChange={(event) => change(index, { ...tier, [key]: event.target.value })}
                  placeholder={placeholder}
                  disabled={pending}
                />
              </Field>
            );
            const inputs = [
              input('share', 'Anzahlung in %', 'zum Beispiel 20'),
              input('skonto', 'Skonto in %', 'zum Beispiel 2'),
            ] as const;
            return (
              // A tier has no id of its own; every value is controlled, so a removal re-renders the rows after it.
              <li
                key={index}
                className={
                  inForm
                    ? 'flex items-start gap-2'
                    : 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-3'
                }
              >
                {inForm ? (
                  <div className="min-w-0 flex-1">
                    <FormPair>{inputs}</FormPair>
                  </div>
                ) : (
                  inputs
                )}
                <Button
                  type="button"
                  size="icon"
                  label={`Stufe ${index + 1} entfernen`}
                  variant="ghost"
                  className={inForm ? 'mt-6 shrink-0' : 'mt-7'}
                  onClick={() => onChange(tiers.filter((_, place) => place !== index))}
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
          size={inForm ? 'default' : 'sm'}
          className="justify-self-start"
          onClick={() => onChange([...tiers, { share: '', skonto: '' }])}
          disabled={pending}
        >
          <Plus className="size-4" />
          Stufe hinzufügen
        </Button>
      )}
    </>
  );
}
