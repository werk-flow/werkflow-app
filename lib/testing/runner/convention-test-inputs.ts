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
/** The files `bun run test:unit` runs (scripts/run-unit-tests.ts). */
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
    const path = specifier === undefined ? null : resolveSpecifier(file, specifier);
    if (path === null) return [];
    return SOURCE.test(path) ? [path] : EXTENSIONS.map((extension) => path + extension);
  });
}

/** Whether two listings of one module, the later read with more of its cycle known, agree. */
function sameListing(first: Listing, second: Listing): boolean {
  const selectors = (listing: Listing): number =>
    [...listing.parameters.values()].reduce((total, set) => total + set.size, 0);
  return (
    first.repository === second.repository &&
    first.module === second.module &&
    first.functions.size === second.functions.size &&
    selectors(first) === selectors(second)
  );
}

type SourceIndex = {
  parsed: (file: string, text: string) => ts.SourceFile;
  importsOf: (file: string, text: string) => string[];
  /** The listing of a module for its importers. */
  listingOf: (file: string) => Listing;
  importedListing: (file: string) => ImportedListing;
};

/**
 * The parses, imports and listings of the files in `sources`, each made once. A module that
 * declares its inputs lists nothing for its importers, who inherit its declaration; so does the
 * product source walker, whose callers are selected by the roots they pass.
 */
function indexOf(sources: ReadonlyMap<string, string>): SourceIndex {
  const parses = new Map<string, ts.SourceFile>();
  const imports = new Map<string, string[]>();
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
  const listingFrom = (file: string): Listing => {
    const text = sources.get(file);
    if (text === undefined || file === `${DIRECTORY}/product-sources.ts` || DECLARES.test(text))
      return NO_LISTING;
    if (!NAMES_LISTER.test(text) && !importsOf(file, text).some((path) => listsForImporters(listingOf(path))))
      return NO_LISTING;
    return repositoryListing(parsed(file, text), importedListing(file));
  };
  // An import cycle: a module still being read answers its listing so far. A listing that consulted
  // an older open module is partial: it stays unsettled, and the next read starts from it. The oldest
  // module of a cycle rereads until a whole pass grows no listing in it.
  const settled = new Map<string, Listing>();
  const partial = new Map<string, Listing>();
  const reading: string[] = [];
  let oldest = Infinity;
  let grew = false;
  const listingOf = (file: string): Listing => {
    const known = settled.get(file);
    if (known) return known;
    const at = reading.indexOf(file);
    if (at >= 0) {
      oldest = Math.min(oldest, at);
      return partial.get(file) ?? NO_LISTING;
    }
    const depth = reading.push(file) - 1;
    const outer = { oldest, grew };
    let listing = partial.get(file) ?? NO_LISTING;
    let grown = false;
    for (let stable = false; !stable; ) {
      partial.set(file, listing);
      oldest = Infinity;
      grew = false;
      const next = listingFrom(file);
      const pass = grew || !sameListing(next, listing);
      grown ||= pass;
      listing = next;
      stable = oldest !== depth || !pass;
    }
    reading.pop();
    if (oldest >= depth) {
      settled.set(file, listing);
      partial.delete(file);
    } else partial.set(file, listing);
    oldest = Math.min(outer.oldest, oldest);
    grew = outer.grew || grown;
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

  return { roots, globs };
}

/**
 * The unit tests that scan a changed file: by a `// check:changed scans <globs>` declaration, or by
 * the product roots they pass to `listProductSources`, in the test or a module it imports, directly
 * or through others. Throws for a unit test or lib/conventions helper that walks repository files
 * without declaring them. `sources` holds the unit tests and the modules they may import.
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
  // A file that imports a scanner, directly or through other modules, inherits its inputs.
  const importers = new Map<string, string[]>();
  for (const [file, source] of sources)
    for (const path of index.importsOf(file, source)) {
      const known = importers.get(path);
      if (known) known.push(file);
      else importers.set(path, [file]);
    }
  // A Set visits what it gains while it is iterated.
  const reached = new Set(affected);
  for (const file of reached) for (const importer of importers.get(file) ?? []) reached.add(importer);
  return [...reached].filter((file) => TEST.test(file));
}
