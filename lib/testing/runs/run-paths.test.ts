import { describe, expect, test } from 'bun:test';
import { browserRunPaths } from './run-paths';
import { worldFilePath } from '../../../tests/golden/support/world';

describe('browser run ownership', () => {
  test('rejects traversal, absolute paths, and empty owners', () => {
    for (const runKey of ['', '..', '../other', 'a/other', 'a\\other', '/tmp/other', 'C:\\other', 'a..b']) {
      expect(() => browserRunPaths('/workspace', runKey)).toThrow('Invalid run key');
    }
  });

  // Clearing one run must never delete the world of another.
  test('two runs keep their worlds in files of their own', () => {
    expect(worldFilePath('first-owner')).not.toBe(worldFilePath('second-owner'));
  });

  // Playwright empties its results folder at a start, and groups run side by side.
  test('every folder of a run lies in its own directory', () => {
    const { directory, ...folders } = browserRunPaths('/workspace', 'run-a');
    expect(directory).toEndWith('/run-a');
    for (const folder of Object.values(folders)) expect(folder).toStartWith(`${directory}/`);
  });
});
