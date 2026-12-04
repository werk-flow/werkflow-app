import ts from 'typescript';
import { resolveSpecifier } from '../../conventions/action-prechecks-scan';
import { PRODUCT_ROOTS, productSourceRoot } from '../../conventions/product-sources';

const DIRECTORY = 'lib/conventions';
const EXTENSIONS = ['.ts', '.tsx', '.mjs', '/index.ts', '/index.tsx', '/index.mjs'];
const SOURCE = /\.(?:ts|tsx|mjs)$/;
const TEST = /\.test\.(?:ts|tsx|mjs)$/;
const TREE_READER = /^(?:readdir(?:Sync)?|glob(?:Sync)?|scanSync)$/;

type Scan = {
  roots: ReadonlySet<string>;
  globs: readonly Bun.Glob[];
  imports: readonly string[];
};

/** Dynamic roots and aliased calls may use any of the product roots. */
function productRootsAt(identifier: ts.Identifier): readonly string[] {
  const parent = identifier.parent;
  if (ts.isImportSpecifier(parent) && !parent.propertyName) return [];
  if (!ts.isCallExpression(parent) || parent.expression !== identifier) return PRODUCT_ROOTS;
  const [argument] = parent.arguments;
  if (!argument || !ts.isArrayLiteralExpression(argument)) return PRODUCT_ROOTS;
  const roots: string[] = [];
  for (const root of argument.elements) {
    if (!ts.isStringLiteral(root)) return PRODUCT_ROOTS;
    roots.push(root.text);
  }
  return roots;
}

function scanOf(file: string, text: string): Scan {
  const globs = [...text.matchAll(/^\/\/ check:changed scans (.+)$/gm)].flatMap((match) =>
    (match[1] ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((pattern) => new Bun.Glob(pattern)),
  );
  const roots = new Set<string>();
  let walksTree = false;
  const mentionsGlob = /\bGlob\b/.test(text);
  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node)) {
      if (TREE_READER.test(node.text) || (mentionsGlob && node.text === 'scan')) walksTree = true;
      if (node.text === 'listProductSources') for (const root of productRootsAt(node)) roots.add(root);
    }
    if (ts.isStringLiteral(node) && node.text === 'ls-files') walksTree = true;
    ts.forEachChild(node, visit);
  }
  if (file !== `${DIRECTORY}/product-sources.ts`) {
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    if (walksTree && globs.length === 0)
      throw new Error(
        `${file} walks repository files. Declare its inputs with // check:changed scans <globs>.`,
      );
  }

  const imports = ts.preProcessFile(text).importedFiles.flatMap(({ fileName }) => {
    const path = resolveSpecifier(file, fileName);
    if (!path?.startsWith(`${DIRECTORY}/`)) return [];
    return SOURCE.test(path) ? [path] : EXTENSIONS.map((extension) => path + extension);
  });
  return { roots, globs, imports };
}

export function conventionTestsFor(
  changed: readonly string[],
  sources: ReadonlyMap<string, string>,
): string[] {
  if (changed.length === 0) return [];
  const scans = new Map<string, Scan>();
  for (const [file, source] of sources)
    if (file.startsWith(`${DIRECTORY}/`)) scans.set(file, scanOf(file, source));
  const affected = new Set<string>();
  const changedRoots = changed.map(productSourceRoot).filter((root) => root !== undefined);
  for (const [file, { roots, globs }] of scans) {
    if (
      changedRoots.some((root) => roots.has(root)) ||
      globs.some((glob) => changed.some((path) => glob.match(path)))
    )
      affected.add(file);
  }
  // A test that uses a scanner in a helper inherits that helper's inputs.
  function reachesAffected(test: string): boolean {
    const seen = new Set<string>();
    const pending = [test];
    for (const file of pending) {
      if (affected.has(file)) return true;
      if (seen.has(file)) continue;
      seen.add(file);
      pending.push(...(scans.get(file)?.imports ?? []));
    }
    return false;
  }
  return [...scans.keys()].filter((file) => TEST.test(file) && reachesAffected(file));
}
