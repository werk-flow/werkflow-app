import { InvoiceFromStepButton } from '@/components/rechnungen/invoice-from-step-button';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { quantityLabel } from '@/lib/orders/billing-form';
import { thousandthsOf } from '@/lib/orders/billing-quantities';
import type { BillingStep } from '@/lib/orders/billing-types';
import { formatBerlin } from '@/lib/utils';

/**
 * The saved steps of „Abrechnung prüfen“, newest first, with their positions,
 * amounts and kept costs; an original step offers „Korrektur erfassen“ while
 * no save runs.
 */
export function StepHistory({
  steps,
  disabled,
  onCorrect,
}: {
  steps: BillingStep[];
  disabled: boolean;
  onCorrect: (step: BillingStep) => void;
}) {
  return (
    <section aria-labelledby="billing-steps-title" className="space-y-3">
      <SectionTitle id="billing-steps-title">Abrechnungsschritte</SectionTitle>
      {steps.length === 0 && (
        <EmptyState
          size="compact"
          title="Noch kein Abrechnungsschritt gespeichert."
          reason="Von dieser Arbeit ist noch nichts abgerechnet."
          nextStep="Jeder gespeicherte Schritt erscheint hier; aus ihm erstellst du die Rechnung."
        />
      )}
      {[...steps].reverse().map((step) => (
        <div key={step.id} className="space-y-2 rounded-lg border bg-card p-4 text-sm shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="font-medium">
              {`Schritt ${step.number}`}
              {step.correctsStepId && (
                <span className="font-normal text-muted-foreground">
                  {` · korrigiert Schritt ${steps.find((other) => other.id === step.correctsStepId)?.number ?? ''}`}
                </span>
              )}
            </p>
            <InvoiceFromStepButton stepId={step.id} disabled={disabled} />
            {/* Only an original step takes a correction. */}
            {!step.correctsStepId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => onCorrect(step)}
              >
                Korrektur erfassen
              </Button>
            )}
          </div>
          <p className="text-muted-foreground">
            {formatBerlin(step.createdAt, 'dateTime')}
            {step.createdBy ? ` von ${step.createdBy}` : ''}
          </p>
          <ul className="divide-y">
            {step.positions.map((position) => (
              <li key={position.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 wrap-anywhere">
                  {`${[position.name, position.detail].filter(Boolean).join(' · ')}, ${quantityLabel(thousandthsOf(position.quantity), position.unitLabel)}`}
                  {position.decision === 'excluded' && (
                    <span className="block text-muted-foreground">{`Ausgeschlossen: ${position.exclusionReason ?? ''}`}</span>
                  )}
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  {position.decision === 'billable'
                    ? formatEuroCents(position.amountCents)
                    : 'Nicht berechnet'}
                  {position.costCents !== null && (
                    <span className="block text-muted-foreground">{`Kosten ${formatEuroCents(position.costCents)}`}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
