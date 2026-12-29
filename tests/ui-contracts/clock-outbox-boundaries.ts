import { CLOCK_OUTBOX_CHUNK_URL } from './clock-outbox-chunk';

// The clock's outbox code as scripts that the network can hold, fail or deliver
// (clock-connection.spec.ts). The bundle is one script, so run.ts puts this loader in place of the
// `import()` in `components/clock-outbox-state.ts`. Like Next, imports share pending and loaded
// scripts and request failed ones again. The browser's own `import()` keeps a failure until a reload.
// Set `contractOutboxGone` before the app starts to make every import fail.
declare global {
  interface Window {
    contractOutboxGone?: boolean;
    contractOutboxChunks?: string[];
    loadContractOutbox: () => Promise<typeof import('@/components/clock-unsent-events')>;
  }
}

const chunks = new Map<string, Promise<void>>();

function loadChunk(url: string): Promise<void> {
  const existing = chunks.get(url);
  if (existing) return existing;
  const loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => {
      chunks.delete(url);
      reject(new Error(`Failed to load chunk ${url}`));
    };
    document.head.append(script);
  });
  chunks.set(url, loading);
  return loading;
}

window.loadContractOutbox = async () => {
  await Promise.all((window.contractOutboxChunks ?? [CLOCK_OUTBOX_CHUNK_URL]).map(loadChunk));
  if (window.contractOutboxGone) throw new Error('The clock outbox did not load');
  return import('@/components/clock-unsent-events');
};
