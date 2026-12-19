import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildWithCurrentStylesheet,
  builtStylesheetDrift,
  describeStylesheetDrift,
} from './stylesheet-drift';

const INSET = '[data-page-header="page"] { padding-inline: 2rem; }';
const SOURCE = `.card { color: red; }\n${INSET}`;
// What next/font adds to the same chunk; app/globals.css never writes these.
const NEXT_FONT =
  '@font-face{font-family:textFont;src:url(../media/text.p.3p1qmf52fpwt8.woff2)format("woff2")}.Yl48BW_className{font-family:textFont}.Yl48BW_variable{--font-text:"textFont"}';

let root = '';
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = '';
});

/** A checkout with `source` as app/globals.css and `sheets` as the build's CSS chunks. */
function checkout(source: string, sheets: Record<string, string>): string {
  root = mkdtempSync(join(tmpdir(), 'stylesheet-drift-'));
  mkdirSync(join(root, 'app'));
  mkdirSync(join(root, '.next/static/chunks'), { recursive: true });
  writeFileSync(join(root, 'app/globals.css'), source);
  for (const [name, css] of Object.entries(sheets))
    writeFileSync(join(root, '.next/static/chunks', name), css);
  return root;
}

describe('the shipped stylesheet matches the compile of its source on disk', () => {
  test('a sheet built from the current source has no drift, beside next/font and other sheets', async () => {
    const drift = await builtStylesheetDrift(
      checkout(SOURCE, {
        'crop.css': '.reactEasyCrop_Container{position:absolute}',
        'app.css': `${NEXT_FONT}${SOURCE}`,
      }),
    );
    expect(drift).toEqual({ sheet: 'app.css', missing: [], extra: [], moved: null });
  });

  test('a sheet from before a rule was added misses it (build e75216d2)', async () => {
    const drift = await builtStylesheetDrift(
      checkout(SOURCE, { 'app.css': `${NEXT_FONT}.card { color: red; }` }),
    );
    expect(drift.missing).toEqual(['[data-page-header=page]{padding-inline:2rem}']);
    expect(drift.extra).toEqual([]);
    expect(describeStylesheetDrift(drift)).toContain('1 rules missing');
  });

  test('a sheet from before a rule was removed still ships it', async () => {
    const drift = await builtStylesheetDrift(checkout('.card { color: red; }', { 'app.css': SOURCE }));
    expect(drift.missing).toEqual([]);
    expect(drift.extra).toEqual(['[data-page-header=page]{padding-inline:2rem}']);
  });

  test("the source's own font faces count; only next/font's faces and classes are left out", async () => {
    const fallback = "@font-face { font-family: 'Text Fallback'; src: local('Arial'); }";
    const drift = await builtStylesheetDrift(
      checkout(`${fallback}${SOURCE}`, { 'app.css': `${NEXT_FONT}${SOURCE}` }),
    );
    expect(drift.missing).toEqual(['@font-face{font-family:Text Fallback;src:local(Arial)}']);
  });

  test("Tailwind's infinite radius equals Turbopack's capped one", async () => {
    const drift = await builtStylesheetDrift(
      checkout('.rounded-full{border-radius:3.40282e38px}', {
        'app.css': '.rounded-full{border-radius:2147480000px}',
      }),
    );
    expect(drift).toEqual({ sheet: 'app.css', missing: [], extra: [], moved: null });
  });

  test('a sheet that moved a rule into a media query misses it there', async () => {
    const drift = await builtStylesheetDrift(
      checkout('@media (width >= 600px) { .a { color: red; } } .b { color: blue; }', {
        'app.css': '@media (width >= 600px) { .a { color: red; } .b { color: blue; } }',
      }),
    );
    expect(drift.missing).toEqual(['.b{color:#00f}']);
    expect(drift.extra).toEqual(['@media (min-width:600px){.b{color:#00f}}']);
  });

  test('a sheet with the same rules in another cascade order differs', async () => {
    const drift = await builtStylesheetDrift(
      checkout('.b { color: blue; } .a { color: red; }', { 'app.css': '.a{color:red}.b{color:blue}' }),
    );
    expect(drift).toEqual({ sheet: 'app.css', missing: [], extra: [], moved: '.b{color:#00f}' });
    expect(describeStylesheetDrift(drift)).toContain('the cascade order differs from the source at');
  });

  test('a build without a stylesheet misses every rule', async () => {
    const drift = await builtStylesheetDrift(checkout(SOURCE, {}));
    expect(drift.sheet).toBeNull();
    expect(describeStylesheetDrift(drift)).toBe('The build emitted no stylesheet for app/globals.css.');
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
