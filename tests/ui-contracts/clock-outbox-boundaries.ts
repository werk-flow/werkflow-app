import { CLOCK_OUTBOX_CHUNK_URL } from './clock-outbox-chunk';

// The clock's outbox code as a file of its own that the network can hold, fail or deliver
// (clock-connection.spec.ts). The bundle is one script, so run.ts puts this loader in place of the
// `import()` in `components/clock-outbox-state.ts`. It asks with a new script each time, as
// Next's loader does; the browser's own `import()` keeps a failure until a reload. A contract can also set
// `contractOutboxGone` before the app starts: then the file never arrives.
declare global {
  interface Window {
    contractOutboxGone?: boolean;
    loadContractOutbox: () => Promise<typeof import('@/components/clock-unsent-events')>;
  }
}

window.loadContractOutbox = async () => {
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = CLOCK_OUTBOX_CHUNK_URL;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('The clock outbox did not load'));
    document.head.append(script);
  });
  if (window.contractOutboxGone) throw new Error('The clock outbox did not load');
  return import('@/components/clock-unsent-events');
};
