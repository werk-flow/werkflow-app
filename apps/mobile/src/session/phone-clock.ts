/** The clock tolerance of the server, past which it records no event of a phone (decision 0010, `device_clock_wrong`). */
const TOLERANCE_MS = 5 * 60_000;

/**
 * Whether this phone's clock is wrong, by the server's last answer. Each carries the server's time in its
 * `Date` header, which was taken between the question and the answer. So only a time outside of both, past
 * the tolerance, speaks against the phone: a slow answer, or a phone that slept over it, never does.
 */
export function createPhoneClock() {
  let wrong = false;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    isWrong: (): boolean => wrong,
    /** An answer with the header `date`, asked and received at these times of the phone. */
    answered(date: string | null, askedAt: number, receivedAt: number): void {
      const server = Date.parse(date ?? '');
      if (Number.isNaN(server)) return;
      const now = server - receivedAt > TOLERANCE_MS || askedAt - server > TOLERANCE_MS;
      if (now === wrong) return;
      wrong = now;
      for (const listener of listeners) listener();
    },
  };
}
