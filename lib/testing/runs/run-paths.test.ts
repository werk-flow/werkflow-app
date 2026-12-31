import { describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { browserRunPaths, manifestActiveStateDirectory } from './run-paths';
import { artifactsDirectory, worldFilePath } from '../../../tests/golden/support/world';
import { temporaryDirectory } from '../temporary-directory';

describe('browser run ownership', () => {

  test('rejects traversal, absolute paths, and empty owners', () => {
    for (const runKey of ['', '..', '../other', 'a/other', 'a\\other', '/tmp/other', 'C:\\other', 'a..b']) {
      expect(() => browserRunPaths('/workspace', runKey)).toThrow('Invalid run key');
    }
  });
});
