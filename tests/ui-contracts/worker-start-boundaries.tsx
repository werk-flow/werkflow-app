import { hydrateRoot } from 'react-dom/client';
import { renderToReadableStream, renderToString } from 'react-dom/server';
import { WorkerStart } from '@/components/dashboard/worker-start';
import { ListDayPage } from '@/components/shared/list-day-page';
import './worker-start-service-boundaries';

declare global {
  interface Window {
    workerStartServer?: boolean;
    workerStartPending?: PromiseWithResolvers<void>;
    hydrateWorkerStart: () => void;
  }
}

// The bundle shares one lazy import between server and browser. Suspend its first
// client read so the real parent can mount the dock before the day hydrates.
async function prepareStart(host: HTMLDivElement) {
  const content = <WorkerStart />;
  // Resolve the lazy module first. innerHTML cannot execute React's streaming reveal script.
  const stream = await renderToReadableStream(content);
  await stream.allReady;
  await stream.cancel();
  host.innerHTML = renderToString(content);
  window.hydrateWorkerStart = () => {
    window.workerStartPending = Promise.withResolvers<void>();
    hydrateRoot(host, content);
  };
}

/** The field worker's start page over the stand-ins of worker-start-service-boundaries.ts. */
export function WorkerStartContractFixture(): React.JSX.Element {
  return (
    <main data-field-worker="" className="h-dvh">
      <ListDayPage title="Heute">
        {window.workerStartServer ? (
          <div
            className="contents"
            ref={(host) => {
              if (host) void prepareStart(host);
            }}
          />
        ) : (
          <WorkerStart />
        )}
      </ListDayPage>
    </main>
  );
}
