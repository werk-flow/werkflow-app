import { useEffect, useState } from 'react';

import { InvoiceReturnNotice, ReturnInvoiceDialog } from '@/components/rechnungen/invoice-release';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { InvoiceRelease } from '@/lib/invoices/release';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// A waiting invoice as its page shows it to the Admin (components/rechnungen/invoice-waiting.tsx). The
// first return is saved with its note, so a refresh renders the returned draft, which offers no „Zurückgeben“.
const WAITING: InvoiceRelease = {
  required: true,
  waitingCount: 1,
  submission: { at: '2037-11-19T08:00:00Z', byName: 'Max Mustermann' },
  returned: null,
};
const RETURNED: InvoiceRelease = {
  required: true,
  waitingCount: 0,
  submission: null,
  returned: {
    at: '2037-11-19T09:00:00Z',
    byName: 'Erika Musterfrau',
    note: 'Leistungszeitraum prüfen',
    releaseOff: false,
  },
};

export function InvoiceReturnContractFixture(): React.JSX.Element {
  const [release, setRelease] = useState(WAITING);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const refresh = () => setRelease(RETURNED);
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        {release.submission && (
          <>
            <Button onClick={() => setOpen(true)}>Zurückgeben</Button>
            {open && (
              <ReturnInvoiceDialog
                invoice={{ id: '96000000-0000-4000-8000-000000000001', version: 3 }}
                onClose={() => setOpen(false)}
              />
            )}
          </>
        )}
        <InvoiceReturnNotice returned={release.returned} />
      </main>
    </BannerProvider>
  );
}
