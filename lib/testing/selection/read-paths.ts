import { posix } from 'node:path';
import ts from 'typescript';

/** What no commit holds: a path the run makes, such as its output folder, or a file spelled in the code. */
const OF_THE_RUN = 'of the run';
/** A path as far as the code spells it, `open` when it goes on with a part only the run knows. */
type Spelled = { path: string; open: boolean };
/** Where a path leads: only its `end` is known when the run gives its start, and that may be empty. */
type Place = Spelled | { end: string } | typeof OF_THE_RUN;

const UNKNOWN = { end: '' };

const MAY_LOAD =
  /["'](?:node:)?(?:fs(?:\/promises)?|path)["']|\bBun\.file\b|\bpath\b.*[:,}]|\bsetInputFiles\(/;
/** Calls of `fs` that load nothing: they write, or they only spell a path in full. */
const LOADS_NOTHING = /^(?:write|append|mk|rm|unlink|rename|chmod|utimes|realpath)/;
/** Playwright's calls that load the file their `path` option names. */
const SERVES = new Set(['fulfill', 'addScriptTag', 'addStyleTag', 'addInitScript']);
const MAKES_FOLDER = new Set(['tmpdir', 'outputPath', 'mkdtempSync', 'mkdtemp']);

/** The local names a file gives the modules that `module` matches, and what it takes from them with its name there. */
function importedNames(source: ts.SourceFile, module: RegExp): Map<string, string> {
  const names = new Map<string, string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportSpecifier(node)) names.set(node.name.text, (node.propertyName ?? node.name).text);
    else if ((ts.isImportClause(node) || ts.isNamespaceImport(node)) && node.name)
      names.set(node.name.text, node.name.text);
    ts.forEachChild(node, visit);
  };
  for (const statement of source.statements)
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      module.test(statement.moduleSpecifier.text)
    )
      visit(statement);
  return names;
}

type Call = {
  /** `resolve` of `resolve(…)` and of `posix.resolve(…)`. */
  name: string;
  /** `resolve` and `posix` of the same two. */
  start: string;
};

function callOf({ expression }: ts.CallExpression): Call {
  if (ts.isIdentifier(expression)) return { name: expression.text, start: expression.text };
  if (!ts.isPropertyAccessExpression(expression)) return { name: '', start: '' };
  let start = expression.expression;
  while (ts.isPropertyAccessExpression(start)) start = start.expression;
  return { name: expression.name.text, start: ts.isIdentifier(start) ? start.text : '' };
}

const concat = (...parts: string[]): string => parts.join('');

/** Puts the parts of a path together: up to the first one only the run knows, or after the last one. */
function together(parts: readonly Place[], put: typeof concat): Place {
  let whole: Spelled | { end: string } | undefined;
  for (const part of parts) {
    if (part === OF_THE_RUN) return part;
    if (!whole || 'end' in whole)
      whole =
        !whole || 'end' in part
          ? part
          : part.open
            ? UNKNOWN
            : { end: put(whole.end || (put === concat ? '' : '/'), part.path) };
    else if (!whole.open)
      // What an unknown part follows is a folder where the parts are joined as such.
      whole =
        'end' in part
          ? { path: put(whole.path, put === concat ? '' : '/'), open: true }
          : { path: put(whole.path, part.path), open: part.open };
  }
  return whole ?? UNKNOWN;
}

const isConst = (node: ts.VariableDeclaration): boolean => (node.parent.flags & ts.NodeFlags.Const) !== 0;

/** Reads where an expression of the module leads. */
function placeReader(
  module: string,
  source: ts.SourceFile,
  joins: ReadonlyMap<string, string>,
): (node: ts.Expression) => Place {
  const values = new Map<string, ts.Expression | undefined>();
  const collect = (node: ts.Node): void => {
    // A parameter, a name assigned again and one declared with two values have no one value here.
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) &&
      ts.isIdentifier(node.name)
    ) {
      const name = node.name.text;
      const value = ts.isVariableDeclaration(node) && isConst(node) ? node.initializer : undefined;
      const same = !values.has(name) || values.get(name)?.getText(source) === value?.getText(source);
      values.set(name, same ? value : undefined);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  const own = { path: `/${posix.dirname(module)}`, open: false };
  const place = (node: ts.Expression, seen: readonly string[]): Place => {
    const at = (part: ts.Expression): Place => place(part, seen);
    if (ts.isStringLiteralLike(node)) return { path: node.text, open: false };
    if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node)) return at(node.expression);
    if (ts.isTemplateExpression(node)) {
      const parts = node.templateSpans.flatMap(({ expression, literal }): Place[] => [
        at(expression),
        { path: literal.text, open: false },
      ]);
      const head = node.head.text;
      return together(head ? [{ path: head, open: false }, ...parts] : parts, concat);
    }
    if (ts.isBinaryExpression(node)) {
      const [left, operator] = [at(node.left), node.operatorToken.kind];
      if (operator === ts.SyntaxKind.PlusToken) return together([left, at(node.right)], concat);
      if (operator !== ts.SyntaxKind.QuestionQuestionToken && operator !== ts.SyntaxKind.BarBarToken)
        return UNKNOWN;
      // A fallback: without the run's own path, the other one is read. Beside an unknown one, either is.
      if (left === OF_THE_RUN) return at(node.right);
      return 'end' in left || left.open ? UNKNOWN : left;
    }
    if (ts.isIdentifier(node)) {
      if (node.text === '__dirname') return own;
      const value = seen.includes(node.text) ? undefined : values.get(node.text);
      return value ? place(value, [...seen, node.text]) : UNKNOWN;
    }
    if (ts.isPropertyAccessExpression(node)) {
      const text = node.getText(source);
      if (/^import\.meta\.dir(?:name)?$/.test(text)) return own;
      return /^process\.env\.|\.outputDir$/.test(text) ? OF_THE_RUN : UNKNOWN;
    }
    if (ts.isObjectLiteralExpression(node)) return OF_THE_RUN;
    if (!ts.isCallExpression(node)) return UNKNOWN;
    const { name, start } = callOf(node);
    if (MAKES_FOLDER.has(name)) return OF_THE_RUN;
    if (start === 'process' && name === 'cwd') return { path: '/', open: false };
    return joins.has(start) && /^(?:join|resolve)$/.test(name)
      ? together(node.arguments.map(at), posix.join)
      : UNKNOWN;
  };
  return (node) => place(node, []);
}

/** What a module loads by a path it puts together. */
export type ReadPaths = {
  /** Files and folders, from the repository's root. A path that goes on with an unknown part counts as its folder. */
  paths: string[];
  /** The ends of the paths whose start is unknown; an empty one can be any file. */
  ends: string[];
};

/** The expressions a call loads a file by. */
function loadedBy(
  node: ts.CallExpression,
  loads: ReadonlyMap<string, string>,
  source: ts.SourceFile,
): ts.Expression[] {
  const { name, start } = callOf(node);
  const [first] = node.arguments;
  if (!first) return [];
  if (SERVES.has(name) && ts.isObjectLiteralExpression(first))
    return first.properties.flatMap((property) => {
      if (property.name?.getText(source) !== 'path') return [];
      if (ts.isPropertyAssignment(property)) return [property.initializer];
      return ts.isShorthandPropertyAssignment(property) ? [property.name] : [];
    });
  const reads = (loads.has(start) && !LOADS_NOTHING.test(name)) || (start === 'Bun' && name === 'file');
  return reads || name === 'setInputFiles' ? [first] : [];
}

/** Whether a call that loads files goes by another name than its own, or is handed on instead of called. */
function handsOnLoad(node: ts.Identifier, loads: ReadonlyMap<string, string>): boolean {
  const name = loads.get(node.text);
  if (name === undefined || LOADS_NOTHING.test(name)) return false;
  if (ts.isImportSpecifier(node.parent)) return node.parent.propertyName !== undefined;
  if (ts.isImportClause(node.parent) || ts.isNamespaceImport(node.parent)) return false;
  let used: ts.Node = node;
  while (ts.isPropertyAccessExpression(used.parent)) used = used.parent;
  return !(ts.isCallExpression(used.parent) && used.parent.expression === used);
}

/**
 * Reads the paths a module loads, and those it joins without a visible load, for its caller may load
 * them. It does not see a load through an options object that a page call gets by name, a `Bun.Glob`
 * or a `file://` address.
 */
export function readPaths(module: string, code: string): ReadPaths {
  const [paths, ends] = [new Set<string>(), new Set<string>()];
  if (!MAY_LOAD.test(code)) return { paths: [], ends: [] };
  const source = ts.createSourceFile(module, code, ts.ScriptTarget.Latest, true);
  const loads = importedNames(source, /^(?:node:)?fs(?:\/promises)?$/);
  const joins = importedNames(source, /^(?:node:)?path$/);
  const placeOf = placeReader(module, source, joins);
  const add = (node: ts.Expression, loaded: boolean): void => {
    const place = placeOf(node);
    if (place === OF_THE_RUN) return;
    if ('end' in place) {
      if (loaded) ends.add(place.end);
      return;
    }
    const end = place.open ? place.path.lastIndexOf('/') + 1 : place.path.length;
    const path = posix.resolve('/', place.path.slice(0, end)).slice(1);
    // Paths start at a folder above the module; only a call that loads one reads it.
    if (!loaded && !place.open && `${module}/`.startsWith(path && `${path}/`)) return;
    if (path) paths.add(path);
    else ends.add('');
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      for (const loaded of loadedBy(node, loads, source)) add(loaded, true);
      if (joins.has(callOf(node).start)) add(node, false);
    } else if (ts.isIdentifier(node) && handsOnLoad(node, loads)) ends.add('');
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { paths: [...paths], ends: [...ends] };
}
