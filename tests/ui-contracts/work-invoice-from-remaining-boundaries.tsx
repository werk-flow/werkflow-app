import { Activity, useState } from 'react';
import { InvoiceFromWorkButton } from '@/components/auftraege/billing/invoice-from-work-button';
import { InvoiceFromStepButton } from '@/components/rechnungen/invoice-from-step-button';

// „Alles Offene abrechnen“ on a made-up job with an order, and a saved step's „Rechnung erstellen“
// (docs/features/commercial-and-finance.md): the step and the draft answer
// through the write gate (billing-review-service-boundaries.ts and
// work-invoice-from-remaining-service-boundaries.ts). The page can be left and
// shown again, as Next keeps it (cacheComponents).
export function WorkInvoiceFromRemainingContractFixture(): React.JSX.Element {
  const [shown, setShown] = useState(true);
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      <button type="button" onClick={() => setShown(!shown)}>
        {shown ? 'Seite verlassen' : 'Zurück zur Seite'}
      </button>
      <Activity mode={shown ? 'visible' : 'hidden'}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <InvoiceFromWorkButton
            work={{ targetType: 'job', targetId: '95600000-0000-4000-8000-000000000201' }}
          />
          <InvoiceFromStepButton
            stepId="95600000-0000-4000-8000-000000000402"
            kinds={['rechnung']}
            invoices={[]}
            disabled={false}
          />
        </div>
      </Activity>
    </main>
  );
}
