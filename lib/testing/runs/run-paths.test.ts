import { describe, expect, test } from 'bun:test';
import { browserRunPaths } from './run-paths';

describe('browser run ownership', () => {
  test('rejects traversal, absolute paths, and empty owners', () => {
    for (const runKey of ['', '..', '../other', 'a/other', 'a\\other', '/tmp/other', 'C:\\other', 'a..b']) {
      expect(() => browserRunPaths('/workspace', runKey)).toThrow('Invalid run key');
    }
  });
});
