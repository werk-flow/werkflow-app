import { beforeAll, afterAll } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import { preserveTestProperties } from '../test-properties';

/** Gives one test file its own database factory and restores the original at teardown. */
export function installFakeIndexedDB(): void {
  afterAll(preserveTestProperties(globalThis, 'indexedDB'));
  beforeAll(() => {
    globalThis.indexedDB = new IDBFactory();
  });
}
