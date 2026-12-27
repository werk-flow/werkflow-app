/** Long enough for a phone that leaves the WLAN to reach mobile data, also when it is offline in between. */
const REPEAT_PAUSE_MS = 1_000;

/**
 * Sends a background read, and once more after a pause when its connection breaks before the server
 * answers, as when a phone changes networks. An answer of the server is never asked for again,
 * whatever it says. Without network the read fails at once, because the clock's offline rule waits
 * for that, and an abort by the caller ends it at once, also in the pause. Only for a GET without a
 * side effect: a save may have arrived before its connection broke.
 */
export async function repeatBrokenRead(
  send: () => Promise<Response>,
  signal: AbortSignal | undefined,
): Promise<Response> {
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
