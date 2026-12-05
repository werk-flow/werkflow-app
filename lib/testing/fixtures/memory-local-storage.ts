import { afterAll, beforeAll } from 'bun:test';
import { preserveTestProperties } from '../test-properties';

/** localStorage, shared by every tab of an origin: the stand-in for another tab's wipe signal. */
class MemoryStorage implements Storage {
  constructor(private readonly values: Map<string, string>) {}
  get length(): number {
    return this.values.size;
  }
  clear(): void {
    this.values.clear();
  }
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

/** Gives the selected suite its own localStorage and returns the map shared by its tabs. */
export function installMemoryLocalStorage(): Map<string, string> {
  const values = new Map<string, string>();
  afterAll(preserveTestProperties(globalThis, 'localStorage'));
  beforeAll(() => {
    globalThis.localStorage = new MemoryStorage(values);
  });
  return values;
}
