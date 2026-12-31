// check:changed scans lib/testing/runner/visual-browser-grayscale.conf
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exactFileFilter } from './playwright-discovery';
import {
  selectsSpec,
  selectsVisualBrowser,
  startWebkit,
  visualBrowserImage,
  visualBrowserRunArguments,
  visualTextSmoothing,
} from './visual-browser';

const repositoryRoot = resolve(import.meta.dir, '../../..');

test('the browser server takes no client launch arguments or executable, and is published on the loopback only', () => {
  for (const smoothing of ['grayscale', 'subpixel'] as const) {
    const args = visualBrowserRunArguments(repositoryRoot, 'image', smoothing);
    const published = args.flatMap((arg, index) =>
      arg === '--publish' || arg === '-p' ? [args[index + 1]] : arg.startsWith('--publish=') ? [arg] : [],
    );
    // --unsafe would let any page that reaches the port launch a program of its choice in the container.
    expect(args).not.toContain('--unsafe');
    expect(published).toEqual(['127.0.0.1::3333']);
    expect(args.filter((arg) => /^--(network|net)\b|^-P$|^--publish-all/.test(arg))).toEqual([]);
  }
});
