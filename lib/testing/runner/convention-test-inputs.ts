import ts from 'typescript';
import { resolveSpecifier } from '../../conventions/action-prechecks-scan';
import { PRODUCT_ROOTS, productSourceRoot } from '../../conventions/product-sources';
import {
  NAMES_LISTER,
  NO_LISTING,
  repositoryListing,
  type ImportedListing,
  type Listing,
} from './repository-walks';

const DIRECTORY = 'lib/conventions';
const EXTENSIONS = ['.ts', '.tsx', '.mjs', '/index.ts', '/index.tsx', '/index.mjs'];
const SOURCE = /\.(?:ts|tsx|mjs)$/;
const TEST = /\.test\.(?:ts|tsx|mjs)$/;
/** A unit test `check:changed` can select. */
export const UNIT_TEST = /^(?:lib|apps\/mobile\/src)\/.+\.test\.(?:ts|tsx|mjs)$/;
/** A call to one of these lists files by a pattern. */
const TREE_READER = /^(?:glob(?:Sync)?|scanSync)$/;
/** Text any file that scans the tree or imports a scanner helper contains, besides calls to listers. */
const MAY_SCAN =
  /readdir|opendir|ls-files|ls-tree|\bgrep\b|Glob\b|\bglob(?:Sync)?\b|scanSync|listProductSources|conventions\/|check:changed scans/;
const DECLARATION = /^\/\/ check:changed scans (.+)$/gm;
const DECLARES = /^\/\/ check:changed scans /m;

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

function listsForImporters(listing: Listing): boolean {
  return listing.module || listing.functions.size > 0 || listing.parameters.size > 0;
}

/**
 * A module specifier after `from`, `import` or `require(`. Text that only looks like one, in a string
 * or a comment, adds an import, which selects more, never less; and it reads far faster than a parse.
 */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"\n]+)['"]/g;

/** The repository files an import of `file` can name. */
function importedFiles(file: string, text: string): string[] {
  return [...text.matchAll(SPECIFIER)].flatMap(([, specifier]) => {
    const path = specifier === undefined ? undefined : resolveSpecifier(file, specifier);
    if (!path?.startsWith('lib/')) return [];
    return SOURCE.test(path) ? [path] : EXTENSIONS.map((extension) => path + extension);
  });
}

type SourceIndex = {
  parsed: (file: string, text: string) => ts.SourceFile;
  importsOf: (file: string, text: string) => string[];
  /** The listing of a lib module for its importers. */
  listingOf: (file: string) => Listing;
  importedListing: (file: string) => ImportedListing;
};

/**
 * The parses, imports and listings of the files in `sources`, each made once. A module that
 * declares its inputs lists nothing for its importers, who inherit its declaration; so does the
 * product source walker, whose callers are selected by the roots they pass. A module in an import
 * cycle sees the modules still being read as listing nothing.
 */
function indexOf(sources: ReadonlyMap<string, string>): SourceIndex {
  const parses = new Map<string, ts.SourceFile>();
  const imports = new Map<string, string[]>();
  const listings = new Map<string, Listing>();
  const parsed = (file: string, text: string): ts.SourceFile => {
    const known = parses.get(file) ?? ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    parses.set(file, known);
    return known;
  };
  const importsOf = (file: string, text: string): string[] => {
    const known = imports.get(file) ?? importedFiles(file, text);
    imports.set(file, known);
    return known;
  };
  const listingOf = (file: string): Listing => {
    const known = listings.get(file);
    if (known) return known;
    listings.set(file, NO_LISTING);
    const text = sources.get(file);
    if (text === undefined || file === `${DIRECTORY}/product-sources.ts` || DECLARES.test(text))
      return NO_LISTING;
    if (!NAMES_LISTER.test(text) && !importsOf(file, text).some((path) => listsForImporters(listingOf(path))))
      return NO_LISTING;
    const listing = repositoryListing(parsed(file, text), importedListing(file));
    listings.set(file, listing);
    return listing;
  };
  const importedListing =
    (file: string): ImportedListing =>
    (specifier) => {
      const path = resolveSpecifier(file, specifier);
      if (!path) return NO_LISTING;
      const candidates = SOURCE.test(path) ? [path] : EXTENSIONS.map((extension) => path + extension);
      return candidates.map(listingOf).find(listsForImporters) ?? NO_LISTING;
    };
  return { parsed, importsOf, listingOf, importedListing };
}

function scanOf(file: string, text: string, index: SourceIndex): Scan {
  const globs = [...text.matchAll(DECLARATION)].flatMap((match) =>
    (match[1] ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((pattern) => new Bun.Glob(pattern)),
  );
  const roots = new Set<string>();
  const source = index.parsed(file, text);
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
    if (!walksTree && globs.length === 0)
      walksTree = repositoryListing(source, index.importedListing(file)).repository;
    if (walksTree && globs.length === 0)
      throw new Error(
        `${file} walks repository files. Declare its inputs with // check:changed scans <globs>.`,
      );
  }

  return { roots, globs, imports: index.importsOf(file, text) };
}

/**
 * The unit tests that scan a changed file: by a `// check:changed scans <globs>` declaration, or by
 * the product roots they pass to `listProductSources`, in the test or a lib helper it imports.
 * Throws for a unit test or lib/conventions helper that walks repository files without declaring
 * them. `sources` holds the unit tests and the lib modules they may import.
 */
export function scannerTestsFor(changed: readonly string[], sources: ReadonlyMap<string, string>): string[] {
  if (changed.length === 0) return [];
  const index = indexOf(sources);
  const callsLister = (file: string, source: string): boolean =>
    index.importsOf(file, source).some((path) => listsForImporters(index.listingOf(path)));
  const scans = new Map<string, Scan>();
  for (const [file, source] of sources)
    if (
      file.startsWith(`${DIRECTORY}/`) ||
      DECLARES.test(source) ||
      (UNIT_TEST.test(file) && (MAY_SCAN.test(source) || callsLister(file, source)))
    )
      scans.set(file, scanOf(file, source, index));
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
