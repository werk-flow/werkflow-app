import { InvoiceFromWorkButton } from '@/components/auftraege/billing/invoice-from-work-button';

// „Alles Offene abrechnen“ on a made-up job with an order
// (docs/features/commercial-and-finance.md): the step and the draft answer
// through the write gate (billing-review-service-boundaries.ts and
// work-invoice-from-remaining-service-boundaries.ts).
export function WorkInvoiceFromRemainingContractFixture(): React.JSX.Element {
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <InvoiceFromWorkButton
          work={{ targetType: 'job', targetId: '95600000-0000-4000-8000-000000000201' }}
        />
      </div>
    </main>
  );
}
