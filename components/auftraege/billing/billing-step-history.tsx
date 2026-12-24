import { InvoiceFromStepButton } from '@/components/rechnungen/invoice-from-step-button';
import { RecordRow } from '@/components/shared/record-rows';
import { Button } from '@/components/ui/button';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { quantityLabel } from '@/lib/orders/billing-form';
import { thousandthsOf } from '@/lib/orders/billing-quantities';
import type { BillingStep, BillingStepPosition } from '@/lib/orders/billing-types';
import { formatBerlin } from '@/lib/utils';

/** Beside the date track of the step's own row, and at the left edge where a phone has no room for it. */
const POSITIONS_INDENT = 'clamp(0px, (100% - 480px) * 999, 126px)';

function StepPositions({ positions }: { positions: readonly BillingStepPosition[] }) {
  return (
    <ul className="divide-y text-sm" style={{ paddingLeft: POSITIONS_INDENT }}>
      {positions.map((position) => (
        <li key={position.id} className="flex justify-between gap-x-3 py-2">
          <span className="min-w-0 wrap-anywhere">
            {`${[position.name, position.detail].filter(Boolean).join(' · ')}, ${quantityLabel(thousandthsOf(position.quantity), position.unitLabel)}`}
            {position.decision === 'excluded' && (
              <span className="block text-action text-muted-foreground">{`Ausgeschlossen: ${position.exclusionReason ?? ''}`}</span>
            )}
          </span>
          <span className="shrink-0 text-right tabular-nums">
            {position.decision === 'billable' ? formatEuroCents(position.amountCents) : 'Nicht berechnet'}
            {position.costCents !== null && (
              <span className="block text-action text-muted-foreground">{`Kosten ${formatEuroCents(position.costCents)}`}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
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
          <div key={step.id} className="py-1.5">
            <RecordRow
              kind="dated"
              date={formatBerlin(step.createdAt, 'date')}
              time={formatBerlin(step.createdAt, 'time')}
              title={`Schritt ${step.number}`}
              {...(meta && { meta })}
              status={
                // Side by side they leave a tablet's row no room for the step's title.
                <div className="flex flex-col items-start gap-2 xl:flex-row">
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
                </div>
              }
            />
            <StepPositions positions={step.positions} />
          </div>
        );
      })}
    </div>
  );
}
