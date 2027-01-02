'use client';

import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatAlternativeMark, formatScreenEuroCents } from '@/lib/document-rendering/format';
import type { OfferOption } from '@/lib/offers/accepted-scope';
import { SKONTO_NONE_TICKED_LABEL, skontoTierText, type SkontoTier } from '@/lib/offers/skonto-tiers';

// What the customer chose on the revision, as „Annahme erfassen“ records it:
// the Bedarfs- and Alternativpositionen and the „Skonto für Anzahlung“ tier,
// or that the customer ticked none.

/** The element id of the tier's select, which a press without a tier focuses. */
export const ACCEPTANCE_SKONTO_TIER_FIELD = 'offer-accept-skonto-tier';

function optionLabel(option: OfferOption): string {
  const what =
    option.kind === 'bedarf'
      ? 'Bedarfsposition'
      : formatAlternativeMark({ number: option.replaces.number, differenceCents: option.differenceCents });
  return `${option.number} ${option.name} (${what}, ${formatScreenEuroCents(option.amountCents)})`;
}

/** The choice after `option` is ticked or cleared: one Alternativposition per replaced Position. */
function toggled(
  options: readonly OfferOption[],
  chosen: readonly string[],
  option: OfferOption,
  on: boolean,
) {
  if (!on) return chosen.filter((number) => number !== option.number);
  const replaced = option.kind === 'alternative' ? option.replaces.number : null;
  const others = chosen.filter((number) => {
    const other = options.find((candidate) => candidate.number === number);
    return !(replaced && other?.kind === 'alternative' && other.replaces.number === replaced);
  });
  return [...others, option.number];
}

/** The revision's Bedarfs- and Alternativpositionen to tick; one Alternativposition per replaced Position. */
export function AcceptanceOptions({
  options,
  chosen,
  disabled,
  onChange,
}: {
  options: readonly OfferOption[];
  chosen: readonly string[];
  disabled: boolean;
  onChange: (chosen: string[]) => void;
}) {
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="text-action font-medium">Gewählte Optionen</legend>
      {options.map((option) => (
        <div key={option.number} className="flex min-h-8 items-start gap-2">
          <ListCheckbox
            id={`offer-accept-option-${option.number}`}
            checked={chosen.includes(option.number)}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(toggled(options, chosen, option, checked === true))}
          />
          <Label
            htmlFor={`offer-accept-option-${option.number}`}
            className="min-w-0 text-sm leading-normal font-normal wrap-anywhere tabular-nums"
          >
            {optionLabel(option)}
          </Label>
        </div>
      ))}
    </fieldset>
  );
}

/** The customer's choice of tier: one of the revision's, or none ticked; both null and false while unchosen. */
export type AcceptanceSkontoChoice = { skontoTier: SkontoTier | null; skontoNoneTicked: boolean };

const NONE_TICKED = 'keine';

/** The „Skonto für Anzahlung“ tier the customer ticked on the revision: one of its tiers, or none. */
export function AcceptanceSkontoTier({
  tiers,
  choice,
  error,
  disabled,
  onChange,
}: {
  /** At most MAX_SKONTO_TIERS, as the revision froze them. */
  tiers: readonly SkontoTier[];
  choice: AcceptanceSkontoChoice;
  error: string | undefined;
  disabled: boolean;
  onChange: (choice: AcceptanceSkontoChoice) => void;
}) {
  const chosen = choice.skontoTier ? tiers.indexOf(choice.skontoTier) : -1;
  return (
    <Field
      density="form"
      label="Skonto für Anzahlung"
      htmlFor={ACCEPTANCE_SKONTO_TIER_FIELD}
      required
      error={error}
    >
      <Select
        value={choice.skontoNoneTicked ? NONE_TICKED : chosen < 0 ? '' : String(chosen)}
        disabled={disabled}
        onValueChange={(value) =>
          onChange(
            value === NONE_TICKED
              ? { skontoTier: null, skontoNoneTicked: true }
              : { skontoTier: tiers[Number(value)] ?? null, skontoNoneTicked: false },
          )
        }
      >
        <SelectTrigger id={ACCEPTANCE_SKONTO_TIER_FIELD} className="w-full">
          <SelectValue placeholder="Angekreuzte Stufe auswählen" />
        </SelectTrigger>
        <SelectContent>
          {tiers.map((option, index) => (
            <SelectItem key={option.prepaymentShareBasisPoints} value={String(index)}>
              {skontoTierText(option)}
            </SelectItem>
          ))}
          <SelectItem value={NONE_TICKED}>{SKONTO_NONE_TICKED_LABEL}</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  );
}
