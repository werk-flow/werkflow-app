import ts from 'typescript';
import {
  DIRECTORY_READERS,
  PathOrigins,
  REPOSITORY,
  UNKNOWN,
  calleeName,
  dynamicImport,
  exportsOf,
  hasModifier,
  nameText,
  namedFunction,
  union,
  unwrapped,
  type ImportedName,
  type Origins,
} from './path-origins';

/**
 * What a file lists. `repository`: whether any of its code may list repository files. For an
 * importer: `module`, whether loading it does; `functions`, the exported functions that do when
 * called; and `parameters`, for each exported function, the arguments it lists: an index, then the
 * property path in that argument, such as `0` or `0.repositoryRoot`. Only a path the file proves to
 * be the repository's reaches an importer.
 */
export type Listing = {
  repository: boolean;
  module: boolean;
  functions: ReadonlySet<string>;
  parameters: ReadonlyMap<string, ReadonlySet<string>>;
};
export const NO_LISTING: Listing = {
  repository: false,
  module: false,
  functions: new Set(),
  parameters: new Map(),
};
/** The listing of the module an import specifier names, as seen from the importing file. */
export type ImportedListing = (specifier: string) => Listing;

/** Text a file that lists files on its own contains; a file without it lists only through imports. */
export const NAMES_LISTER = /readdir|opendir|ls-files|ls-tree|\bgrep\b/;
/** Git subcommands that list repository files. */
const GIT_LISTINGS = new Set(['ls-files', 'ls-tree', 'grep']);
/** A whole git listing command, also after options such as `--no-pager` or `-C <folder>`. */
const GIT_COMMAND = /\bgit(?:\s+-[^\s'"`]+(?:\s+[^-\s'"`][^\s'"`]*)?)*\s+(?:ls-files|ls-tree|grep)\b/;
/** A `-C <folder>` option, which names the folder git reads, whatever the working directory. */
const GIT_FOLDER_OPTION = /(?:^|[\s'"`])-C(?:[\s'"`]|$)/;
/** Calls that start a process, in the working directory their `cwd` option names. */
const LAUNCHERS = new Set(['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync']);

type GitListing = 'command' | 'subcommand';
/** The call a string is an argument of, or the tagged template it is part of. */
type Holder = ts.CallExpression | ts.TaggedTemplateExpression;

function holderOf(node: ts.Node): Holder | undefined {
  let current = node.parent;
  while (
    ts.isArrayLiteralExpression(current) ||
    ts.isTemplateExpression(current) ||
    ts.isTemplateSpan(current) ||
    ts.isParenthesizedExpression(current) ||
    ts.isSpreadElement(current)
  )
    current = current.parent;
  return ts.isCallExpression(current) || ts.isTaggedTemplateExpression(current) ? current : undefined;
}

/**
 * Whether `node` is a string that runs or names a git listing: a whole `git ls-files` command, or
 * the `ls-files`, `ls-tree` or `grep` subcommand of an argument list. `grep` alone is a git listing
 * only beside a `git` (a literal, or a name such as `GIT`), handed to a call named for git, or first
 * in an argument list of a file that names `'git'`.
 */
function gitListing(node: ts.Node): GitListing | undefined {
  if (
    !(
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    )
  )
    return undefined;
  if (GIT_COMMAND.test(node.text)) return 'command';
  if (!GIT_LISTINGS.has(node.text)) return undefined;
  if (node.text !== 'grep') return 'subcommand';
  const siblings = [node.parent, node.parent.parent].flatMap((holder) =>
    ts.isArrayLiteralExpression(holder)
      ? [...holder.elements]
      : ts.isCallExpression(holder)
        ? [...holder.arguments]
        : [],
  );
  const holder = holderOf(node);
  // An argument list built away from its call, as `const args = ['grep', …]`, in a file that runs git.
  const leadsArguments = ts.isArrayLiteralExpression(node.parent) && node.parent.elements[0] === node;
  const namesGit =
    (leadsArguments && /['"`]git['"`]/.test(node.getSourceFile().text)) ||
    siblings.some(
      (sibling) =>
        (ts.isStringLiteralLike(sibling) && sibling.text === 'git') ||
        (ts.isIdentifier(sibling) && /git/i.test(sibling.text)),
    ) ||
    (holder !== undefined && ts.isCallExpression(holder) && /git/i.test(calleeName(holder.expression) ?? ''));
  return namesGit ? 'subcommand' : undefined;
}

function isLauncher(call: ts.CallExpression, origins: PathOrigins): boolean {
  const name = origins.boundName(call.expression);
  return name !== undefined && LAUNCHERS.has(name);
}

/** The folder a process launcher runs in: its `cwd` option, inline or in a constant, or the repository. */
function launcherFolder(call: ts.CallExpression, origins: PathOrigins): Origins {
  const options = call.arguments.flatMap((argument) => {
    const object = origins.objectHeldBy(argument);
    return object?.properties.some(
      (property) => property.name !== undefined && nameText(property.name) === 'cwd',
    )
      ? [object]
      : [];
  });
  return options.length > 0
    ? union(...options.map((option) => origins.property(option, ['cwd'])))
    : REPOSITORY;
}

function launchersIn(fn: ts.FunctionLikeDeclaration, origins: PathOrigins): ts.CallExpression[] {
  const launchers: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isLauncher(node, origins)) launchers.push(node);
    ts.forEachChild(node, visit);
  };
  if (fn.body) visit(fn.body);
  return launchers;
}

/** The folder a Bun shell command runs in: `` $`…`.cwd(folder) ``, or the repository. */
function shellFolder(template: ts.TaggedTemplateExpression, origins: PathOrigins): Origins | undefined {
  const { tag, parent } = template;
  const shell =
    (ts.isIdentifier(tag) && tag.text === '$') ||
    (ts.isPropertyAccessExpression(tag) && tag.name.text === '$');
  if (!shell) return undefined;
  const call = parent.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name.text === 'cwd' && ts.isCallExpression(call)) {
    const [folder] = call.arguments;
    return folder ? origins.of(folder) : UNKNOWN;
  }
  return REPOSITORY;
}

/**
 * The folder a git listing reads, or undefined when nothing runs it. A process launcher runs it in
 * its `cwd` option, or the repository, and so does the Bun shell; a function the file declares, where
 * the launchers in its body run; any other wrapper, such as `git(folder, ['ls-files'])`, in the
 * folder its first argument names. A whole command runs only through a launcher, the shell or such a
 * function: elsewhere it is a message or a fixture, as every listing in the repository passes an
 * argument list. A subcommand built outside a call, and `git -C <folder>`, the file cannot follow.
 */
function gitOrigins(literal: ts.Node, kind: GitListing, origins: PathOrigins): Origins | undefined {
  const holder = holderOf(literal);
  if (!holder) return kind === 'command' ? undefined : UNKNOWN;
  if (ts.isTaggedTemplateExpression(holder)) {
    if (origins.testRunner(holder.tag)) return undefined;
    const folder = shellFolder(holder, origins);
    if (folder && GIT_FOLDER_OPTION.test(holder.template.getText())) return UNKNOWN;
    return folder ?? (kind === 'command' ? undefined : UNKNOWN);
  }
  if (origins.testRunner(holder.expression)) return undefined;
  if (GIT_FOLDER_OPTION.test(holder.getText())) return UNKNOWN;
  if (isLauncher(holder, origins)) return launcherFolder(holder, origins);
  const local = origins.localFunctions(holder.expression);
  if (local.length > 0 || kind === 'command') {
    // A function the file declares runs nothing without a launcher in its body.
    const launchers = local.flatMap((fn) => launchersIn(fn, origins));
    return launchers.length > 0
      ? union(...launchers.map((launcher) => launcherFolder(launcher, origins)))
      : undefined;
  }
  const [first] = holder.arguments;
  const holdsListing = first !== undefined && first.pos <= literal.pos && literal.end <= first.end;
  return first && !holdsListing && !ts.isSpreadElement(first) ? origins.of(first) : UNKNOWN;
}

/**
 * The names a file may name a directory reader or an imported lister by, found without resolving
 * names, which is slow. `readers`: whether the file names a reader or a git listing; `imports`:
 * whether it imports or re-exports a module that lists; `aliases`: names bound to a reader under
 * another name; `listers`: names imported from a module that lists.
 */
type CallNames = {
  readers: boolean;
  imports: boolean;
  aliases: ReadonlySet<string>;
  listers: ReadonlySet<string>;
};

/** The names a declaration binds, also those an object pattern destructures. */
function boundNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return ts.isObjectBindingPattern(name) ? name.elements.flatMap((element) => boundNames(element.name)) : [];
}

function identifiersIn(node: ts.Node): Set<string> {
  const names = new Set<string>();
  const visit = (child: ts.Node): void => {
    if (ts.isIdentifier(child)) names.add(child.text);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return names;
}

function callNamesOf(source: ts.SourceFile, imported: ImportedListing): CallNames {
  const readers = NAMES_LISTER.test(source.text);
  const listers = new Set<string>();
  let imports = false;
  const lists = (specifier: string): boolean => imported(specifier) !== NO_LISTING;
  for (const statement of source.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    )
      imports ||= lists(statement.moduleSpecifier.text);
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (!lists(statement.moduleSpecifier.text)) continue;
    imports = true;
    const clause = statement.importClause;
    if (clause?.name) listers.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) listers.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings))
      for (const element of bindings.elements) listers.add(element.name.text);
  }
  const bound: { name: string; target: string | undefined }[] = [];
  // Constants that may hold an imported lister: `const list = walk`, `const options = { walk }`.
  const holders: { names: string[]; mentions: Set<string> }[] = [];
  const collect = (node: ts.Node): void => {
    if ((ts.isImportSpecifier(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) {
      const target = node.propertyName ?? node.name;
      bound.push({ name: node.name.text, target: ts.isIdentifier(target) ? target.text : undefined });
    }
    if (ts.isVariableDeclaration(node) && node.initializer) {
      // `const { routes } = await import('./helper')` binds an imported lister too.
      const specifier = dynamicImport(node.initializer);
      if (specifier !== undefined && lists(specifier)) {
        imports = true;
        const names = ts.isObjectBindingPattern(node.name)
          ? node.name.elements.map((element) => element.name)
          : [node.name];
        for (const name of names) if (ts.isIdentifier(name)) listers.add(name.text);
      }
      const initializer = unwrapped(node.initializer);
      const target =
        ts.isCallExpression(initializer) && calleeName(initializer.expression) === 'promisify'
          ? initializer.arguments[0]
          : initializer;
      if (ts.isIdentifier(node.name))
        bound.push({ name: node.name.text, target: target && calleeName(target) });
      if (!ts.isArrowFunction(initializer) && !ts.isFunctionExpression(initializer))
        holders.push({ names: boundNames(node.name), mentions: identifiersIn(initializer) });
    }
    ts.forEachChild(node, collect);
  };
  if (readers || imports || source.text.includes('import(')) collect(source);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { names, mentions } of holders)
      if ([...mentions].some((name) => listers.has(name)))
        for (const name of names)
          if (!listers.has(name)) {
            listers.add(name);
            grew = true;
          }
  }
  const aliases = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const { name, target } of bound)
      if (
        !aliases.has(name) &&
        target !== undefined &&
        target !== name &&
        (DIRECTORY_READERS.has(target) || aliases.has(target))
      ) {
        aliases.add(name);
        grew = true;
      }
  }
  return { readers, imports, aliases, listers };
}

/** The reads an imported lister makes, given what each folder argument it lists holds, if anything. */
function listerReads(
  node: ts.Expression,
  argument: (index: number, path: readonly string[]) => Origins | undefined,
  origins: PathOrigins,
  imported: ImportedListing,
  names: CallNames,
): Origins[] {
  const root = ts.isPropertyAccessExpression(node) ? node.expression : node;
  if (!ts.isIdentifier(root) || !names.listers.has(root.text)) return [];
  const callee = origins.importedCallee(node);
  if (!callee) return [];
  const listing = imported(callee.specifier);
  const reads: Origins[] = listing.functions.has(callee.name) ? [REPOSITORY] : [];
  for (const selector of listing.parameters.get(callee.name) ?? []) {
    const [index, ...path] = selector.split('.');
    const read = argument(Number(index), path);
    if (read) reads.push(read);
  }
  return reads;
}

/** The name of the directory reader `node` names, if any. */
function readerOf(node: ts.Expression, origins: PathOrigins, names: CallNames): string | undefined {
  if (!names.readers) return undefined;
  const name =
    ts.isIdentifier(node) && names.aliases.has(node.text) ? origins.boundName(node) : calleeName(node);
  return name !== undefined && DIRECTORY_READERS.has(name) ? name : undefined;
}

/** The reads a call makes: a directory read lists its first argument, an imported lister what its listing says. */
function callReads(
  call: ts.CallExpression,
  origins: PathOrigins,
  imported: ImportedListing,
  names: CallNames,
): Origins[] {
  const [first] = call.arguments;
  if (readerOf(call.expression, origins, names)) return first ? [origins.of(first)] : [];
  return listerReads(
    call.expression,
    (index, path) => {
      const argument = call.arguments[index];
      return argument && !ts.isSpreadElement(argument) ? origins.of(argument, path) : UNKNOWN;
    },
    origins,
    imported,
    names,
  );
}

/** Whether `node` hands a function on as a value: an argument, an initializer, an element or a return. */
function heldAsValue(node: ts.Expression): boolean {
  const { parent } = node;
  return (
    ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression !== node) ||
    (ts.isVariableDeclaration(parent) && parent.initializer === node) ||
    (ts.isPropertyAssignment(parent) && parent.initializer === node) ||
    ts.isArrayLiteralExpression(parent) ||
    ts.isReturnStatement(parent)
  );
}

/**
 * The reads of a reader or a lister handed on as a value, as in `folders.map(readdirSync)` or
 * `const list = walk`: a reader an array method hands its elements lists them; any other use the
 * file cannot follow. A lister's calls through a constant or an object are judged as its own.
 */
function valueReads(
  node: ts.Expression,
  origins: PathOrigins,
  imported: ImportedListing,
  names: CallNames,
): Origins[] {
  if (!heldAsValue(node)) return [];
  if (readerOf(node, origins, names)) {
    const { parent } = node;
    // A constant holding a reader is an alias, whose calls are reads of their own.
    if (ts.isVariableDeclaration(parent)) return [];
    return [
      ts.isCallExpression(parent) && parent.arguments[0] === node ? origins.callback(parent, 0) : UNKNOWN,
    ];
  }
  // A lister's folder arguments are judged where it is called: an array method hands it its
  // elements, while one held in an object or a constant is called with folders the file passes later.
  const { parent } = node;
  const handed = ts.isCallExpression(parent) && parent.arguments[0] === node ? parent : undefined;
  return listerReads(
    node,
    (index, path) => (handed && index === 0 ? origins.callback(handed, 0, path) : undefined),
    origins,
    imported,
    names,
  );
}

/** The top-level function that holds `node`, or undefined for code that runs when the module loads. */
function ownerOf(node: ts.Node): string | undefined {
  let current = node;
  while (!ts.isSourceFile(current.parent)) current = current.parent;
  if (ts.isFunctionDeclaration(current)) return current.name?.text;
  if (!ts.isVariableStatement(current)) return undefined;
  const holder = current.declarationList.declarations.find(
    (declaration) => node.pos >= declaration.pos && node.end <= declaration.end,
  );
  return holder && namedFunction(holder) && ts.isIdentifier(holder.name) ? holder.name.text : undefined;
}

/** The caller that stands for code that runs when the module loads; no function has this name. */
const LOAD = '';

/**
 * For each top-level function, the top-level functions it names, so it may call them; under `LOAD`,
 * those that code running when the module loads calls or hands to a call.
 */
function localCalls(source: ts.SourceFile): Map<string, Set<string>> {
  const functions = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) functions.add(statement.name.text);
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (namedFunction(declaration) && ts.isIdentifier(declaration.name))
          functions.add(declaration.name.text);
  }
  const calls = new Map<string, Set<string>>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && functions.has(node.text)) {
      const owner = ownerOf(node);
      const called = ts.isCallExpression(node.parent) || ts.isNewExpression(node.parent);
      const caller = owner ?? (called ? LOAD : undefined);
      if (caller !== undefined && caller !== node.text)
        calls.set(caller, new Set([...(calls.get(caller) ?? []), node.text]));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

/** Whether a function, or `LOAD`, reaches one of `owners` through the file's own calls. */
function reaching(source: ts.SourceFile, owners: ReadonlySet<string>): (start: string) => boolean {
  const calls = localCalls(source);
  const reaches = (start: string): boolean => {
    const seen = new Set<string>();
    const pending = [start];
    for (const name of pending) {
      if (owners.has(name)) return true;
      if (seen.has(name)) continue;
      seen.add(name);
      pending.push(...(calls.get(name) ?? []));
    }
    return false;
  };
  return reaches;
}

/** The imported functions the file exports under its own names, as `export { routes }` or `export default routes`. */
function exportedImports(source: ts.SourceFile, origins: PathOrigins): [ImportedName, string][] {
  const exported: [ImportedName | undefined, string][] = [];
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause)
      if (ts.isNamedExports(statement.exportClause))
        for (const element of statement.exportClause.elements)
          exported.push([origins.exportedImport(element), element.name.text]);
    if (ts.isExportAssignment(statement))
      exported.push([origins.importedCallee(statement.expression), 'default']);
    if (ts.isVariableStatement(statement) && hasModifier(statement, ts.SyntaxKind.ExportKeyword))
      for (const { name, initializer } of statement.declarationList.declarations)
        if (initializer && ts.isIdentifier(name))
          exported.push([origins.importedCallee(initializer), name.text]);
  }
  return exported.flatMap(([name, as]) => (name ? [[name, as]] : []));
}

/**
 * What the file passes on from listing modules: `export { routes } from './helper'`, `export *`, or
 * an imported function it exports under its own name.
 */
function reExports(source: ts.SourceFile, imported: ImportedListing, origins: PathOrigins): Listing {
  let loads = false;
  const functions = new Set<string>();
  const parameters = new Map<string, Set<string>>();
  const passOn = (listing: Listing, original: string, exported: string): void => {
    if (listing.functions.has(original)) functions.add(exported);
    const selectors = listing.parameters.get(original);
    if (selectors) parameters.set(exported, new Set([...(parameters.get(exported) ?? []), ...selectors]));
  };
  for (const [{ specifier, name }, exported] of exportedImports(source, origins))
    passOn(imported(specifier), name, exported);
  for (const statement of source.statements) {
    if (
      !ts.isExportDeclaration(statement) ||
      !statement.moduleSpecifier ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    )
      continue;
    const listing = imported(statement.moduleSpecifier.text);
    loads ||= listing.module;
    const clause = statement.exportClause;
    const names: [string, string][] =
      clause && ts.isNamedExports(clause)
        ? clause.elements.map((element) => [(element.propertyName ?? element.name).text, element.name.text])
        : [...new Set([...listing.functions, ...listing.parameters.keys()])].map((name) => [name, name]);
    for (const [original, exported] of names) passOn(listing, original, exported);
  }
  return { repository: false, module: loads, functions, parameters };
}

/**
 * What a file lists: it reads a directory (`readdir`, `opendir`, sync or promise), runs a git
 * listing (`ls-files`, `ls-tree`, `grep`), or calls, re-exports or hands on an imported function
 * whose listing says it lists, on a path that may lie in the repository. A path is outside only when
 * every value that can reach it is a folder the file created (`mkdtemp`, `tmpdir()`,
 * `temporaryDirectory`), an absolute literal or a folder .gitignore ignores. The file is followed
 * through its constants, assignments, object properties, function parameters (by their call sites)
 * and return values. An exported function's parameter is left to its caller. Anything else counts for
 * the file itself, so a doubtful case asks for a declaration, but reaches an importer only when the
 * file proves the path is the repository's.
 */
export function repositoryListing(source: ts.SourceFile, imported: ImportedListing): Listing {
  const names = callNamesOf(source, imported);
  if (!names.readers && !names.imports) return NO_LISTING;
  const origins = new PathOrigins(source);
  const reads: { node: ts.Node; origins: Origins }[] = [];
  const visit = (node: ts.Node): void => {
    // Loading a module that lists at load time lists, whatever the file calls.
    if (
      ts.isImportDeclaration(node) &&
      !node.importClause?.isTypeOnly &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      imported(node.moduleSpecifier.text).module
    )
      reads.push({ node, origins: REPOSITORY });
    if (ts.isCallExpression(node))
      for (const read of callReads(node, origins, imported, names)) reads.push({ node, origins: read });
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))
      for (const read of valueReads(node, origins, imported, names)) reads.push({ node, origins: read });
    const kind = gitListing(node);
    const folder = kind ? gitOrigins(node, kind, origins) : undefined;
    if (folder) reads.push({ node, origins: folder });
    ts.forEachChild(node, visit);
  };
  visit(source);
  const passed = reExports(source, imported, origins);
  const parameters = new Map<string, Set<string>>(
    [...passed.parameters].map(([fn, selectors]) => [fn, new Set(selectors)]),
  );
  for (const origin of reads.flatMap((read) => [...read.origins])) {
    const [kind, fn, argument] = origin.split(':');
    if (kind !== 'parameter' || fn === undefined || argument === undefined) continue;
    parameters.set(fn, new Set([...(parameters.get(fn) ?? []), argument]));
  }
  const owners = reads.filter((read) => read.origins.has('repository')).map((read) => ownerOf(read.node));
  const reaches = reaching(source, new Set(owners.filter((owner) => owner !== undefined)));
  return {
    // A read no value the file follows reaches, as one a destructuring assignment sets, may list anything.
    repository: reads.some(
      (read) => read.origins.size === 0 || read.origins.has('repository') || read.origins.has('unknown'),
    ),
    module: passed.module || owners.includes(undefined) || reaches(LOAD),
    functions: new Set([
      ...passed.functions,
      ...[...exportsOf(source)].flatMap(([local, exported]) => (reaches(local) ? exported : [])),
    ]),
    parameters,
  };
}
