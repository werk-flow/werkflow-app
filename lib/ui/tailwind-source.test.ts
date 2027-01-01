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

// Inlining saves the name in each rule. A second declaration, e.g. for phones, would have no effect.
// The static block also publishes the tokens on :root for Grundlagen and hand-written rules.
for (const [theme, token] of [
  ['inline', /--text-[\w-]+--line-height:/g],
  ['static inline', /--(?:font-weight|leading|tracking|radius)-[\w-]+:/g],
] as const) {
  test(`constant tokens in @theme ${theme} are declared once and inlined in utilities`, () => {
    const blocks = new RegExp(`^@theme ${theme} \\{\\n[^]*?^\\}`, 'gm');
    const declared = globalsCss.match(token) ?? [];
    expect(declared.length).toBeGreaterThan(0);
    expect(globalsCss.match(blocks)?.join('').match(token) ?? []).toEqual(declared);
    expect(new Set(declared).size).toBe(declared.length);
  });
}

const EVENT_LISTENER_METHODS = new Set(['addEventListener', 'removeEventListener']);
const COMPARISONS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

/** A string in a place that cannot hold a class. Any place not named here counts as a class. */
function namesNoClass(node: ts.Node): boolean {
  const { parent } = node;
  if (ts.isLiteralTypeNode(parent)) return true;
  if (ts.isBinaryExpression(parent)) return COMPARISONS.has(parent.operatorToken.kind);
  // `components/ui/sheet.tsx` maps this one value to its classes.
  if (ts.isJsxAttribute(parent))
    return parent.getText() === 'size="filter"' && parent.parent.parent.tagName.getText() === 'SheetContent';
  return (
    ts.isCallExpression(parent) &&
    ts.isPropertyAccessExpression(parent.expression) &&
    EVENT_LISTENER_METHODS.has(parent.expression.name.text) &&
    parent.arguments[0] === node
  );
}

/** The words of `source` that are in `words` and may be a class. */
function classWords(source: string, words: ReadonlySet<string>): string[] {
  // Parsing is slow, and most files only call `.filter()`. An escape such as `\n` may separate two classes.
  const mayStandInString = new RegExp(`(?:[\\s'"\`}]|\\\\\\w)(?:${[...words].join('|')})[\\s'"\`$\\\\]`);
  if (!mayStandInString.test(source)) return [];
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) &&
      !namesNoClass(node)
    )
      found.push(...node.text.split(/\s+/).filter((word) => words.has(word)));
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return found;
}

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
      uses.push(...classWords(source, excluded).map((word) => `${directory}/${name}: ${word}`));
    }
  }
  expect(uses).toEqual([]);
});

test('an excluded word counts as a class wherever it may become one', () => {
  const words = new Set(['blur', 'filter']);
  for (const source of [
    '<p className="p-2 blur" />',
    '<p className={cn("p-2", busy && "blur")} />',
    '<p className={busy ? "blur" : undefined} />',
    '<p className={`blur ${other}`} />',
    '<p className={`${other} blur`} />',
    '<p className={`${other} blur ${more}`} />',
    '<Panel contentClassName="blur" />',
    '<Panel look="blur" />',
    '<SheetContent size="blur" />',
    '<p className={"flex\\nblur\\tp-2"} />',
    'const HIDDEN = "blur";',
    'const looks = { soft: "blur" };',
    'const looks = ["blur"];',
    'element.classList.add("blur");',
    'element.addEventListener("focus", () => element.classList.add("blur"));',
    'function look(tone = "blur") {}',
    'base += "blur";',
  ])
    expect({ source, found: classWords(source, words) }).toEqual({ source, found: ['blur'] });
  expect(classWords('<Panel size="filter" />', words)).toEqual(['filter']);
  for (const source of [
    'window.addEventListener("blur", clear);',
    'window.removeEventListener("blur", clear);',
    'if (size === "blur" || "blur" !== size) clear();',
    'type Size = "field" | "blur";',
    '<SheetContent size="filter" />',
    '<p className="backdrop-blur blur-sm" />',
  ])
    expect({ source, found: classWords(source, words) }).toEqual({ source, found: [] });
});
