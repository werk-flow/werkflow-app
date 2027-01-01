// check:changed scans lib/testing/runner/visual-browser-grayscale.conf
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { visualBrowserRunArguments } from './visual-browser';

const repositoryRoot = resolve(import.meta.dir, '../../..');

test('only the grayscale image mounts the font file that turns subpixel smoothing off', () => {
  const conf = resolve(repositoryRoot, 'lib/testing/runner/visual-browser-grayscale.conf');
  expect(readFileSync(conf, 'utf8')).toMatch(
    /<match target="font">\s*<edit name="rgba" mode="assign"><const>none<\/const><\/edit>/,
  );
  const mount = `${conf}:/etc/fonts/local.conf:ro`;
  expect(visualBrowserRunArguments(repositoryRoot, 'image', 'grayscale')).toContain(mount);
  expect(visualBrowserRunArguments(repositoryRoot, 'image', 'subpixel')).not.toContain(mount);
});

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
