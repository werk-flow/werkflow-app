import ts from 'typescript';

/**
 * Where a path can point: into the repository (a relative literal, which resolves against the
 * working directory, the repository root; `import.meta`, `__dirname`, `process.cwd()` or a
 * `repositoryRoot`), outside it (a folder the file created, or an absolute literal), into a
 * parameter of an exported function (`parameter:<function>:<argument>`, which its caller decides),
 * or somewhere the file cannot tell.
 */
type Origin = 'repository' | 'outside' | 'unknown' | `parameter:${string}`;
type Origins = ReadonlySet<Origin>;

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

const DIRECTORY_READERS = new Set(['readdir', 'readdirSync', 'opendir', 'opendirSync']);
/** Text a file that lists files on its own contains; a file without it lists only through imports. */
export const NAMES_LISTER = /readdir|opendir|ls-files|ls-tree|\bgrep\b/;
/** Calls that return a folder outside the repository. */
const OUTSIDE_CALLS = new Set(['mkdtemp', 'mkdtempSync', 'tmpdir', 'temporaryDirectory']);
/** Path calls whose later arguments are segments under the first. */
const PATH_CALLS = new Set(['join', 'resolve', 'dirname', 'realpathSync']);
/** Array methods that hand the receiver's elements to their callback. */
const ELEMENT_CALLBACKS = new Set(['every', 'filter', 'find', 'flatMap', 'forEach', 'map', 'some']);
/** Git subcommands that list repository files. */
const GIT_LISTINGS = new Set(['ls-files', 'ls-tree', 'grep']);
const GIT_COMMAND = /\bgit\s+(?:-C\s+\S+\s+)?(?:ls-files|ls-tree|grep)\b/;
/** Calls that start a process, in the working directory their `cwd` option names. */
const LAUNCHERS = new Set(['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync']);
/** A `..` segment climbs out of whatever folder the path starts in. */
const CLIMB = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
/** Folders .gitignore ignores: what lies under them is runtime state, never a tracked file. */
const IGNORED_FOLDERS = new Set(['.agent-logs', 'node_modules', 'test-results']);
/** A name that holds the repository root when the file does not declare it. */
const REPOSITORY_ROOT = 'repositoryRoot';

const NONE: Origins = new Set();
const REPOSITORY: Origins = new Set(['repository']);
const OUTSIDE: Origins = new Set(['outside']);
const UNKNOWN: Origins = new Set(['unknown']);

function union(...sets: Origins[]): Origins {
  return new Set(sets.flatMap((set) => [...set]));
}

function literalOrigins(text: string): Origins {
  return (text.startsWith('/') && !CLIMB.test(text)) || ignored(text) ? OUTSIDE : REPOSITORY;
}

/** Whether a relative path starts in a folder .gitignore ignores, as `.agent-logs/verification` does. */
function ignored(text: string): boolean {
  const [first] = text.split(/[/\\]/).filter((segment) => segment !== '' && segment !== '.');
  return first !== undefined && IGNORED_FOLDERS.has(first);
}

function calleeName(callee: ts.Expression): string | undefined {
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

function nameText(name: ts.PropertyName | ts.BindingName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

function unwrapped(node: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAwaitExpression(node)
  )
    return unwrapped(node.expression);
  return node;
}

function isAssignment(node: ts.Node): node is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  );
}

function isExported(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
  );
}

/** The name of an exported function: a function declaration, or a function an exported constant holds. */
function exportedName(fn: ts.SignatureDeclaration): string | undefined {
  if (ts.isFunctionDeclaration(fn)) return fn.name && isExported(fn) ? fn.name.text : undefined;
  const holder = fn.parent;
  if (!ts.isVariableDeclaration(holder) || !ts.isIdentifier(holder.name)) return undefined;
  return isExported(holder.parent.parent) ? holder.name.text : undefined;
}

/** A checker for one file alone: it resolves the file's own names and leaves imports unresolved. */
function checkerOf(source: ts.SourceFile): ts.TypeChecker {
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, allowJs: true, types: [] };
  const own = (name: string): boolean => name === source.fileName;
  const host: ts.CompilerHost = {
    getSourceFile: (name) => (own(name) ? source : undefined),
    fileExists: own,
    readFile: (name) => (own(name) ? source.text : undefined),
    writeFile: () => undefined,
    getDefaultLibFileName: () => 'lib.d.ts',
    getCurrentDirectory: () => '',
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  };
  return ts.createProgram([source.fileName], options, host).getTypeChecker();
}

/** A function the file declares under a name: a function declaration or a variable holding one. */
function namedFunction(declaration: ts.Declaration): ts.FunctionLikeDeclaration | undefined {
  if (ts.isFunctionDeclaration(declaration)) return declaration;
  if (!ts.isVariableDeclaration(declaration) || !declaration.initializer) return undefined;
  const initializer = unwrapped(declaration.initializer);
  return ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer) ? initializer : undefined;
}

function returnedExpressions(fn: ts.FunctionLikeDeclaration): ts.Expression[] {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const returned: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) returned.push(node.expression);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return returned;
}

type ImportedName = { specifier: string; name: string };

/** The module and export name an imported name comes from: `import { name }` or `import * as module`. */
function importedName(
  declaration: ts.Declaration | undefined,
  member: string | undefined,
): ImportedName | undefined {
  if (declaration && ts.isImportSpecifier(declaration) && member === undefined) {
    const { moduleSpecifier } = declaration.parent.parent.parent;
    const name = (declaration.propertyName ?? declaration.name).text;
    return ts.isStringLiteral(moduleSpecifier) ? { specifier: moduleSpecifier.text, name } : undefined;
  }
  if (declaration && ts.isNamespaceImport(declaration) && member !== undefined) {
    const { moduleSpecifier } = declaration.parent.parent;
    return ts.isStringLiteral(moduleSpecifier)
      ? { specifier: moduleSpecifier.text, name: member }
      : undefined;
  }
  return undefined;
}

/** The origins of path expressions in one file, followed through the file's own names. */
class PathOrigins {
  private resolver: ts.TypeChecker | undefined;
  private index: Map<string, ts.Identifier[]> | undefined;
  private readonly visiting = new Set<ts.Node>();

  constructor(private readonly source: ts.SourceFile) {}

  /** The file's checker, built on first use: most files hold no call it needs to follow. */
  private get checker(): ts.TypeChecker {
    this.resolver ??= checkerOf(this.source);
    return this.resolver;
  }

  /** The file's identifiers by name. */
  private get named(): Map<string, ts.Identifier[]> {
    if (this.index) return this.index;
    const named = new Map<string, ts.Identifier[]>();
    const collect = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) {
        const same = named.get(node.text);
        if (same) same.push(node);
        else named.set(node.text, [node]);
      }
      ts.forEachChild(node, collect);
    };
    collect(this.source);
    this.index = named;
    return named;
  }

  /** The identifiers that resolve to `symbol`. Only same-named ones are resolved, as resolving is slow. */
  private referencesOf(symbol: ts.Symbol): ts.Identifier[] {
    return (this.named.get(symbol.name) ?? []).filter(
      (identifier) =>
        !(ts.isPropertyAccessExpression(identifier.parent) && identifier.parent.name === identifier) &&
        this.checker.getSymbolAtLocation(identifier) === symbol,
    );
  }

  private guarded(node: ts.Node, origins: () => Origins): Origins {
    // A cycle, such as a recursive walk passing its own path on, adds no origin of its own.
    if (this.visiting.has(node)) return NONE;
    this.visiting.add(node);
    try {
      return origins();
    } finally {
      this.visiting.delete(node);
    }
  }

  declarationOf(node: ts.Expression): ts.Declaration | undefined {
    return this.checker.getSymbolAtLocation(node)?.declarations?.[0];
  }

  /** The origins of `node`, or of the property `path` selects in it. */
  of(node: ts.Expression, path: readonly string[] = []): Origins {
    const expression = unwrapped(node);
    if (ts.isStringLiteralLike(expression)) return literalOrigins(expression.text);
    if (ts.isTemplateExpression(expression)) {
      const [span] = expression.templateSpans;
      const texts = [expression.head.text, ...expression.templateSpans.map(({ literal }) => literal.text)];
      const climbs = texts.some((text) => CLIMB.test(text)) ? REPOSITORY : NONE;
      if (expression.head.text || !span) return union(literalOrigins(expression.head.text), climbs);
      return union(this.of(span.expression), climbs);
    }
    if (ts.isMetaProperty(expression)) return REPOSITORY;
    if (ts.isPropertyAccessExpression(expression))
      return this.of(expression.expression, [expression.name.text, ...path]);
    if (ts.isObjectLiteralExpression(expression)) return this.property(expression, path);
    if (ts.isArrayLiteralExpression(expression))
      return union(
        ...expression.elements.map((element) =>
          this.of(ts.isSpreadElement(element) ? element.expression : element, path),
        ),
      );
    if (ts.isCallExpression(expression)) return this.call(expression, path);
    if (ts.isIdentifier(expression)) return this.identifier(expression, path);
    return UNKNOWN;
  }

  private identifier(identifier: ts.Identifier, path: readonly string[]): Origins {
    if (identifier.text === '__dirname') return REPOSITORY;
    const symbol = this.checker.getSymbolAtLocation(identifier);
    const declared = symbol?.declarations?.some((declaration) => !ts.isImportSpecifier(declaration));
    if (identifier.text === REPOSITORY_ROOT && !declared) return REPOSITORY;
    return this.symbol(symbol, path);
  }

  property(object: ts.ObjectLiteralExpression, path: readonly string[]): Origins {
    const [property, ...rest] = path;
    const element = object.properties.find(
      (candidate) => candidate.name !== undefined && nameText(candidate.name) === property,
    );
    if (element && ts.isPropertyAssignment(element)) return this.of(element.initializer, rest);
    if (element && ts.isShorthandPropertyAssignment(element))
      return this.symbol(this.checker.getShorthandAssignmentValueSymbol(element), rest);
    return UNKNOWN;
  }

  private call(call: ts.CallExpression, path: readonly string[]): Origins {
    const { expression: callee, arguments: args } = call;
    const name = calleeName(callee);
    if (name && OUTSIDE_CALLS.has(name)) return OUTSIDE;
    if (ts.isPropertyAccessExpression(callee) && callee.getText() === 'process.cwd') return REPOSITORY;
    const functions = this.localFunctions(callee);
    if (functions.length > 0)
      return union(
        ...functions.map((fn) =>
          this.guarded(fn, () =>
            union(...returnedExpressions(fn).map((returned) => this.of(returned, path))),
          ),
        ),
      );
    // A path call or a directory read lies under its first argument. A method call, such as
    // `root.replace(…)`, lies outside when its receiver does; any other call, such as a helper the
    // file imports, when its first argument does. Otherwise the file cannot tell.
    const [first] = args;
    const climbs = args.some((argument) => ts.isStringLiteralLike(argument) && CLIMB.test(argument.text));
    const under = name !== undefined && (PATH_CALLS.has(name) || DIRECTORY_READERS.has(name));
    const [, segment] = args;
    if (under && segment && this.ignoredSegment(segment)) return OUTSIDE;
    const method = ts.isPropertyAccessExpression(callee) && !under && !this.isModule(callee.expression);
    const base = method
      ? this.of(callee.expression)
      : first && !ts.isSpreadElement(first)
        ? this.of(first)
        : UNKNOWN;
    const derived = union(base, climbs ? REPOSITORY : NONE);
    if (under) return derived;
    return new Set([...derived].map((origin) => (origin === 'repository' ? 'unknown' : origin)));
  }

  /** Whether a path segment, literal or a constant's, starts in a folder .gitignore ignores. */
  private ignoredSegment(segment: ts.Expression): boolean {
    const expression = unwrapped(segment);
    if (ts.isStringLiteralLike(expression)) return ignored(expression.text);
    const declaration = ts.isIdentifier(expression) ? this.declarationOf(expression) : undefined;
    return (
      declaration !== undefined &&
      ts.isVariableDeclaration(declaration) &&
      declaration.initializer !== undefined &&
      ts.isStringLiteralLike(declaration.initializer) &&
      ignored(declaration.initializer.text)
    );
  }

  /** Whether `callee` comes from `bun:test`, as `test.each(…)` and `expect(…).toBe` do. */
  testRunner(callee: ts.Expression): boolean {
    let root = callee;
    while (ts.isPropertyAccessExpression(root) || ts.isCallExpression(root)) root = root.expression;
    const declaration = ts.isIdentifier(root) ? this.declarationOf(root) : undefined;
    if (!declaration || !(ts.isImportSpecifier(declaration) || ts.isNamespaceImport(declaration)))
      return false;
    const { moduleSpecifier } = ts.isImportSpecifier(declaration)
      ? declaration.parent.parent.parent
      : declaration.parent.parent;
    return ts.isStringLiteral(moduleSpecifier) && moduleSpecifier.text === 'bun:test';
  }

  /** The functions the file declares that a call to `callee` may run. */
  localFunctions(callee: ts.Expression): ts.FunctionLikeDeclaration[] {
    const declarations = ts.isIdentifier(callee)
      ? (this.checker.getSymbolAtLocation(callee)?.declarations ?? [])
      : [];
    return declarations.map(namedFunction).filter((fn) => fn !== undefined);
  }

  /** Whether `node` names an imported module or a global, such as `path` in `path.join`. */
  private isModule(node: ts.Expression): boolean {
    if (!ts.isIdentifier(node)) return false;
    const declaration = this.declarationOf(node);
    return (
      !declaration ||
      ts.isImportClause(declaration) ||
      ts.isNamespaceImport(declaration) ||
      ts.isImportSpecifier(declaration)
    );
  }

  private symbol(symbol: ts.Symbol | undefined, path: readonly string[]): Origins {
    const declarations = symbol?.declarations ?? [];
    if (!symbol || declarations.length === 0) return UNKNOWN;
    return union(
      ...declarations.map((declaration) =>
        this.guarded(declaration, () => this.declaration(declaration, path)),
      ),
      ...this.referencesOf(symbol).map((reference) => this.assignedThrough(reference, path)),
    );
  }

  /** What an assignment through `reference` stores at `path`: `folder = …` or `options.folder ||= …`. */
  private assignedThrough(reference: ts.Identifier, path: readonly string[]): Origins {
    let target: ts.Expression = reference;
    const names: string[] = [];
    while (ts.isPropertyAccessExpression(target.parent) && target.parent.expression === target) {
      names.push(target.parent.name.text);
      target = target.parent;
    }
    const { parent } = target;
    if (!isAssignment(parent) || parent.left !== target) return NONE;
    if (names.some((name, index) => path[index] !== name)) return NONE;
    const value = parent.right;
    return this.guarded(value, () => this.of(value, path.slice(names.length)));
  }

  private declaration(declaration: ts.Declaration, path: readonly string[]): Origins {
    if (ts.isBindingElement(declaration)) {
      const pattern = declaration.parent;
      const key = ts.isObjectBindingPattern(pattern)
        ? nameText(declaration.propertyName ?? declaration.name)
        : undefined;
      return this.declaration(pattern.parent, key === undefined ? path : [key, ...path]);
    }
    if (ts.isVariableDeclaration(declaration)) {
      const statement = declaration.parent.parent;
      if (ts.isForOfStatement(statement)) return this.of(statement.expression, path);
      const { initializer } = declaration;
      // An empty string is a placeholder a test assigns its folder to later, not a path.
      if (!initializer || (ts.isStringLiteralLike(initializer) && initializer.text === '')) return NONE;
      return this.of(initializer, path);
    }
    if (ts.isParameter(declaration)) return this.parameter(declaration, path);
    return UNKNOWN;
  }

  private parameter(parameter: ts.ParameterDeclaration, path: readonly string[]): Origins {
    const fn = parameter.parent;
    const index = fn.parameters.indexOf(parameter);
    const holder = fn.parent;
    if (ts.isCallExpression(holder) && holder.arguments.some((argument) => argument === fn))
      return this.callback(holder, index, path);
    const exported = exportedName(fn);
    // An exported function's caller, in another file, decides this parameter.
    const argument = [index, ...path].join('.');
    const caller: Origins = exported ? new Set<Origin>([`parameter:${exported}:${argument}`]) : NONE;
    if (parameter.dotDotDotToken) return union(caller, UNKNOWN);
    // A default applies only where a call leaves the argument out; another file's call, its caller's.
    const defaults = parameter.initializer ? this.of(parameter.initializer, path) : NONE;
    const name = ts.isFunctionDeclaration(fn)
      ? fn.name
      : ts.isVariableDeclaration(holder)
        ? holder.name
        : undefined;
    const symbol = name && ts.isIdentifier(name) ? this.checker.getSymbolAtLocation(name) : undefined;
    const uses = (symbol ? this.referencesOf(symbol) : []).filter((reference) => reference !== name);
    if (uses.length === 0) return union(caller, exported ? NONE : union(defaults, UNKNOWN));
    return union(
      caller,
      ...uses.map((reference) => {
        const { parent } = reference;
        if (!ts.isCallExpression(parent)) return exported ? NONE : UNKNOWN;
        if (parent.expression !== reference) return this.callback(parent, index, path);
        const given = parent.arguments[index];
        if (!given) return defaults;
        return ts.isSpreadElement(given) ? UNKNOWN : this.of(given, path);
      }),
    );
  }

  /** A function handed to an array method receives the receiver's elements as its first parameter. */
  private callback(call: ts.CallExpression, index: number, path: readonly string[]): Origins {
    const callee = call.expression;
    if (index === 0 && ts.isPropertyAccessExpression(callee) && ELEMENT_CALLBACKS.has(callee.name.text))
      return this.of(callee.expression, path);
    return UNKNOWN;
  }

  /** A reader's own name, also when the file imports it or holds it under another. */
  readerName(callee: ts.Expression): string | undefined {
    if (!ts.isIdentifier(callee)) return calleeName(callee);
    const declaration = this.declarationOf(callee);
    if (declaration && ts.isImportSpecifier(declaration))
      return (declaration.propertyName ?? declaration.name).text;
    if (declaration && ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent))
      return nameText(declaration.propertyName ?? declaration.name);
    if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer) {
      const initializer = unwrapped(declaration.initializer);
      if (ts.isPropertyAccessExpression(initializer)) return initializer.name.text;
      if (ts.isIdentifier(initializer) && !this.visiting.has(declaration)) {
        this.visiting.add(declaration);
        try {
          return this.readerName(initializer);
        } finally {
          this.visiting.delete(declaration);
        }
      }
    }
    return callee.text;
  }

  /** The imported function a call runs, if the file imports it. */
  importedCallee(callee: ts.Expression): ImportedName | undefined {
    if (ts.isIdentifier(callee)) return importedName(this.declarationOf(callee), undefined);
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression))
      return importedName(this.declarationOf(callee.expression), callee.name.text);
    return undefined;
  }
}

type GitListing = 'command' | 'subcommand';

/**
 * Whether `node` is a string that runs or names a git listing: a whole `git ls-files` command, or
 * the `ls-files`, `ls-tree` or `grep` subcommand of an argument list.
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
  // `grep` is a git listing only beside a literal `git`, as in Bun.spawnSync(['git', 'grep', …]).
  const siblings = [node.parent, node.parent.parent].flatMap((holder) =>
    ts.isArrayLiteralExpression(holder)
      ? [...holder.elements]
      : ts.isCallExpression(holder)
        ? [...holder.arguments]
        : [],
  );
  return siblings.some((sibling) => ts.isStringLiteralLike(sibling) && sibling.text === 'git')
    ? 'subcommand'
    : undefined;
}

/** The call `node` is an argument of, also inside an array or a template, if any. */
function argumentOf(node: ts.Node): ts.CallExpression | undefined {
  let current = node.parent;
  while (
    ts.isArrayLiteralExpression(current) ||
    ts.isTemplateExpression(current) ||
    ts.isTemplateSpan(current) ||
    ts.isParenthesizedExpression(current) ||
    ts.isSpreadElement(current)
  )
    current = current.parent;
  return ts.isCallExpression(current) ? current : undefined;
}

function isLauncher(call: ts.CallExpression): boolean {
  const name = calleeName(call.expression);
  return name !== undefined && LAUNCHERS.has(name);
}

/** The folder a process launcher runs in: its `cwd` option, or the repository. */
function launcherFolder(call: ts.CallExpression, origins: PathOrigins): Origins {
  const options = call.arguments.filter(
    (argument): argument is ts.ObjectLiteralExpression =>
      ts.isObjectLiteralExpression(argument) &&
      argument.properties.some(
        (property) => property.name !== undefined && nameText(property.name) === 'cwd',
      ),
  );
  return options.length > 0
    ? union(...options.map((option) => origins.property(option, ['cwd'])))
    : REPOSITORY;
}

function launchersIn(fn: ts.FunctionLikeDeclaration): ts.CallExpression[] {
  const launchers: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isLauncher(node)) launchers.push(node);
    ts.forEachChild(node, visit);
  };
  if (fn.body) visit(fn.body);
  return launchers;
}

/**
 * The folder a git listing reads, or undefined when nothing runs it. A process launcher runs it in
 * its `cwd` option, or the repository; a function the file declares, where the launchers in its
 * body run; any other wrapper, such as `git(folder, ['ls-files'])`, in the folder its first
 * argument names. A whole command runs only through a launcher or such a function: elsewhere it is
 * a message or a fixture, as every listing in the repository passes an argument list. A subcommand
 * built outside a call, and `git -C <folder>`, the file cannot follow.
 */
function gitOrigins(literal: ts.Node, kind: GitListing, origins: PathOrigins): Origins | undefined {
  const call = argumentOf(literal);
  if (!call) return kind === 'command' ? undefined : UNKNOWN;
  if (origins.testRunner(call.expression)) return undefined;
  if (/\bgit\s+-C\b|['"`]-C['"`]/.test(call.getText())) return UNKNOWN;
  if (isLauncher(call)) return launcherFolder(call, origins);
  const local = origins.localFunctions(call.expression);
  if (local.length > 0 || kind === 'command') {
    // A function the file declares runs nothing without a launcher in its body.
    const launchers = local.flatMap(launchersIn);
    return launchers.length > 0
      ? union(...launchers.map((launcher) => launcherFolder(launcher, origins)))
      : undefined;
  }
  const [first] = call.arguments;
  const holdsListing = first !== undefined && first.pos <= literal.pos && literal.end <= first.end;
  return first && !holdsListing && !ts.isSpreadElement(first) ? origins.of(first) : UNKNOWN;
}

/** The reads a call makes: a directory read lists its first argument, an imported lister what its listing says. */
/**
 * The names a file may call a directory reader or an imported lister by, found without resolving
 * names, which is slow. `readers`: whether the file names a reader or a git listing; `imports`:
 * whether it imports a module that lists; `aliases`: names bound to a reader under another name;
 * `listers`: names imported from a module that lists.
 */
type CallNames = {
  readers: boolean;
  imports: boolean;
  aliases: ReadonlySet<string>;
  listers: ReadonlySet<string>;
};

function callNamesOf(source: ts.SourceFile, imported: ImportedListing): CallNames {
  const readers = NAMES_LISTER.test(source.text);
  const listers = new Set<string>();
  let imports = false;
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (imported(statement.moduleSpecifier.text) === NO_LISTING) continue;
    imports = true;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) listers.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings))
      for (const element of bindings.elements) listers.add(element.name.text);
  }
  const bound: { name: string; target: string | undefined }[] = [];
  const collect = (node: ts.Node): void => {
    if ((ts.isImportSpecifier(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) {
      const target = node.propertyName ?? node.name;
      bound.push({ name: node.name.text, target: ts.isIdentifier(target) ? target.text : undefined });
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const initializer = unwrapped(node.initializer);
      bound.push({ name: node.name.text, target: calleeName(initializer) });
    }
    ts.forEachChild(node, collect);
  };
  if (readers) collect(source);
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

function callReads(
  call: ts.CallExpression,
  origins: PathOrigins,
  imported: ImportedListing,
  names: CallNames,
): Origins[] {
  const [first] = call.arguments;
  const { expression } = call;
  const aliased = ts.isIdentifier(expression) && names.aliases.has(expression.text);
  const name = names.readers
    ? aliased
      ? origins.readerName(expression)
      : calleeName(expression)
    : undefined;
  if (name && DIRECTORY_READERS.has(name)) return first ? [origins.of(first)] : [];
  const root = ts.isPropertyAccessExpression(expression) ? expression.expression : expression;
  if (!ts.isIdentifier(root) || !names.listers.has(root.text)) return [];
  const callee = origins.importedCallee(expression);
  if (!callee) return [];
  const listing = imported(callee.specifier);
  const reads: Origins[] = listing.functions.has(callee.name) ? [REPOSITORY] : [];
  for (const selector of listing.parameters.get(callee.name) ?? []) {
    const [index, ...path] = selector.split('.');
    const argument = call.arguments[Number(index)];
    reads.push(argument && !ts.isSpreadElement(argument) ? origins.of(argument, path) : UNKNOWN);
  }
  return reads;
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

/** The names of the file's top-level functions. */
function topLevelFunctions(source: ts.SourceFile): Set<string> {
  const functions = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) functions.add(statement.name.text);
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (namedFunction(declaration) && ts.isIdentifier(declaration.name))
          functions.add(declaration.name.text);
  }
  return functions;
}

/** For each top-level function, the top-level functions it names, so it may call them. */
function localCalls(source: ts.SourceFile): Map<string, Set<string>> {
  const functions = topLevelFunctions(source);
  const calls = new Map<string, Set<string>>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && functions.has(node.text)) {
      const owner = ownerOf(node);
      if (owner !== undefined && owner !== node.text)
        calls.set(owner, new Set([...(calls.get(owner) ?? []), node.text]));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

function exportedNames(statement: ts.Statement): string[] {
  if (!isExported(statement)) return [];
  if (ts.isFunctionDeclaration(statement)) return statement.name ? [statement.name.text] : [];
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap(({ name }) =>
    ts.isIdentifier(name) ? [name.text] : [],
  );
}

/** The exported functions that reach one of `owners` through the file's own calls. */
function exportedReaching(source: ts.SourceFile, owners: ReadonlySet<string>): Set<string> {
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
  return new Set(source.statements.flatMap(exportedNames).filter(reaches));
}

/**
 * What a file lists: it reads a directory (`readdir`, `opendir`, sync or promise), runs a git
 * listing (`ls-files`, `ls-tree`, `grep`), or calls an imported function whose listing says it
 * lists, on a path that may lie in the repository. A path is outside only when every value that can
 * reach it is a folder the file created (`mkdtemp`, `tmpdir()`, `temporaryDirectory`) or an
 * absolute literal. The file is followed through its constants, assignments, object properties,
 * function parameters (by their call sites) and return values. An exported function's parameter is
 * left to its caller. Anything else counts for the file itself, so a doubtful case asks for a
 * declaration, but reaches an importer only when the file proves the path is the repository's.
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
      ts.isStringLiteral(node.moduleSpecifier) &&
      imported(node.moduleSpecifier.text).module
    )
      reads.push({ node, origins: REPOSITORY });
    if (ts.isCallExpression(node))
      for (const read of callReads(node, origins, imported, names)) reads.push({ node, origins: read });
    const kind = gitListing(node);
    const folder = kind ? gitOrigins(node, kind, origins) : undefined;
    if (folder) reads.push({ node, origins: folder });
    ts.forEachChild(node, visit);
  };
  visit(source);
  const parameters = new Map<string, Set<string>>();
  for (const origin of reads.flatMap((read) => [...read.origins])) {
    const [kind, fn, argument] = origin.split(':');
    if (kind !== 'parameter' || fn === undefined || argument === undefined) continue;
    parameters.set(fn, new Set([...(parameters.get(fn) ?? []), argument]));
  }
  const owners = reads.filter((read) => read.origins.has('repository')).map((read) => ownerOf(read.node));
  return {
    // A read no value the file follows reaches, as one a destructuring assignment sets, may list anything.
    repository: reads.some(
      (read) => read.origins.size === 0 || read.origins.has('repository') || read.origins.has('unknown'),
    ),
    module: owners.includes(undefined),
    functions: exportedReaching(source, new Set(owners.filter((owner) => owner !== undefined))),
    parameters,
  };
}
