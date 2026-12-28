/** Each caller gets its own serial queue. A failed operation does not block the next one. */
export function createQueue() {
  let queue: Promise<unknown> = Promise.resolve();

  return function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = queue.then(work);
    queue = done.catch(() => undefined);
    return done;
  };
}
