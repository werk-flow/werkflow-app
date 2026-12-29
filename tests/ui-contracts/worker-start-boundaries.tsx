import { WorkerStart } from '@/components/dashboard/worker-start';
import { PageShell } from '@/components/shared/page-shell';
import './worker-start-service-boundaries';

/** The field worker's start page over the stand-ins of worker-start-service-boundaries.ts. */
export function WorkerStartContractFixture(): React.JSX.Element {
  return (
    <main data-field-worker="" className="h-dvh">
      <PageShell pattern="list-page">
        <WorkerStart />
      </PageShell>
    </main>
  );
}
