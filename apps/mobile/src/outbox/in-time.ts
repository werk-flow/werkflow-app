/** How long a person waits for the phone's store before the app goes on without its answer. */
export const STORE_WAIT_MS = 3000;

/** How long a person waits for a send in flight. The send itself continues. */
export const SEND_WAIT_MS = 15_000;

/** The result of `work`, or a failure after `limitMs`. */
export function inTime<T>(work: Promise<T>, limitMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('It took too long.')), limitMs);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
