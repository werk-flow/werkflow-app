import ts from 'typescript';

/**
 * Where a path can point: outside the repository (a folder the test created, or an absolute
 * literal), or anywhere else, which counts as the repository. A relative path resolves against the
 * test's working directory, the repository root.
 */
type Origin = 'repository' | 'outside';
type Origins = ReadonlySet<Origin>;

const DIRECTORY_READERS = new Set(['readdir', 'readdirSync', 'opendir', 'opendirSync']);
/** Calls that return a folder outside the repository. */
const OUTSIDE_CALLS = new Set(['mkdtemp', 'mkdtempSync', 'tmpdir', 'temporaryDirectory']);
/** Array methods that hand the receiver's elements to their callback. */
const ELEMENT_CALLBACKS = new Set(['every', 'filter', 'find', 'flatMap', 'forEach', 'map', 'some']);

const NONE: Origins = new Set();
const REPOSITORY: Origins = new Set(['repository']);
const OUTSIDE: Origins = new Set(['outside']);

function union(...sets: Origins[]): Origins {
  return new Set(sets.flatMap((set) => [...set]));
}

/** An empty string is a placeholder a test assigns its folder to later, not a path. */
function literalOrigins(text: string): Origins {
  if (text === '') return NONE;
  return text.startsWith('/') ? OUTSIDE : REPOSITORY;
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

/** The origins of path expressions in one file, followed through the file's own names. */
class PathOrigins {
  private readonly checker: ts.TypeChecker;
  private readonly named = new Map<string, ts.Identifier[]>();
  private readonly visiting = new Set<ts.Node>();

  constructor(source: ts.SourceFile) {
    this.checker = checkerOf(source);
    const collect = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) this.named.set(node.text, [...(this.named.get(node.text) ?? []), node]);
      ts.forEachChild(node, collect);
    };
    collect(source);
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

  /** The origins of `node`, or of the property `path` selects in it. */
  of(node: ts.Expression, path: readonly string[] = []): Origins {
    const expression = unwrapped(node);
    if (ts.isStringLiteralLike(expression)) return literalOrigins(expression.text);
    if (ts.isTemplateExpression(expression)) {
      const [span] = expression.templateSpans;
      if (expression.head.text || !span) return literalOrigins(expression.head.text);
      return this.of(span.expression);
    }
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
    if (ts.isIdentifier(expression)) return this.symbol(this.checker.getSymbolAtLocation(expression), path);
    return REPOSITORY;
  }

  property(object: ts.ObjectLiteralExpression, path: readonly string[]): Origins {
    const [property, ...rest] = path;
    const element = object.properties.find(
      (candidate) => candidate.name !== undefined && nameText(candidate.name) === property,
    );
    if (element && ts.isPropertyAssignment(element)) return this.of(element.initializer, rest);
    if (element && ts.isShorthandPropertyAssignment(element))
      return this.symbol(this.checker.getShorthandAssignmentValueSymbol(element), rest);
    return REPOSITORY;
  }

  private call(call: ts.CallExpression, path: readonly string[]): Origins {
    const [first] = call.arguments;
    const name = calleeName(call.expression);
    if (name && OUTSIDE_CALLS.has(name)) return OUTSIDE;
    const declarations = ts.isIdentifier(call.expression)
      ? (this.checker.getSymbolAtLocation(call.expression)?.declarations ?? [])
      : [];
    const functions = declarations.map(namedFunction).filter((fn) => fn !== undefined);
    if (functions.length > 0)
      return union(
        ...functions.map((fn) =>
          this.guarded(fn, () =>
            union(...returnedExpressions(fn).map((returned) => this.of(returned, path))),
          ),
        ),
      );
    // Any other call, such as `join`, `dirname` or a directory read, or a helper the file imports,
    // derives its result from its first argument, when it has one.
    return first && !ts.isSpreadElement(first) ? this.of(first) : REPOSITORY;
  }

  private symbol(symbol: ts.Symbol | undefined, path: readonly string[]): Origins {
    const declarations = symbol?.declarations ?? [];
    if (!symbol || declarations.length === 0) return REPOSITORY;
    const assigned = this.referencesOf(symbol).flatMap((reference) => {
      const { parent } = reference;
      return ts.isBinaryExpression(parent) &&
        parent.left === reference &&
        parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
        ? [parent.right]
        : [];
    });
    return union(
      ...declarations.map((declaration) =>
        this.guarded(declaration, () => this.declaration(declaration, path)),
      ),
      ...assigned.map((value) => this.guarded(value, () => this.of(value, path))),
    );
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
      return declaration.initializer ? this.of(declaration.initializer, path) : NONE;
    }
    if (ts.isParameter(declaration)) return this.parameter(declaration, path);
    return REPOSITORY;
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
    const symbol = name && ts.isIdentifier(name) ? this.checker.getSymbolAtLocation(name) : undefined;
    const uses = (symbol ? this.referencesOf(symbol) : []).filter((reference) => reference !== name);
    if (uses.length === 0 || parameter.initializer || parameter.dotDotDotToken) return REPOSITORY;
    return union(
      ...uses.map((reference) => {
        const { parent } = reference;
        if (!ts.isCallExpression(parent)) return REPOSITORY;
        if (parent.expression !== reference) return this.callback(parent, index, path);
        const argument = parent.arguments[index];
        return argument && !ts.isSpreadElement(argument) ? this.of(argument, path) : REPOSITORY;
      }),
    );
  }

  /** A function handed to an array method receives the receiver's elements as its first parameter. */
  private callback(call: ts.CallExpression, index: number, path: readonly string[]): Origins {
    const callee = call.expression;
    if (index === 0 && ts.isPropertyAccessExpression(callee) && ELEMENT_CALLBACKS.has(callee.name.text))
      return this.of(callee.expression, path);
    return REPOSITORY;
  }

  /** A reader's own name, also when the file imports it under another. */
  readerName(callee: ts.Expression): string | undefined {
    if (!ts.isIdentifier(callee)) return calleeName(callee);
    const [declaration] = this.checker.getSymbolAtLocation(callee)?.declarations ?? [];
    return declaration && ts.isImportSpecifier(declaration)
      ? (declaration.propertyName ?? declaration.name).text
      : callee.text;
  }
}

/** The working directory of the call that runs `git ls-files`: its `cwd` option, or the repository. */
function gitOrigins(literal: ts.Node, origins: PathOrigins): Origins {
  let call: ts.Node = literal.parent;
  while (!ts.isCallExpression(call) && !ts.isSourceFile(call)) call = call.parent;
  if (!ts.isCallExpression(call)) return REPOSITORY;
  const options = call.arguments.filter(ts.isObjectLiteralExpression);
  return options.length > 0
    ? union(...options.map((option) => origins.property(option, ['cwd'])))
    : REPOSITORY;
}

/**
 * Whether a test lists repository files: it reads a directory (`readdir`, `opendir`, sync or
 * promise), runs `git ls-files`, or calls the shared `trackedFiles`, on a path that may lie in the
 * repository. A path is outside only when every value that can reach it is a folder the test
 * created (`mkdtemp`, `tmpdir()`, `temporaryDirectory`) or an absolute literal. The file is followed
 * through its constants, assignments, object properties, function parameters (by their call
 * sites) and return values; an imported helper's result follows its first argument. Anything else,
 * such as an imported constant, counts as the repository, so a doubtful case asks for a declaration.
 */
export function listsRepositoryFiles(source: ts.SourceFile): boolean {
  const origins = new PathOrigins(source);
  const reads: Origins[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const name = origins.readerName(node.expression);
      if (name && (DIRECTORY_READERS.has(name) || name === 'trackedFiles')) {
        const [path] = node.arguments;
        reads.push(path ? origins.of(path) : REPOSITORY);
      }
    }
    if (ts.isStringLiteralLike(node) && (node.text === 'ls-files' || /^git ls-files\b/.test(node.text)))
      reads.push(gitOrigins(node, origins));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return reads.some((read) => read.size === 0 || read.has('repository'));
}
