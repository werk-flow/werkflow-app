import { MountFallback } from '@/components/shared/mount-boundary';
import { InvoiceReleasePageSkeleton } from '@/components/rechnungen/invoices-skeleton';

export default function InvoiceReleaseLoading() {
  return <MountFallback source="route">{<InvoiceReleasePageSkeleton />}</MountFallback>;
}
