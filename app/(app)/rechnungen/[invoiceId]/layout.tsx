import { Suspense } from 'react';

import { InvoiceLoading } from '@/components/rechnungen/invoice-draft-skeleton';
// Every client part the page names, named here as well: the list then has them with the route. A part only the
// page names is asked for after the data, and the invoice waits for it.
import '@/components/rechnungen/open-invoice-draft';
import '@/components/rechnungen/open-invoice-record';
import '@/components/shared/route-redirect';

/**
 * The page's own loading view, named here as well: the browser then loads its scripts once for the route's
 * loading page and the invoice together. Without this layout each of the two brings them.
 */
export default function InvoiceLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<InvoiceLoading />}>{children}</Suspense>;
}
