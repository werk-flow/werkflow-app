import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildWithCurrentStylesheet,
  builtStylesheetDrift,
  describeStylesheetDrift,
  sheetRules,
  stylesheetDrift,
} from './stylesheet-drift';

const INSET = '[data-page-header="page"] { padding-inline: 2rem; }';
const SOURCE = `.card { color: red; }\n${INSET}`;
// What next/font adds to the same chunk; app/globals.css never writes these.
const NEXT_FONT =
  '@font-face{font-family:textFont;src:url(../media/text.p.3p1qmf52fpwt8.woff2)format("woff2")}.Yl48BW_className{font-family:textFont}.Yl48BW_variable{--font-text:"textFont"}';

const sheet = (name: string, css: string) => ({ name, rules: sheetRules(css) });

describe('the shipped stylesheet matches its source', () => {
  test('a sheet built from the current source has no drift, beside next/font and other sheets', () => {
    const drift = stylesheetDrift(sheetRules(SOURCE), [
      sheet('crop.css', '.reactEasyCrop_Container{position:absolute}'),
      sheet('app.css', `${NEXT_FONT}${SOURCE}`),
    ]);
    expect(drift).toEqual({ sheet: 'app.css', missing: [], extra: [] });
  });

  test('a sheet from before a rule was added misses it (build e75216d2)', () => {
    const drift = stylesheetDrift(sheetRules(SOURCE), [
      sheet('app.css', `${NEXT_FONT}.card { color: red; }`),
    ]);
    expect(drift.missing).toEqual(['[data-page-header=page]{padding-inline:2rem']);
    expect(drift.extra).toEqual([]);
    expect(describeStylesheetDrift(drift)).toContain('1 rules missing');
  });

  test('a sheet from before a rule was removed still ships it', () => {
    const drift = stylesheetDrift(sheetRules('.card { color: red; }'), [sheet('app.css', SOURCE)]);
    expect(drift.missing).toEqual([]);
    expect(drift.extra).toEqual(['[data-page-header=page]{padding-inline:2rem']);
  });

  test("the source's own font faces count; only next/font's faces and classes are left out", () => {
    const fallback = "@font-face { font-family: 'Text Fallback'; src: local('Arial'); }";
    const drift = stylesheetDrift(sheetRules(`${fallback}${SOURCE}`), [
      sheet('app.css', `${NEXT_FONT}${SOURCE}`),
    ]);
    expect(drift.missing).toEqual(['@font-face{font-family:Text Fallback;src:local(Arial)']);
  });

  test("Tailwind's infinite radius equals Turbopack's capped one", () => {
    const drift = stylesheetDrift(sheetRules('.rounded-full{border-radius:3.40282e38px}'), [
      sheet('app.css', '.rounded-full{border-radius:2147480000px}'),
    ]);
    expect(drift).toEqual({ sheet: 'app.css', missing: [], extra: [] });
  });

  test('a build without a stylesheet misses every rule', () => {
    const drift = stylesheetDrift(sheetRules(SOURCE), []);
    expect(drift.sheet).toBeNull();
    expect(describeStylesheetDrift(drift)).toBe('The build emitted no stylesheet for app/globals.css.');
  });
});

describe('a checkout compiles its stylesheet and reads its build', () => {
  let root = '';
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = '';
  });

  const checkout = (source: string, built: string): string => {
    root = mkdtempSync(join(tmpdir(), 'stylesheet-drift-'));
    mkdirSync(join(root, 'app'));
    mkdirSync(join(root, '.next/static/chunks'), { recursive: true });
    writeFileSync(join(root, 'app/globals.css'), source);
    writeFileSync(join(root, '.next/static/chunks/0app.css'), built);
    return root;
  };

  test('the compile of the source on disk is compared with the emitted chunk', async () => {
    expect(await builtStylesheetDrift(checkout(SOURCE, `${NEXT_FONT}${SOURCE}`))).toEqual({
      sheet: '0app.css',
      missing: [],
      extra: [],
    });
  });

  test('an emitted chunk older than the source on disk is drift', async () => {
    const drift = await builtStylesheetDrift(checkout(SOURCE, '.card{color:red}'));
    expect(drift.missing).toEqual(['[data-page-header=page]{padding-inline:2rem']);
  });
});

describe('a build with a stale stylesheet rebuilds once cold', () => {
  function steps(checks: Array<string | null>, builds: number[] = [0, 0]) {
    const calls: string[] = [];
    return {
      calls,
      steps: {
        build: async () => {
          calls.push('build');
          return builds.shift() ?? 0;
        },
        check: async () => {
          calls.push('check');
          return checks.shift() ?? null;
        },
        moveCacheAside: () => calls.push('move cache aside'),
        warn: () => undefined,
      },
    };
  }

  test('a current sheet needs no second build', async () => {
    const run = steps([null]);
    expect(await buildWithCurrentStylesheet(run.steps)).toBe(0);
    expect(run.calls).toEqual(['build', 'check']);
  });

  test('a stale sheet moves the cache aside, rebuilds and checks again', async () => {
    const run = steps(['stale', null]);
    expect(await buildWithCurrentStylesheet(run.steps)).toBe(0);
    expect(run.calls).toEqual(['build', 'check', 'move cache aside', 'build', 'check']);
  });

  test('a cold build that still ships another sheet fails', async () => {
    const run = steps(['stale', 'still stale']);
    await expect(buildWithCurrentStylesheet(run.steps)).rejects.toThrow(
      'A cold build still ships another stylesheet.',
    );
  });

  test('a failed build is never checked or rebuilt', async () => {
    const run = steps([], [2]);
    expect(await buildWithCurrentStylesheet(run.steps)).toBe(2);
    expect(run.calls).toEqual(['build']);
  });
});
