// The files and folders a module loads by a path it puts together (read-paths.ts).
import { expect, test } from 'bun:test';
import { readPaths } from './read-paths';

const MODULE = 'tests/ui-contracts/support/fonts.ts';
const read = (body: string): { paths: string[]; ends: string[] } =>
  readPaths(
    MODULE,
    `import { readFileSync, realpathSync } from 'node:fs';\nimport { join, resolve } from 'node:path';\n${body}`,
  );
const loads = (path: string): { paths: string[]; ends: string[] } => read(`readFileSync(${path});`);

test('a path leads where the code spells it, through names, joins, templates and fallbacks', () => {
  const fonts = { paths: ['fonts/text.woff2'], ends: [] };
  expect(loads("resolve(__dirname, '../../../fonts', 'text.woff2')")).toEqual(fonts);
  expect(loads("process.env.WERKFLOW_FONT ?? 'fonts/text.woff2'")).toEqual(fonts);
  expect(loads("'fonts/text.woff2'")).toEqual(fonts);
  expect(
    read("const folder = join(import.meta.dir, '../../../fonts');\nreadFileSync(`${folder}/text.woff2`);"),
  ).toEqual({ paths: ['fonts', 'fonts/text.woff2'], ends: [] });
});

test('a path that goes on with an unknown part leads to the folder before it', () => {
  expect(loads("resolve(__dirname, '../../../fonts', file)")).toEqual({ paths: ['fonts'], ends: [] });
  expect(loads('`fonts/text-${weight}.woff2`')).toEqual({ paths: ['fonts'], ends: [] });
  expect(read("route.fulfill({ path: join('public', name) });")).toEqual({ paths: ['public'], ends: [] });
});

test('a path with an unknown start leads to every file with its end, or to any file', () => {
  expect(loads("join(root, 'fonts', 'text.woff2')")).toEqual({ paths: [], ends: ['/fonts/text.woff2'] });
  expect(loads('`${name}.json`')).toEqual({ paths: [], ends: ['.json'] });
  for (const path of ['file', "join(root, 'fonts', file)", 'join(process.cwd(), file)', 'pathOf(file)'])
    expect(loads(path), path).toEqual({ paths: [], ends: [''] });
});

test('a name without one value, and a fallback beside an unknown part, lead to any file', () => {
  const any = { paths: [], ends: [''] };
  const load = 'readFileSync(file);';
  expect(read(`{ const file = 'a.txt'; }\n{ const file = 'b.txt'; ${load} }`)).toEqual(any);
  expect(read(`const file = 'a.txt';\nconst show = (file: string) => ${load}`)).toEqual(any);
  expect(read(`let file = 'a.txt';\nfile = 'b.txt';\n${load}`)).toEqual(any);
  expect(read(`{ const file = 'a.txt'; }\n{ const file = 'a.txt'; ${load} }`)).toEqual({
    paths: ['a.txt'],
    ends: [],
  });
  for (const path of ["named ?? 'a.txt'", "`fonts/${name}` || 'a.txt'", "named && 'a.txt'"])
    expect(loads(path), path).toEqual(any);
});

test('a load under another name, or handed on instead of called, can load any file', () => {
  const any = { paths: [], ends: [''] };
  expect(read("['a.txt'].map(readFileSync);")).toEqual(any);
  expect(read('const load = readFileSync;')).toEqual(any);
  expect(readPaths(MODULE, "import * as fs from 'node:fs';\nconst { readFileSync } = fs;")).toEqual(any);
  expect(readPaths(MODULE, "import { readFileSync as load } from 'node:fs';")).toEqual(any);
  // A call that loads nothing stays free to travel.
  expect(read('roots.map(realpathSync);')).toEqual({ paths: [], ends: [] });
});

test("the run's own files, a file spelled in the code and a call that loads nothing lead nowhere", () => {
  const nowhere = { paths: [], ends: [] };
  expect(loads("join(testInfo.outputDir, 'result.json')")).toEqual(nowhere);
  expect(loads('process.env.WERKFLOW_RESULT')).toEqual(nowhere);
  expect(read("input.setInputFiles({ name: 'a.txt', buffer });")).toEqual(nowhere);
  expect(read('realpathSync(root);')).toEqual(nowhere);
});
