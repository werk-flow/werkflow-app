import { InvoiceFromStepButton } from '@/components/rechnungen/invoice-from-step-button';
import { InvoiceStatusBadge } from '@/components/rechnungen/invoice-status-badge';
import { useRecordNavigation } from '@/components/shared/record-navigation';
import { RecordRow } from '@/components/shared/record-rows';
import { Button } from '@/components/ui/button';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import type { InvoicedBillingStep, StepInvoice } from '@/lib/invoices/billing-step-lines';
import { INVOICE_KIND_LABELS, invoiceDraftTitle } from '@/lib/invoices/types';
import { quantityLabel } from '@/lib/orders/billing-form';
import { thousandthsOf } from '@/lib/orders/billing-quantities';
import type { BillingStep, BillingStepPosition } from '@/lib/orders/billing-types';
import { formatBerlin } from '@/lib/utils';
import {
  BillingPosition,
  BillingPositions,
  BillingStepActions,
  BillingStepEntry,
  BillingStepInvoice,
  BillingStepInvoices,
} from './billing-row';

/** Where „Zu Schritt …“ leads. */
export const stepAnchor = (step: BillingStep) => `abrechnungsschritt-${step.number}`;

function StepInvoices({ invoices }: { invoices: readonly StepInvoice[] }) {
  const remember = useRecordNavigation();
  return (
    <BillingStepInvoices>
      {invoices.map((invoice) => {
        const href = `/rechnungen/${invoice.invoiceId}`;
        return (
          <BillingStepInvoice
            key={invoice.invoiceId}
            href={href}
            onNavigate={() => {
              if (invoice.status === 'entwurf')
                remember?.(href, invoiceDraftTitle(invoice.kind), invoice.submitted ? 'waiting' : 'form');
            }}
            name={`${INVOICE_KIND_LABELS[invoice.kind]} ${invoice.invoiceNumber ?? 'ohne Nummer'}`}
            status={<InvoiceStatusBadge status={invoice.status} submitted={invoice.submitted} />}
          />
        );
      })}
    </BillingStepInvoices>
  );
}

function StepPositions({ positions }: { positions: readonly BillingStepPosition[] }) {
  return (
    <BillingPositions>
      {positions.map((position) => (
        <BillingPosition
          key={position.id}
          name={`${[position.name, position.detail].filter(Boolean).join(' · ')}, ${quantityLabel(thousandthsOf(position.quantity), position.unitLabel)}`}
          note={position.decision === 'excluded' ? `Ausgeschlossen: ${position.exclusionReason ?? ''}` : null}
          amount={
            position.decision === 'billable' ? formatScreenEuroCents(position.amountCents) : 'Nicht berechnet'
          }
          amountNote={
            position.costCents === null ? null : `Kosten ${formatScreenEuroCents(position.costCents)}`
          }
        />
      ))}
    </BillingPositions>
  );
}

/**
 * The saved steps of „Abrechnung prüfen“, newest first, with the invoices they
 * stand on, their positions, amounts and kept costs. A step offers „Rechnung
 * erstellen“ for the kinds a draft still takes positions for, and an original step
 * „Korrektur erfassen“, both while no save runs and the page is up to date.
 */
export function StepHistory({
  steps,
  disabled,
  onCorrectIntent,
  onCorrect,
}: {
  steps: InvoicedBillingStep[];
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
          <BillingStepEntry key={step.id} id={stepAnchor(step)}>
            <RecordRow
              kind="dated"
              date={formatBerlin(step.createdAt, 'date')}
              time={formatBerlin(step.createdAt, 'time')}
              title={`Schritt ${step.number}`}
              meta={meta}
              status={
                <BillingStepActions>
                  {step.draftKinds.length > 0 && (
                    <InvoiceFromStepButton
                      stepId={step.id}
                      kinds={step.draftKinds}
                      invoices={step.invoices}
                      disabled={disabled}
                    />
                  )}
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
            {step.invoices.length > 0 && <StepInvoices invoices={step.invoices} />}
            <StepPositions positions={step.positions} />
          </BillingStepEntry>
        );
      })}
    </div>
  );
}
