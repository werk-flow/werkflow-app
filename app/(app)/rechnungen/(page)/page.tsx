import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { INVOICE_AREA_NAV } from '@/components/rechnungen/invoice-area';
import { InvoicesContent, InvoiceCreation } from '@/components/rechnungen/invoices-content';
import { INVOICE_REFRESH, INVOICE_PRIMARY } from '@/components/rechnungen/invoices-columns';
import { InvoicesListSkeleton } from '@/components/rechnungen/invoices-page-skeleton';
import { ListPage } from '@/components/shared/list-page';
import { UrlFlashBanner } from '@/components/ui/banner';
import { parseInvoiceListQuery } from '@/lib/invoices/list-page';
import { readInvoicePage } from '@/lib/invoices/reads';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { canAdminister } from '@/lib/org/can-administer';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function invoiceList(organizationId: string, searchParams: SearchParams) {
  const query = parseInvoiceListQuery(await searchParams);
  const page = await readInvoicePage(organizationId, query).catch((error: unknown) => {
    logError('rechnungen.read_failed', error);
    return null;
  });
  return { page, query };
}

async function InvoicesData({
  organizationId,
  data,
  isAdmin,
}: {
  organizationId: string;
  data: ReturnType<typeof invoiceList>;
  isAdmin: boolean;
}) {
  const { page, query } = await data;
  return <InvoicesContent key={organizationId} page={page} query={query} isAdmin={isAdmin} />;
}

export default async function InvoicesPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const { membership } = await resolvePageMembership();
  // Invoices are office records: a field worker never opens this page.
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  const data = invoiceList(membership.orgId, searchParams);
  const isAdmin = canAdminister(membership.role);
  return (
    <ListPage
      title="Rechnungen"
      nav={INVOICE_AREA_NAV}
      phoneRefresh={INVOICE_REFRESH}
      summary={data.then(
        ({ page }) => page && `${page.total} ${page.total === 1 ? 'Rechnung' : 'Rechnungen'}`,
      )}
      primary={{ ...INVOICE_PRIMARY, kind: 'create', dialog: <InvoiceCreation /> }}
    >
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="deleted_invoice"
          messageTemplate="Der Entwurf für „{name}“ wurde gelöscht."
        />
      </Suspense>
      <Suspense fallback={<InvoicesListSkeleton />}>
        <InvoicesData organizationId={membership.orgId} data={data} isAdmin={isAdmin} />
      </Suspense>
    </ListPage>
  );
}
