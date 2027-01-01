import { describe, expect, test } from 'bun:test';
import { browserRunPaths, manifestActiveStateDirectory } from './run-paths';
import { worldFilePath } from '../../../tests/golden/support/world';

describe('browser run ownership', () => {
  test('rejects traversal, absolute paths, and empty owners', () => {
    for (const runKey of ['', '..', '../other', 'a/other', 'a\\other', '/tmp/other', 'C:\\other', 'a..b']) {
      expect(() => browserRunPaths('/workspace', runKey)).toThrow('Invalid run key');
    }
  });

  // Clearing one run must never delete the world of another.
  test('two runs keep their worlds in files of their own', () => {
    const previousRunKey = process.env.WERKFLOW_RUN_KEY;
    try {
      delete process.env.WERKFLOW_RUN_KEY;
      expect(() => worldFilePath()).toThrow('WERKFLOW_RUN_KEY');
      process.env.WERKFLOW_RUN_KEY = 'first-owner';
      const firstWorld = worldFilePath();
      process.env.WERKFLOW_RUN_KEY = 'second-owner';
      expect(worldFilePath()).not.toBe(firstWorld);
    } finally {
      if (previousRunKey === undefined) delete process.env.WERKFLOW_RUN_KEY;
      else process.env.WERKFLOW_RUN_KEY = previousRunKey;
    }
  });

  test('interrupted recovery reads the active state of the manifest owner', () => {
    const manifest = { runKey: 'requested', artifactLayout: 'run-owned-v1' };
    const previousRunKey = process.env.WERKFLOW_RUN_KEY;
    try {
      process.env.WERKFLOW_RUN_KEY = 'inherited';
      expect(manifestActiveStateDirectory('/workspace', manifest)).toBe(
        browserRunPaths('/workspace', manifest.runKey).activeState,
      );
    } finally {
      if (previousRunKey === undefined) delete process.env.WERKFLOW_RUN_KEY;
      else process.env.WERKFLOW_RUN_KEY = previousRunKey;
    }
  });

  // Playwright empties its results folder at a start, and groups run side by side.
  test('every folder of a run lies in its own directory', () => {
    const { directory, ...folders } = browserRunPaths('/workspace', 'run-a');
    expect(directory).toEndWith('/run-a');
    for (const folder of Object.values(folders)) expect(folder).toStartWith(`${directory}/`);
  });
});
