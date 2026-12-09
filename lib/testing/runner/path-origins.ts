import ts from 'typescript';

/**
 * Where a path can point: into the repository (a relative literal, which resolves against the
 * working directory, the repository root; `import.meta`, `__dirname`, `process.cwd()` or a
 * `repositoryRoot`), outside it (a folder the file created, or an absolute literal), into a
 * parameter of an exported function (`parameter:<function>:<argument>`, which its caller decides),
 * or somewhere the file cannot tell.
 */
type Origin = 'repository' | 'outside' | 'unknown' | `parameter:${string}`;
export type Origins = ReadonlySet<Origin>;

export const DIRECTORY_READERS = new Set(['readdir', 'readdirSync', 'opendir', 'opendirSync']);
/** Calls that return a folder outside the repository. */
const OUTSIDE_CALLS = new Set(['mkdtemp', 'mkdtempSync', 'tmpdir', 'temporaryDirectory']);
/** Path calls whose later arguments are segments under the first. */
const PATH_CALLS = new Set(['join', 'resolve', 'dirname', 'realpathSync']);
/** Array methods that hand the receiver's elements to their callback. */
const ELEMENT_CALLBACKS = new Set(['every', 'filter', 'find', 'flatMap', 'forEach', 'map', 'some']);
/** A `..` segment climbs out of whatever folder the path starts in. */
const CLIMB = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
/** Folders .gitignore ignores: what lies under them is runtime state, never a tracked file. */
const IGNORED_FOLDERS = new Set(['.agent-logs', 'node_modules', 'test-results']);
/** A name that holds the repository root when the file does not declare it. */
const REPOSITORY_ROOT = 'repositoryRoot';

const NONE: Origins = new Set();
export const REPOSITORY: Origins = new Set(['repository']);
const OUTSIDE: Origins = new Set(['outside']);
export const UNKNOWN: Origins = new Set(['unknown']);

export function union(...sets: Origins[]): Origins {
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

export function calleeName(callee: ts.Expression): string | undefined {
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

export function nameText(name: ts.PropertyName | ts.BindingName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

export function unwrapped(node: ts.Expression): ts.Expression {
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

export function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (
    ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind)
  );
}

/**
 * The file's exports: for each local name, the names another file imports it by. Covers `export`
 * declarations, `export default`, and export lists such as `export { walk as routes }`.
 */
export function exportsOf(source: ts.SourceFile): Map<string, string[]> {
  const exports = new Map<string, string[]>();
  const add = (local: string, exported: string): void => {
    const known = exports.get(local);
    if (known) known.push(exported);
    else exports.set(local, [exported]);
  };
  for (const statement of source.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      !statement.moduleSpecifier &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    )
      for (const element of statement.exportClause.elements)
        add((element.propertyName ?? element.name).text, element.name.text);
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression))
      add(statement.expression.text, 'default');
    if (!hasModifier(statement, ts.SyntaxKind.ExportKeyword)) continue;
    const exportedAs = (name: string): string =>
      hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ? 'default' : name;
    if (ts.isFunctionDeclaration(statement) && statement.name)
      add(statement.name.text, exportedAs(statement.name.text));
    if (ts.isVariableStatement(statement))
      for (const { name } of statement.declarationList.declarations)
        if (ts.isIdentifier(name)) add(name.text, name.text);
  }
  return exports;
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
export function namedFunction(declaration: ts.Declaration): ts.FunctionLikeDeclaration | undefined {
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

/** The module a dynamic import, such as `await import('./helper')`, loads. */
export function dynamicImport(initializer: ts.Expression | undefined): string | undefined {
  const call = initializer && unwrapped(initializer);
  if (!call || !ts.isCallExpression(call) || call.expression.kind !== ts.SyntaxKind.ImportKeyword)
    return undefined;
  const [argument] = call.arguments;
  return argument && ts.isStringLiteralLike(argument) ? argument.text : undefined;
}

export type ImportedName = { specifier: string; name: string };

function moduleText(specifier: ts.Expression): string | undefined {
  return ts.isStringLiteral(specifier) ? specifier.text : undefined;
}

/**
 * The module and export name an imported name comes from: `import { name }`, `import name`,
 * `import * as module`, `const { name } = await import(…)` or `const module = await import(…)`.
 */
function importedName(
  declaration: ts.Declaration | undefined,
  member: string | undefined,
): ImportedName | undefined {
  if (!declaration) return undefined;
  let specifier: string | undefined;
  let name = member;
  if (ts.isImportSpecifier(declaration) && member === undefined) {
    specifier = moduleText(declaration.parent.parent.parent.moduleSpecifier);
    name = (declaration.propertyName ?? declaration.name).text;
  } else if (ts.isImportClause(declaration) && member === undefined) {
    specifier = moduleText(declaration.parent.moduleSpecifier);
    name = 'default';
  } else if (ts.isNamespaceImport(declaration)) {
    specifier = moduleText(declaration.parent.parent.moduleSpecifier);
  } else if (ts.isBindingElement(declaration) && member === undefined) {
    const holder = declaration.parent.parent;
    specifier = ts.isVariableDeclaration(holder) ? dynamicImport(holder.initializer) : undefined;
    name = nameText(declaration.propertyName ?? declaration.name);
  } else if (ts.isVariableDeclaration(declaration)) {
    specifier = dynamicImport(declaration.initializer);
  }
  return specifier !== undefined && name !== undefined ? { specifier, name } : undefined;
}

/** The origins of path expressions in one file, followed through the file's own names. */
export class PathOrigins {
  private resolver: ts.TypeChecker | undefined;
  private index: Map<string, ts.Identifier[]> | undefined;
  private exported: Map<string, string[]> | undefined;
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

  private get exports(): Map<string, string[]> {
    this.exported ??= exportsOf(this.source);
    return this.exported;
  }

  /** The identifiers that resolve to `symbol`. Only same-named ones are resolved, as resolving is slow. */
  private referencesOf(symbol: ts.Symbol): ts.Identifier[] {
    return (this.named.get(symbol.name) ?? []).filter(
      (identifier) =>
        !(ts.isPropertyAccessExpression(identifier.parent) && identifier.parent.name === identifier) &&
        this.checker.getSymbolAtLocation(identifier) === symbol,
    );
  }

  private guarded<T>(node: ts.Node, fallback: T, value: () => T): T {
    // A cycle, such as a recursive walk passing its own path on, adds nothing of its own.
    if (this.visiting.has(node)) return fallback;
    this.visiting.add(node);
    try {
      return value();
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
    if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      // `folder + '/sub'` lies under `folder`, unless a later part climbs out of it.
      const right = unwrapped(expression.right);
      const climbs = ts.isStringLiteralLike(right) && CLIMB.test(right.text) ? REPOSITORY : NONE;
      return union(this.of(expression.left), climbs);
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
    // A property the object does not name may come from an object it spreads.
    const spreads = object.properties.filter(ts.isSpreadAssignment);
    if (!element && spreads.length > 0)
      return union(...spreads.map((spread) => this.of(spread.expression, path)));
    return UNKNOWN;
  }

  /** The object literal a constant holds, as an options object handed to a launcher. */
  objectHeldBy(node: ts.Expression): ts.ObjectLiteralExpression | undefined {
    const expression = unwrapped(node);
    if (ts.isObjectLiteralExpression(expression)) return expression;
    const declaration = ts.isIdentifier(expression) ? this.declarationOf(expression) : undefined;
    const initializer =
      declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
        ? unwrapped(declaration.initializer)
        : undefined;
    return initializer && ts.isObjectLiteralExpression(initializer) ? initializer : undefined;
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
          this.guarded(fn, NONE, () =>
            union(...returnedExpressions(fn).map((returned) => this.of(returned, path))),
          ),
        ),
      );
    // A path call or a directory read lies under its first argument. A method call, such as
    // `root.replace(…)`, lies outside when its receiver does; any other call, such as a helper the
    // file imports, when its first argument does. Otherwise the file cannot tell.
    const [first, segment] = args;
    const climbs = args.some((argument) => ts.isStringLiteralLike(argument) && CLIMB.test(argument.text));
    const under = name !== undefined && (PATH_CALLS.has(name) || DIRECTORY_READERS.has(name));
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
    return moduleText(moduleSpecifier) === 'bun:test';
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
        this.guarded(declaration, NONE, () => this.declaration(declaration, path)),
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
    return this.guarded(value, NONE, () => this.of(value, path.slice(names.length)));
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
    const name = ts.isFunctionDeclaration(fn)
      ? fn.name
      : ts.isVariableDeclaration(holder)
        ? holder.name
        : undefined;
    const exported = name && ts.isIdentifier(name) ? (this.exports.get(name.text) ?? []) : [];
    // An exported function's caller, in another file, decides this parameter.
    const argument = [index, ...path].join('.');
    const caller = new Set(exported.map((as): Origin => `parameter:${as}:${argument}`));
    if (parameter.dotDotDotToken) return union(caller, UNKNOWN);
    // A default applies only where a call leaves the argument out; another file's call, its caller's.
    const defaults = parameter.initializer ? this.of(parameter.initializer, path) : NONE;
    const symbol = name && ts.isIdentifier(name) ? this.checker.getSymbolAtLocation(name) : undefined;
    const uses = (symbol ? this.referencesOf(symbol) : []).filter((reference) => reference !== name);
    const local = exported.length === 0;
    if (uses.length === 0) return union(caller, local ? union(defaults, UNKNOWN) : NONE);
    return union(
      caller,
      ...uses.map((reference) => {
        const { parent } = reference;
        if (!ts.isCallExpression(parent)) return local ? UNKNOWN : NONE;
        if (parent.expression !== reference) return this.callback(parent, index, path);
        const given = parent.arguments[index];
        if (!given) return defaults;
        return ts.isSpreadElement(given) ? UNKNOWN : this.of(given, path);
      }),
    );
  }

  /** A function handed to an array method receives the receiver's elements as its first parameter. */
  callback(call: ts.CallExpression, index: number, path: readonly string[] = []): Origins {
    const callee = call.expression;
    if (index === 0 && ts.isPropertyAccessExpression(callee) && ELEMENT_CALLBACKS.has(callee.name.text))
      return this.of(callee.expression, path);
    return UNKNOWN;
  }

  /**
   * The name a function is bound to at its source, also when the file imports it under another
   * name, holds it in a constant, or wraps it in `promisify`.
   */
  boundName(callee: ts.Expression): string | undefined {
    if (!ts.isIdentifier(callee)) return calleeName(callee);
    const declaration = this.declarationOf(callee);
    if (declaration && ts.isImportSpecifier(declaration))
      return (declaration.propertyName ?? declaration.name).text;
    if (declaration && ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent))
      return nameText(declaration.propertyName ?? declaration.name);
    if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer) {
      const initializer = unwrapped(declaration.initializer);
      const target =
        ts.isCallExpression(initializer) && calleeName(initializer.expression) === 'promisify'
          ? initializer.arguments[0]
          : initializer;
      if (target && ts.isPropertyAccessExpression(target)) return target.name.text;
      if (target && ts.isIdentifier(target))
        return this.guarded(declaration, callee.text, () => this.boundName(target));
    }
    return callee.text;
  }

  /**
   * The imported function `node` names, if the file imports it: by its own name, through a
   * namespace, or held in a constant, an object property or a binding destructured from a namespace.
   */
  importedCallee(node: ts.Expression): ImportedName | undefined {
    const expression = unwrapped(node);
    if (ts.isIdentifier(expression)) return this.importedBinding(this.declarationOf(expression));
    if (!ts.isPropertyAccessExpression(expression)) return undefined;
    const { expression: receiver, name } = expression;
    const named = ts.isIdentifier(receiver)
      ? importedName(this.declarationOf(receiver), name.text)
      : undefined;
    if (named) return named;
    const property = this.objectHeldBy(receiver)?.properties.find(
      (candidate) => candidate.name !== undefined && nameText(candidate.name) === name.text,
    );
    if (property && ts.isPropertyAssignment(property))
      return this.guarded(property, undefined, () => this.importedCallee(property.initializer));
    if (property && ts.isShorthandPropertyAssignment(property))
      return this.importedBinding(
        this.checker.getShorthandAssignmentValueSymbol(property)?.declarations?.[0],
      );
    return undefined;
  }

  /** The imported function an `export { name }` passes on, if the file imports it. */
  exportedImport(element: ts.ExportSpecifier): ImportedName | undefined {
    return this.importedBinding(this.checker.getExportSpecifierLocalTargetSymbol(element)?.declarations?.[0]);
  }

  private importedBinding(declaration: ts.Declaration | undefined): ImportedName | undefined {
    const named = importedName(declaration, undefined);
    if (named || !declaration) return named;
    if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
      const { initializer } = declaration;
      return this.guarded(declaration, undefined, () => this.importedCallee(initializer));
    }
    // `const { name } = module`, where `module` is a namespace import.
    const holder = ts.isBindingElement(declaration) ? declaration.parent.parent : undefined;
    const source = holder && ts.isVariableDeclaration(holder) ? holder.initializer : undefined;
    return ts.isBindingElement(declaration) && source && ts.isIdentifier(source)
      ? importedName(this.declarationOf(source), nameText(declaration.propertyName ?? declaration.name))
      : undefined;
  }
}
