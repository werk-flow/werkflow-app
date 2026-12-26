import { InvoiceFromStepButton } from '@/components/rechnungen/invoice-from-step-button';
import { RecordRow } from '@/components/shared/record-rows';
import { Button } from '@/components/ui/button';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { quantityLabel } from '@/lib/orders/billing-form';
import { thousandthsOf } from '@/lib/orders/billing-quantities';
import type { BillingStep, BillingStepPosition } from '@/lib/orders/billing-types';
import { formatBerlin } from '@/lib/utils';
import { BillingPosition, BillingPositions, BillingStepActions, BillingStepEntry } from './billing-row';

function StepPositions({ positions }: { positions: readonly BillingStepPosition[] }) {
  return (
    <BillingPositions>
      {positions.map((position) => (
        <BillingPosition
          key={position.id}
          name={`${[position.name, position.detail].filter(Boolean).join(' · ')}, ${quantityLabel(thousandthsOf(position.quantity), position.unitLabel)}`}
          note={position.decision === 'excluded' ? `Ausgeschlossen: ${position.exclusionReason ?? ''}` : null}
          amount={
            position.decision === 'billable' ? formatEuroCents(position.amountCents) : 'Nicht berechnet'
          }
          amountNote={position.costCents === null ? null : `Kosten ${formatEuroCents(position.costCents)}`}
        />
      ))}
    </BillingPositions>
  );
}

/**
 * The saved steps of „Abrechnung prüfen“, newest first, with their positions,
 * amounts and kept costs; an original step offers „Korrektur erfassen“ while
 * no save runs.
 */
export function StepHistory({
  steps,
  disabled,
  onCorrectIntent,
  onCorrect,
}: {
  steps: BillingStep[];
  disabled: boolean;
  /** The correction is about to open: its form may load. */
  onCorrectIntent: () => void;
  onCorrect: (step: BillingStep) => void;
}) {
  return (
    <div className="divide-y">
      {[...steps].reverse().map((step) => {
        const corrected =
          step.correctsStepId &&
          `korrigiert Schritt ${steps.find((other) => other.id === step.correctsStepId)?.number ?? ''}`;
        const meta = [step.createdBy, corrected].filter(Boolean).join(' · ');
        return (
          <BillingStepEntry key={step.id}>
            <RecordRow
              kind="dated"
              date={formatBerlin(step.createdAt, 'date')}
              time={formatBerlin(step.createdAt, 'time')}
              title={`Schritt ${step.number}`}
              meta={meta}
              status={
                <BillingStepActions>
                  <InvoiceFromStepButton stepId={step.id} disabled={disabled} />
                  {/* Only an original step takes a correction. */}
                  {!step.correctsStepId && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      onPointerMove={onCorrectIntent}
                      onPointerDown={onCorrectIntent}
                      onFocus={onCorrectIntent}
                      onClick={() => onCorrect(step)}
                    >
                      Korrektur erfassen
                    </Button>
                  )}
                </BillingStepActions>
              }
            />
            <StepPositions positions={step.positions} />
          </BillingStepEntry>
        );
      })}
    </div>
  );
}
