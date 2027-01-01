import { expect, test } from 'bun:test';
import { waitForFixturePublication, type FixturePublicationObserver } from './fixture-publication';

test('fixture publication waits for the joined receiver, one write and its exact receipt', async () => {
  let observer!: FixturePublicationObserver;
  let finishWrite!: () => void;
  let writes = 0;
  let disposed = 0;
  let completed = false;
  const operation = waitForFixturePublication({
    subscribe: (registered) => {
      observer = registered;
      return async () => {
        disposed += 1;
      };
    },
    write: () => {
      writes += 1;
      return new Promise<void>((resolve) => {
        finishWrite = resolve;
      });
    },
  }).then(() => {
    completed = true;
  });
  observer.marker();
  expect(writes).toBe(0);
  observer.ready();
  observer.ready();
  await Promise.resolve();
  expect(writes).toBe(1);
  finishWrite();
  await Promise.resolve();
  expect(completed).toBe(false);
  observer.marker();
  await operation;
  expect(completed).toBe(true);
  expect(disposed).toBe(1);
});
