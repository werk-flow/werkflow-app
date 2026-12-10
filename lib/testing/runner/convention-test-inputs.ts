import ts from 'typescript';
import { importedFiles } from '../../conventions/module-specifier';
import { PRODUCT_ROOTS, productSourceRoot } from '../../conventions/product-source-root';
import { declaredGlobs } from './repository-listing-guard';

const PRODUCT_WALKER_FILE = 'lib/conventions/product-sources.ts';
const PRODUCT_WALKER = 'listProductSources';
const TEST = /\.test\.(?:ts|tsx|mjs)$/;
/** The files `bun run test:unit` runs (scripts/run-unit-tests.ts). */
export const UNIT_TEST = /^(?:lib|packages|apps\/mobile\/src)\/.+\.test\.(?:ts|tsx|mjs)$/;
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

/** The product roots a file passes to the product source walker. */
function productRootsOf(file: string, text: string): Set<string> {
  const roots = new Set<string>();
  if (file === PRODUCT_WALKER_FILE || !text.includes(PRODUCT_WALKER)) return roots;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === PRODUCT_WALKER)
      for (const root of productRootsAt(node)) roots.add(root);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return roots;
}

/**
 * The unit tests that list a changed file: by the globs a `// check:changed scans <globs>` line
 * declares, or by the product roots they pass to `listProductSources`, in the test or in a module
 * it imports, directly or through others. The unit preload fails a test that lists a repository
 * path its globs do not cover (repository-listing-guard.ts). `sources` holds the unit tests and the
 * modules they may import.
 */
export function scannerTestsFor(changed: readonly string[], sources: ReadonlyMap<string, string>): string[] {
  if (changed.length === 0) return [];
  const changedRoots = changed.map(productSourceRoot).filter((root) => root !== undefined);
  const affected = new Set<string>();
  for (const [file, text] of sources) {
    const globs = declaredGlobs(text).map((pattern) => new Bun.Glob(pattern));
    const roots = productRootsOf(file, text);
    if (
      changedRoots.some((root) => roots.has(root)) ||
      globs.some((glob) => changed.some((path) => glob.match(path)))
    )
      affected.add(file);
  }
  if (affected.size === 0) return [];
  // A file that imports a scanner, directly or through other modules, inherits its inputs.
  const importers = new Map<string, string[]>();
  for (const [file, text] of sources)
    for (const path of importedFiles(file, text)) {
      const known = importers.get(path);
      if (known) known.push(file);
      else importers.set(path, [file]);
    }
  // A Set visits what it gains while it is iterated.
  const reached = new Set(affected);
  for (const file of reached) for (const importer of importers.get(file) ?? []) reached.add(importer);
  return [...reached].filter((file) => TEST.test(file));
}
