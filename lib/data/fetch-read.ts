import { readCauseHeaders } from '@/lib/realtime/read-cause';

/** Long enough for a phone that leaves the WLAN to reach mobile data. */
const REPEAT_PAUSE_MS = 1_000;

/**
 * Sends one background read as a GET. When the connection breaks before the server answers, as when
 * a phone changes networks, the read is sent once more after a pause. An answer of the server is
 * never asked for again, whatever it says. Without network the read fails at once, because the
 * clock's offline rule waits for that, and an abort by the caller ends it at once, also in the pause.
 */
export async function fetchRead(url: string, signal: AbortSignal | undefined): Promise<Response> {
  const send = (): Promise<Response> =>
    fetch(url, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: readCauseHeaders(signal),
      signal: signal ?? null,
    });
  try {
    return await send();
  } catch (error) {
    if (signal?.aborted || !navigator.onLine) throw error;
    const { promise: pause, resolve, reject } = Promise.withResolvers<void>();
    setTimeout(resolve, REPEAT_PAUSE_MS);
    signal?.addEventListener('abort', () => reject(error), { once: true });
    await pause;
    return send();
  }
}
