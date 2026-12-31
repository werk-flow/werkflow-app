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

test("the run's own files, a file spelled in the code and a call that loads nothing lead nowhere", () => {
  const nowhere = { paths: [], ends: [] };
  expect(loads("join(testInfo.outputDir, 'result.json')")).toEqual(nowhere);
  expect(loads('process.env.WERKFLOW_RESULT')).toEqual(nowhere);
  expect(read("input.setInputFiles({ name: 'a.txt', buffer });")).toEqual(nowhere);
  expect(read('realpathSync(root);')).toEqual(nowhere);
});
