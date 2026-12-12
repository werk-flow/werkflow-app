import { MountFallback } from '@/components/shared/mount-boundary';
import { InvoicePageSkeleton } from '@/components/rechnungen/invoices-skeleton';

export default function InvoiceLoading() {
  return <MountFallback source="route">{<InvoicePageSkeleton />}</MountFallback>;
}
