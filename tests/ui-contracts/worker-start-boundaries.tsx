import { Suspense } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { WorkerStart } from '@/components/dashboard/worker-start';
import { WorkerStartContent } from '@/components/dashboard/worker-start-content';
import { ListDay } from '@/components/shared/list-day';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { hydrationSources } from './worker-start-service-boundaries';

declare global {
  interface Window {
    workerStartServer?: boolean;
    hydrateWorkerStart: () => void;
  }
}

/** Leave the server link interactive while the shell clock and the lazy content race. */
function prepareStart(host: HTMLDivElement | null) {
  if (!host) return;
  const content = (
    <Suspense>
      <WorkerStartContent sources={hydrationSources} />
    </Suspense>
  );
  host.innerHTML = renderToString(content);
  window.hydrateWorkerStart = () => void hydrateRoot(host, content);
}

/** The field worker's start page over the stand-ins of worker-start-service-boundaries.ts. */
export function WorkerStartContractFixture(): React.JSX.Element {
  return (
    <main data-field-worker="" className="h-dvh">
      <PageShell pattern="list-page">
        {window.workerStartServer ? (
          <PageBody>
            <ListDay onCall={null}>
              <div className="contents" ref={prepareStart} />
            </ListDay>
          </PageBody>
        ) : (
          <WorkerStart />
        )}
      </PageShell>
    </main>
  );
}
