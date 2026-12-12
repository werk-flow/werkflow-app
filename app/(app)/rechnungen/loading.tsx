import { MountFallback } from '@/components/shared/mount-boundary';
import { InvoicesPageSkeleton } from '@/components/rechnungen/invoices-skeleton';

export default function InvoicesLoading() {
  return <MountFallback source="route">{<InvoicesPageSkeleton />}</MountFallback>;
}
