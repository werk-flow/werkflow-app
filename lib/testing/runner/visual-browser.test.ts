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

test('visual captures render in the official image of the installed Playwright version', () => {
  const installed = readFileSync(
    resolve(repositoryRoot, 'node_modules/playwright-core/package.json'),
    'utf8',
  );
  expect(installed).toContain(
    `"version": "${visualBrowserImage(repositoryRoot).split(':v')[1]?.replace('-noble', '')}"`,
  );
  expect(visualBrowserImage(repositoryRoot)).toMatch(
    /^mcr\.microsoft\.com\/playwright:v\d+\.\d+\.\d+-noble$/,
  );
});

// test:verify passes exact filters. Read as plain paths they named no spec, so each of its eight groups
// without markers.spec.ts started WebKit too.
test('a contract run starts WebKit only when its arguments select the spec that needs it', () => {
  const markers = 'tests/ui-contracts/markers.spec.ts';
  const calendar = 'tests/ui-contracts/calendar.spec.ts';
  const selects = (...args: string[]): boolean => selectsSpec(args, resolve(repositoryRoot, markers));
  expect(selects()).toBe(true);
  expect(selects('-g', 'a marker')).toBe(true);
  expect(selects('--grep=markers.spec.ts')).toBe(true);
  for (const argument of [
    markers,
    `./${markers}`,
    'Markers.spec.ts',
    'markers.spec.ts:173',
    exactFileFilter(markers),
  ])
    expect([argument, selects(calendar, argument)]).toEqual([argument, true]);
  expect(selects(calendar)).toBe(false);
  expect(selects(exactFileFilter(calendar))).toBe(false);
});

test('a trailing title filter cannot add the WebKit spec to an explicit file selection', () => {
  const markers = resolve(repositoryRoot, 'tests/ui-contracts/markers.spec.ts');
  const calendar = 'tests/ui-contracts/calendar.spec.ts';
  for (const grep of ['-g', '--grep']) {
    expect(selectsSpec([calendar, grep, 'markers.spec.ts'], markers)).toBe(false);
    expect(selectsSpec([calendar, 'sidebar.spec.ts', grep, 'tab|menu'], markers)).toBe(false);
    expect(selectsSpec([calendar, 'markers.spec.ts', grep, 'tab'], markers)).toBe(true);
    expect(selectsSpec([grep, 'calendar.spec.ts'], markers)).toBe(true);
    expect(selectsSpec([calendar, '--unknown', grep, 'tab'], markers)).toBe(true);
    expect(selectsSpec([calendar, grep], markers)).toBe(true);
  }
});

test('only a run of visual specs uses the image, and a mixed run is refused', () => {
  expect(selectsVisualBrowser(['tests/audit/visual/references.spec.ts'])).toBe(true);
  expect(
    selectsVisualBrowser([
      'tests/audit/visual/references.spec.ts',
      'tests/audit/visual/acceptance-sets.spec.ts',
    ]),
  ).toBe(true);
  expect(selectsVisualBrowser(['tests/audit/wave-1/a1-zeiten.spec.ts'])).toBe(false);
  expect(() =>
    selectsVisualBrowser(['tests/audit/visual/references.spec.ts', 'tests/audit/wave-1/a1-zeiten.spec.ts']),
  ).toThrow('Select them in separate runs');
});

test('acceptance captures smooth text in grayscale, the references keep subpixels, and a mixed run is refused', () => {
  expect(
    visualTextSmoothing([
      'tests/audit/visual/acceptance-company.spec.ts',
      'tests/audit/visual/acceptance-sets.spec.ts',
    ]),
  ).toBe('grayscale');
  expect(visualTextSmoothing(['tests/audit/visual/references.spec.ts'])).toBe('subpixel');
  expect(() =>
    visualTextSmoothing([
      'tests/audit/visual/references.spec.ts',
      'tests/audit/visual/acceptance-company.spec.ts',
    ]),
  ).toThrow('Select them in separate runs');
  const conf = resolve(repositoryRoot, 'lib/testing/runner/visual-browser-grayscale.conf');
  // The mounted file turns the image's RGB subpixel smoothing off for every font.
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

test('a WebKit that does not start is named in the failure', async () => {
  // Nothing listens on port 1, so the connection is refused at once.
  await expect(startWebkit('ws://127.0.0.1:1/')).rejects.toThrow('WebKit did not start');
});
