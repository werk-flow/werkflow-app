import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';

// The contract runner is an input of every component area, so what it imports stays small: Bun's own
// import scan here, not the repository's import graph.
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every text the file writes, as a pattern: `.*` stands for each part only known at run time. A text
 * whose fixed part has no letter is left out: `${phase}-${width}` names no fixture, yet fits hundreds.
 */
function writtenTexts(path: string, source: string): RegExp[] {
  const texts = new Set<string>();
  const add = (...parts: string[]): void => {
    if (parts.some((part) => /[a-z]/i.test(part))) texts.add(parts.map(escaped).join('.*'));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) add(node.text);
    else if (ts.isTemplateExpression(node))
      add(node.head.text, ...node.templateSpans.map((span) => span.literal.text));
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      if (ts.isStringLiteralLike(node.left)) add(node.left.text, '');
      if (ts.isStringLiteralLike(node.right)) add('', node.right.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest));
  return [...texts].map((text) => new RegExp(`^${text}$`));
}

/** The files of `directory` that the source of `path` imports when it runs. */
function importedWithin(directory: string, path: string, source: string): string[] {
  const loader = path.endsWith('x') ? 'tsx' : 'ts';
  return new Bun.Transpiler({ loader })
    .scanImports(source)
    .filter(({ path: name }) => name.startsWith('.') || name.startsWith('@/'))
    .map(({ path: name }) => Bun.resolveSync(name, dirname(path)))
    .filter((file) => file.startsWith(`${directory}/`));
}

/**
 * The contract fixtures each spec can open: every name that the spec of `directory`, or a module there
 * that it runs, writes out or can put together. All of them when it can open one and no name can be
 * read. loadContractBundle (open-fixture.ts) fails a test that opens any other, in every run, so a
 * name this misses cannot leave a spec out of a run unseen.
 */
export function openedFixtures(
  directory: string,
  fixtures: readonly string[],
  specs: readonly string[],
): Map<string, ReadonlySet<string>> {
  // An import resolves to its real path, and macOS keeps its temporary folder behind a symlink.
  const root = realpathSync(directory);
  const read = new Map<string, { names: string[]; imports: string[] }>();
  const readFile = (path: string) => {
    const known = read.get(path);
    if (known) return known;
    const source = readFileSync(path, 'utf8');
    const texts = writtenTexts(path, source);
    const entry = {
      names: fixtures.filter((name) => texts.some((text) => text.test(name))),
      imports: importedWithin(root, path, source),
    };
    read.set(path, entry);
    return entry;
  };
  return new Map(
    specs.map((spec) => {
      // A set's iterator also visits the files added during the walk.
      const run = new Set([join(root, spec)]);
      for (const path of run) for (const file of readFile(path).imports) run.add(file);
      const names = new Set([...run].flatMap((path) => readFile(path).names));
      return [spec, !names.size && run.has(join(root, 'open-fixture.ts')) ? new Set(fixtures) : names];
    }),
  );
}
