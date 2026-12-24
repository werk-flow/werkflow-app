'use client';

import { Undo2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import { setPrepaymentSkonto } from '@/lib/invoices/actions';
import { prepaidShareBasisPoints, type PrepaymentSkonto } from '@/lib/invoices/prepayment-skonto';
import type { InvoiceAllowanceEntry, InvoiceDetail } from '@/lib/invoices/types';
import { skontoTierText } from '@/lib/offers/skonto-tiers';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

const SAVE_FAILED = INVOICE_FAILURE_MESSAGES.save_failed ?? '';

type SkontoInvoice = Pick<
  InvoiceDetail,
  'id' | 'kind' | 'status' | 'cancels' | 'prepaymentSkonto' | 'allowances'
>;

/** Whether the Schlussrechnung has a Skonto für Anzahlung to speak of: agreed tiers, or once issued what came off. */
export function hasPrepaymentSkonto(invoice: SkontoInvoice): boolean {
  if (invoice.kind !== 'schlussrechnung') return false;
  const skonto = invoice.prepaymentSkonto;
  return skonto ? skonto.tiers.length > 0 || skonto.conflict : invoice.allowances.length > 0;
}

/** A Schlussrechnung draft's card of its Skonto. Hidden while empty: the work agreed no Skonto tiers. */
export function InvoicePrepaymentSkonto({ invoice }: { invoice: SkontoInvoice }) {
  if (!hasPrepaymentSkonto(invoice)) return null;
  return (
    <section
      aria-labelledby="invoice-skonto-title"
      className="space-y-3 rounded-lg border bg-card p-4 sm:p-5"
    >
      <SectionTitle id="invoice-skonto-title">Skonto für Anzahlung</SectionTitle>
      <PrepaymentSkontoContent invoice={invoice} editable />
    </section>
  );
}

/**
 * Before the issue the work's tiers, the share its Anzahlungsrechnungen prepaid, the tier reached and what
 * comes off per VAT rate, on an editable draft with the office's choice to remove it; once issued what it
 * took off.
 */
export function PrepaymentSkontoContent({
  invoice,
  editable = false,
}: {
  invoice: SkontoInvoice;
  editable?: boolean;
}) {
  return invoice.prepaymentSkonto ? (
    <DraftSkonto invoice={invoice} skonto={invoice.prepaymentSkonto} editable={editable} />
  ) : (
    <IssuedSkonto invoice={invoice} />
  );
}

/** What an issued Schlussrechnung took off, or what its Stornorechnung reverses. */
function IssuedSkonto({ invoice }: { invoice: Pick<SkontoInvoice, 'cancels' | 'allowances'> }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {invoice.cancels
          ? 'Die stornierte Schlussrechnung zog dieses Skonto ab; die Stornorechnung hebt es mit der Gesamtleistung auf:'
          : 'Von der Gesamtleistung abgezogen, wie ausgestellt:'}
      </p>
      <AllowanceList allowances={invoice.allowances} />
    </div>
  );
}

/** `20,83 %`; above the whole work, which only an Anzahlung larger than the work reaches, `über 100 %`. */
function shareText(shareBasisPoints: number): string {
  return shareBasisPoints > 10_000 ? 'über 100 %' : formatTaxRate(shareBasisPoints);
}

function DraftSkonto({
  invoice,
  skonto,
  editable,
}: {
  invoice: SkontoInvoice;
  skonto: PrepaymentSkonto;
  editable: boolean;
}) {
  if (skonto.conflict) {
    return (
      <p className="text-sm text-muted-foreground">
        Die Aufträge dieser Arbeit haben unterschiedliche Stufen vereinbart. Deshalb zieht die Schlussrechnung
        kein Skonto ab.
      </p>
    );
  }
  const { reached } = skonto;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">Vereinbart: {skonto.tiers.map(skontoTierText).join(', ')}.</p>
      <p className="text-muted-foreground">
        Angezahlt: {shareText(prepaidShareBasisPoints(skonto))} der Gesamtleistung (
        {formatEuroCents(skonto.prepaidNetCents)} von {formatEuroCents(skonto.workNetCents)} netto, aus den
        abgezogenen Anzahlungsrechnungen).
      </p>
      {!reached ? (
        <p>Damit ist keine Stufe erreicht. Es wird kein Skonto abgezogen.</p>
      ) : skonto.removed ? (
        <p>
          Erreicht: {skontoTierText(reached)}. Du hast das Skonto für diese Schlussrechnung entfernt; es wird
          nicht abgezogen.
        </p>
      ) : (
        <>
          <p>
            Erreicht: {skontoTierText(reached)}. Abgezogen werden {formatTaxRate(reached.skontoBasisPoints)}{' '}
            der Gesamtleistung netto, bevor die Anzahlungen und Abschläge abgezogen werden:
          </p>
          <AllowanceList allowances={invoice.allowances} />
        </>
      )}
      {reached && editable && <SkontoToggle invoice={invoice} removed={skonto.removed} />}
    </div>
  );
}

/** One row per VAT rate: the percentage of that rate's net and the amount taken off. */
function AllowanceList({ allowances }: { allowances: readonly InvoiceAllowanceEntry[] }) {
  return (
    <ul className="divide-y text-sm tabular-nums">
      {allowances.map((allowance) => (
        <li
          key={allowance.taxRateBasisPoints}
          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
        >
          <span>
            {formatTaxRate(allowance.percentBasisPoints)} auf {formatEuroCents(allowance.basisCents)}
            <span className="text-muted-foreground">
              {' '}
              netto · USt. {formatTaxRate(allowance.taxRateBasisPoints)}
            </span>
          </span>
          <span className="ml-auto">{formatEuroCents(-allowance.amountCents)}</span>
        </li>
      ))}
    </ul>
  );
}

/** „Skonto entfernen“ when the Anzahlung came late, „Skonto wieder abziehen“ to undo it. */
function SkontoToggle({ invoice, removed }: { invoice: Pick<SkontoInvoice, 'id'>; removed: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(setPrepaymentSkonto);
  const toggle = async () => {
    setError(null);
    const result = await run({
      invoiceId: invoice.id,
      attemptKey: crypto.randomUUID(),
      removed: !removed,
    }).catch(() => null);
    if (!result) {
      setError(SAVE_FAILED);
      return;
    }
    if (!result.success) {
      setError(describeFailure(result.error, INVOICE_FAILURE_MESSAGES, SAVE_FAILED));
      return;
    }
    router.refresh();
  };
  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
      <Button type="button" variant="outline" size="sm" pending={isPending} onClick={() => void toggle()}>
        {removed ? <Undo2 className="size-4" /> : <X className="size-4" />}
        {removed ? 'Skonto wieder abziehen' : 'Skonto entfernen'}
      </Button>
      {!removed && (
        <p className="text-sm text-muted-foreground">
          Entferne es, wenn die Anzahlung nicht rechtzeitig bezahlt wurde.
        </p>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
