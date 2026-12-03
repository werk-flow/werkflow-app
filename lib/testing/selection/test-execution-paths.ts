import { posix } from 'node:path';
import ts from 'typescript';

const SPAWN = new Set(['spawn', 'spawnSync', 'execFile', 'execFileSync']);
const READ = new Set(['readFile', 'readFileSync', 'copyFile', 'copyFileSync', 'exec', 'execSync', 'require']);
const PATH_BUILDERS = new Set(['join', 'resolve', 'URL']);

function callee(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return expression.kind === ts.SyntaxKind.ImportKeyword ? 'import' : undefined;
}

function appendBinding(
  bindings: Map<string, ts.Expression[]>,
  name: string,
  expression: ts.Expression,
): void {
  bindings.set(name, [...(bindings.get(name) ?? []), expression]);
}

function bindingsOf(
  source: ts.SourceFile,
  calls: readonly ts.CallExpression[],
): Map<string, ts.Expression[]> {
  const bindings = new Map<string, ts.Expression[]>();
  const bindFunction = (name: string, parameters: readonly ts.ParameterDeclaration[]): void => {
    for (const call of calls) {
      if (!ts.isIdentifier(call.expression) || call.expression.text !== name) continue;
      parameters.forEach((parameter, index) => {
        const argument = call.arguments[index];
        if (argument && ts.isIdentifier(parameter.name))
          appendBinding(bindings, parameter.name.text, argument);
      });
    }
  };
  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      appendBinding(bindings, node.name.text, node.initializer);
      if (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
        bindFunction(node.name.text, node.initializer.parameters);
    }
    if (ts.isFunctionDeclaration(node) && node.name) bindFunction(node.name.text, node.parameters);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return bindings;
}

function combine(left: readonly string[], right: readonly string[], separator = ''): string[] {
  return left
    .slice(0, 24)
    .flatMap((prefix) => right.slice(0, 24).map((suffix) => prefix + separator + suffix));
}

function pathValues(
  expression: ts.Expression,
  directory: string,
  bindings: ReadonlyMap<string, readonly ts.Expression[]>,
  budget: { remaining: number },
  seen = new Set<ts.Expression>(),
): string[] {
  if (budget.remaining-- <= 0 || seen.has(expression)) return [];
  const nested = new Set(seen).add(expression);
  const values = (node: ts.Expression): string[] => pathValues(node, directory, bindings, budget, nested);
  if (ts.isStringLiteralLike(expression)) return [expression.text];
  if (ts.isIdentifier(expression)) return (bindings.get(expression.text) ?? []).flatMap(values);
  if (ts.isArrayLiteralExpression(expression)) return expression.elements.flatMap(values);
  if (ts.isSpreadElement(expression) || ts.isParenthesizedExpression(expression))
    return values(expression.expression);
  if (ts.isTemplateExpression(expression))
    return expression.templateSpans.reduce(
      (paths, span) => combine(paths, values(span.expression)).map((path) => path + span.literal.text),
      [expression.head.text],
    );
  if (ts.isPropertyAccessExpression(expression) && ts.isMetaProperty(expression.expression))
    return expression.name.text === 'dir' || expression.name.text === 'url' ? [directory] : [];
  if (ts.isCallExpression(expression) || ts.isNewExpression(expression)) {
    const name = callee(expression.expression);
    if (!name || !PATH_BUILDERS.has(name)) return [];
    const args = [...(expression.arguments ?? [])];
    if (name === 'URL') args.reverse();
    return args
      .reduce((paths, argument) => combine(paths, values(argument), '/'), [''])
      .map((path) => posix.normalize(path.slice(1)));
  }
  return [];
}

function callInputs(call: ts.CallExpression): readonly ts.Expression[] {
  const name = callee(call.expression);
  if (name === undefined) return [];
  const [first, second] = call.arguments;
  if (!first) return [];
  if (READ.has(name) || name === 'import') return [first];
  if (!SPAWN.has(name)) return [];
  if (ts.isObjectLiteralExpression(first))
    return first.properties.flatMap((property) =>
      ts.isPropertyAssignment(property) && property.name.getText() === 'cmd' ? [property.initializer] : [],
    );
  return second && !ts.isObjectLiteralExpression(second) ? [first, second] : [first];
}

function workingDirectory(call: ts.CallExpression): ts.Expression | undefined {
  for (const argument of call.arguments) {
    if (!ts.isObjectLiteralExpression(argument)) continue;
    for (const property of argument.properties)
      if (ts.isPropertyAssignment(property) && property.name.getText() === 'cwd') return property.initializer;
  }
  return undefined;
}

/** Literal paths consumed by a test's subprocesses, dynamic imports or source reads. */
export function testExecutionPaths(file: string, text: string): Set<string> {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const calls: ts.CallExpression[] = [];
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  const bindings = bindingsOf(source, calls);
  const directory = posix.dirname(file);
  const paths = new Set<string>();
  for (const call of calls) {
    const cwd = workingDirectory(call);
    const bases = cwd ? pathValues(cwd, directory, bindings, { remaining: 200 }) : [directory];
    for (const node of callInputs(call)) {
      for (const path of pathValues(node, directory, bindings, { remaining: 200 })) {
        if (path.startsWith('./') || path.startsWith('../'))
          for (const base of bases) paths.add(posix.normalize(posix.join(base, path)));
        else paths.add(path);
      }
    }
  }
  return paths;
}
