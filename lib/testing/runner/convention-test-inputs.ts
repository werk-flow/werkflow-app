import ts from 'typescript';
import { resolveSpecifier } from '../../conventions/action-prechecks-scan';
import { PRODUCT_ROOTS, productSourceRoot } from '../../conventions/product-sources';
import { listsRepositoryFiles } from './repository-walks';

const DIRECTORY = 'lib/conventions';
const EXTENSIONS = ['.ts', '.tsx', '.mjs', '/index.ts', '/index.tsx', '/index.mjs'];
const SOURCE = /\.(?:ts|tsx|mjs)$/;
const TEST = /\.test\.(?:ts|tsx|mjs)$/;
/** A unit test `check:changed` can select. */
export const UNIT_TEST = /^(?:lib|apps\/mobile\/src)\/.+\.test\.(?:ts|tsx|mjs)$/;
/** A call to one of these lists files by a pattern. */
const TREE_READER = /^(?:glob(?:Sync)?|scanSync)$/;
const LISTER = /readdir|opendir|ls-files|trackedFiles/;
/** Text any file that walks the tree or imports a scanner helper contains; the rest need no parse. */
const MAY_SCAN =
  /readdir|opendir|ls-files|trackedFiles|Glob\b|\bglob(?:Sync)?\b|scanSync|listProductSources|conventions\/|check:changed scans/;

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

/** The names a file can construct a Bun glob through: `Glob` imports and `Bun`-like namespaces. */
function globConstructors(source: ts.SourceFile): { constructors: Set<string>; namespaces: Set<string> } {
  const constructors = new Set<string>();
  const namespaces = new Set(['Bun']);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== 'bun') continue;
    const clause = statement.importClause;
    if (clause?.name) namespaces.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) {
      namespaces.add(bindings.name.text);
      continue;
    }
    for (const binding of bindings.elements)
      if ((binding.propertyName ?? binding.name).text === 'Glob') constructors.add(binding.name.text);
  }
  return { constructors, namespaces };
}

/** A glob passed around may enumerate files. An immediate match only checks a supplied path. */
function createsScannerGlob(
  node: ts.NewExpression,
  { constructors, namespaces }: ReturnType<typeof globConstructors>,
): boolean {
  const { expression, parent } = node;
  const isGlob =
    (ts.isIdentifier(expression) && constructors.has(expression.text)) ||
    (ts.isPropertyAccessExpression(expression) &&
      ts.isIdentifier(expression.expression) &&
      namespaces.has(expression.expression.text) &&
      expression.name.text === 'Glob');
  return isGlob && !(ts.isPropertyAccessExpression(parent) && parent.name.text === 'match');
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
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const imported = globConstructors(source);
  let walksTree = false;
  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node) && node.text === 'listProductSources')
      for (const root of productRootsAt(node)) roots.add(root);
    if (ts.isCallExpression(node)) {
      const { expression } = node;
      const name = ts.isPropertyAccessExpression(expression) ? expression.name : expression;
      if (ts.isIdentifier(name) && TREE_READER.test(name.text)) walksTree = true;
    }
    if (ts.isNewExpression(node) && createsScannerGlob(node, imported)) walksTree = true;
    ts.forEachChild(node, visit);
  }
  if (file !== `${DIRECTORY}/product-sources.ts`) {
    visit(source);
    if (!walksTree && globs.length === 0 && LISTER.test(text)) walksTree = listsRepositoryFiles(source);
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

/**
 * The unit tests that scan a changed file: by a `// check:changed scans <globs>` declaration, or by
 * the product roots they pass to `listProductSources`, in the test or a lib/conventions helper it
 * imports. Throws for a test or helper that walks repository files without declaring them.
 */
export function scannerTestsFor(changed: readonly string[], sources: ReadonlyMap<string, string>): string[] {
  if (changed.length === 0) return [];
  const scans = new Map<string, Scan>();
  for (const [file, source] of sources)
    if (file.startsWith(`${DIRECTORY}/`) || (UNIT_TEST.test(file) && MAY_SCAN.test(source)))
      scans.set(file, scanOf(file, source));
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
