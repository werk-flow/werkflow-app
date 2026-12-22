// check:changed scans app/globals.css {app,components}/**/*.tsx
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

const globalsCss = readFileSync(resolve(import.meta.dir, '../../app/globals.css'), 'utf8');

test('Tailwind scans only class-bearing application sources', () => {
  expect(globalsCss).toContain("@import 'tailwindcss' source(none) theme(inline);");
  expect(globalsCss).toContain("@source '.';");
  expect(globalsCss).toContain("@source '../components';");
  expect(globalsCss).toContain("@source '../hooks';");
  expect(globalsCss).toContain("@source '../lib';");
  expect(globalsCss).toContain("@source '../proxy.ts';");
  // A lint test's forbidden-class example would otherwise ship in the start-up stylesheet.
  expect(globalsCss).toContain("@source not '../lib/testing';");
  // The KI model path renders nothing; its stream part names `text-start` and `text-end` are utilities.
  expect(globalsCss).toContain("@source not '../lib/ai';");
  expect(globalsCss).toContain("@source not '../**/*.test.{ts,tsx,mjs}';");
});

test('a line height is a constant the rules hold, not a variable every rule names', () => {
  // As a variable each costs the start-up stylesheet its long name in every rule. Inlined, a second
  // declaration, such as one for the phone, would change nothing: give the step another size instead.
  const lineHeights = (css: string): string[] =>
    [...css.matchAll(/--text-[\w-]+--line-height:/g)].map(([declaration]) => declaration);
  const inlined = [...globalsCss.matchAll(/^@theme inline \{\n([^]*?)^\}/gm)]
    .map(([block]) => block)
    .join('');
  const declared = lineHeights(globalsCss);
  expect(declared.length).toBeGreaterThan(0);
  expect(lineHeights(inlined)).toEqual(declared);
  expect(new Set(declared).size).toBe(declared.length);
});

test('no element uses a word the stylesheet excludes: Tailwind would drop its class silently', () => {
  const excluded = new Set(
    [...globalsCss.matchAll(/@source not inline\('\{([^}]+)\}'\);/g)].flatMap(([, words]) =>
      (words ?? '').split(','),
    ),
  );
  expect(excluded.size).toBeGreaterThan(0);
  const uses: string[] = [];
  for (const directory of ['app', 'components']) {
    const root = resolve(import.meta.dir, '../..', directory);
    for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!name.endsWith('.tsx')) continue;
      const source = readFileSync(resolve(root, name), 'utf8');
      if (![...excluded].some((word) => source.includes(word))) continue;
      const visit = (node: ts.Node): void => {
        if (
          ts.isStringLiteralLike(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddleOrTemplateTail(node)
        )
          for (const word of node.text.split(/\s+/))
            if (excluded.has(word)) uses.push(`${directory}/${name}: ${word}`);
        ts.forEachChild(node, visit);
      };
      visit(ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    }
  }
  expect(uses).toEqual([]);
});
