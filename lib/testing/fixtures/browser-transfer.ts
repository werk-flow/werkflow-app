// The browser's transfer for a fixture that runs the actual upload helpers: a
// PUT to the signed URL stores the body in the in-memory bucket under the
// URL's key. Install it in a fixture that runs in its own process, because it
// replaces the global XMLHttpRequest.
import type { installInMemoryBucket } from './in-memory-bucket';

/** How a transfer ends: stored and answered, broken off, or stored while its answer got lost. */
type TransferEnd = 'stored' | 'broken_off' | 'stored_answer_lost';

/** `sent` counts the transfers; `next` decides how the next one ends, and every later one is stored. */
export function installBrowserTransfer(bucket: ReturnType<typeof installInMemoryBucket>): {
  sent: number;
  next: TransferEnd;
} {
  const transfer: { sent: number; next: TransferEnd } = { sent: 0, next: 'stored' };
  class StoringRequest {
    upload = {};
    status = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private url = '';
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {}
    send(file: File) {
      transfer.sent += 1;
      const end = transfer.next;
      transfer.next = 'stored';
      void file.text().then((body) => {
        if (end === 'broken_off') return this.onerror?.();
        const [, , ...key] = new URL(this.url).pathname.split('/');
        bucket.set(decodeURIComponent(key.join('/')), { body, contentType: file.type });
        if (end === 'stored_answer_lost') return this.onerror?.();
        this.status = 200;
        this.onload?.();
      });
    }
  }
  Object.assign(globalThis, { XMLHttpRequest: StoringRequest });
  return transfer;
}
