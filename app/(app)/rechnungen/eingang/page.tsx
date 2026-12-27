import { redirect } from 'next/navigation';
import { IncomingContent } from '@/components/rechnungen/incoming-content';
import { readIncomingPage } from '@/lib/incoming-invoices/page-read';
import { incomingQuery } from '@/lib/incoming-invoices/list';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

export const metadata = { title: 'Eingangsrechnungen' };

export default async function IncomingInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const query = incomingQuery(await searchParams);
  const page = await readIncomingPage(user.id, membership.orgId, query).catch((error: unknown) => {
    logError('incoming_invoices.read_failed', error);
    return null;
  });
  return (
    <IncomingContent key={membership.orgId} organizationId={membership.orgId} query={query} page={page} />
  );
}
