import { MountFallback } from '@/components/shared/mount-boundary';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { SkeletonList } from '@/components/ui/skeleton-table';

// A synchronous neutral list keeps office controls out of every role's loading response.
export default function InventarLoading(): React.JSX.Element {
  return (
    <MountFallback source="route">
      {
        <PageShell>
          <PageHeader title="Inventar" />
          <PageBody>
            <SkeletonList count={5} />
          </PageBody>
        </PageShell>
      }
    </MountFallback>
  );
}
