import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { parseProductSource, repositoryRoot } from './product-sources';

// Tier 2: a failed refresh must leave its failure/retry reachable and must not
// unmount an open editor. This is a structural check, not a React evaluator.
// It follows local data aliases, hook results and nullable read props that
// render RegionLoadError. Custom reducers still need behavior contracts.
type ReadGuard = { data: string; failure: string | null; loading: string | null };
type FailureState = { hasData: boolean; retrying: boolean; failed: boolean };
type Truth = boolean | undefined;

function unparen(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? unparen(node.expression) : node;
}

function descendants(node: ts.Node, predicate: (child: ts.Node) => boolean): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (child: ts.Node): void => {
    if (predicate(child)) found.push(child);
    // Each function is inspected on its own; callbacks do not render their owner.
    if (child !== node && ts.isFunctionLike(child)) return;
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function jsxName(node: ts.Node): string {
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText();
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  return '';
}

function hasReadError(node: ts.Node): boolean {
  return descendants(node, (child) => /^(RegionLoadError|SectionError)$/.test(jsxName(child))).length > 0;
}

function localAliases(scope: ts.Node): Map<string, ts.Expression> {
  const aliases = new Map<string, ts.Expression>();
  for (const node of descendants(scope, ts.isVariableDeclaration)) {
    if (!ts.isVariableDeclaration(node) || !node.initializer) continue;
    if (ts.isIdentifier(node.name)) aliases.set(node.name.text, node.initializer);
    if (ts.isObjectBindingPattern(node.name) && ts.isIdentifier(node.initializer)) {
      for (const binding of node.name.elements) {
        if (ts.isIdentifier(binding.name)) {
          // Use the parsed property expression so its spelling matches a held result.
          const property = (binding.propertyName ?? binding.name).getText();
          const expression = parseProductSource('alias.ts', `${node.initializer.text}.${property};`)
            .statements[0];
          if (expression && ts.isExpressionStatement(expression))
            aliases.set(binding.name.text, expression.expression);
        }
      }
    }
  }
  return aliases;
}

/** A failed first read has no data; a failed refresh may still have the last data. */
function truth(
  expression: ts.Expression,
  guard: ReadGuard,
  aliases: Map<string, ts.Expression>,
  state: FailureState,
  seen: ReadonlySet<string> = new Set(),
): Truth {
  const node = unparen(expression);
  const text = node.getText();
  if (text === guard.data) return state.hasData;
  if (text === guard.failure) return state.failed;
  if (text === guard.loading) return state.retrying;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword) return false;
  if (ts.isIdentifier(node) && aliases.has(text) && !seen.has(text)) {
    const alias = aliases.get(text);
    if (alias) return truth(alias, guard, aliases, state, new Set([...seen, text]));
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const value = truth(node.operand, guard, aliases, state, seen);
    return value === undefined ? undefined : !value;
  }
  if (ts.isBinaryExpression(node)) {
    const left = truth(node.left, guard, aliases, state, seen);
    const right = truth(node.right, guard, aliases, state, seen);
    if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
      return left === false || right === false ? false : left === true && right === true ? true : undefined;
    if (node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
      return left === true || right === true ? true : left === false && right === false ? false : undefined;
  }
  if (ts.isCallExpression(node) && node.expression.getText() === 'Boolean' && node.arguments[0])
    return truth(node.arguments[0], guard, aliases, state, seen);
  return undefined;
}

/** Could this node render when this read has failed? Unknown conditions stay reachable. */
function reachable(
  node: ts.Node,
  scope: ts.Node,
  guard: ReadGuard,
  aliases: Map<string, ts.Expression>,
  state: FailureState,
): boolean {
  for (let child = node; child !== scope; child = child.parent) {
    const parent = child.parent;
    if (ts.isConditionalExpression(parent) && child !== parent.condition) {
      const value = truth(parent.condition, guard, aliases, state);
      if (value !== undefined && value !== (child === parent.whenTrue)) return false;
    }
    if (ts.isBinaryExpression(parent) && child === parent.right) {
      const value = truth(parent.left, guard, aliases, state);
      if (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && value === false)
        return false;
      if (parent.operatorToken.kind === ts.SyntaxKind.BarBarToken && value === true) return false;
    }
    if (ts.isIfStatement(parent) && child !== parent.expression) {
      const value = truth(parent.expression, guard, aliases, state);
      if (value !== undefined && value !== (child === parent.thenStatement)) return false;
    }
    // A prior unconditional return on this failure path hides all later JSX.
    if (ts.isBlock(parent)) {
      for (const statement of parent.statements) {
        if (statement.pos >= child.pos) break;
        if (ts.isReturnStatement(statement)) return false;
        if (ts.isIfStatement(statement) && truth(statement.expression, guard, aliases, state) === true) {
          const branch = statement.thenStatement;
          if (
            ts.isReturnStatement(branch) ||
            (ts.isBlock(branch) && branch.statements.some(ts.isReturnStatement))
          )
            return false;
        }
      }
    }
  }
  return true;
}

function readGuards(scope: ts.Node): ReadGuard[] {
  const guards: ReadGuard[] = [];
  for (const node of descendants(scope, ts.isVariableDeclaration)) {
    if (!ts.isVariableDeclaration(node) || !node.initializer || !ts.isCallExpression(node.initializer))
      continue;
    if (node.initializer.expression.getText() !== 'useClientRead') continue;
    if (ts.isIdentifier(node.name))
      guards.push({
        data: `${node.name.text}.data`,
        failure: `${node.name.text}.failure`,
        loading: `${node.name.text}.loading`,
      });
    if (ts.isObjectBindingPattern(node.name)) {
      const bindings = new Map(
        node.name.elements.map((binding) => [
          (binding.propertyName ?? binding.name).getText(),
          binding.name.getText(),
        ]),
      );
      const data = bindings.get('data');
      if (data)
        guards.push({
          data,
          failure: bindings.get('failure') ?? null,
          loading: bindings.get('loading') ?? null,
        });
    }
  }
  // Server-prop refreshes: the missing branch explicitly identifies a failed
  // read. These sentinels must not also decide an editor's lifetime.
  for (const node of descendants(scope, ts.isConditionalExpression)) {
    if (!ts.isConditionalExpression(node) || !hasReadError(node.whenFalse)) continue;
    const condition = unparen(node.condition);
    if (ts.isIdentifier(condition) || ts.isPropertyAccessExpression(condition))
      guards.push({ data: condition.getText(), failure: null, loading: null });
  }
  for (const node of descendants(scope, ts.isIfStatement)) {
    if (!ts.isIfStatement(node)) continue;
    const condition = unparen(node.expression);
    if (!ts.isPrefixUnaryExpression(condition) || condition.operator !== ts.SyntaxKind.ExclamationToken)
      continue;
    const data = unparen(condition.operand);
    const branch = node.thenStatement;
    const first = ts.isBlock(branch) && branch.statements.length === 1 ? branch.statements[0] : undefined;
    const returned = ts.isReturnStatement(branch)
      ? branch
      : first && ts.isReturnStatement(first)
        ? first
        : null;
    if (
      returned?.expression &&
      hasReadError(returned.expression) &&
      (ts.isIdentifier(data) || ts.isPropertyAccessExpression(data))
    )
      guards.push({ data: data.getText(), failure: null, loading: null });
  }
  return guards;
}

const FAILURE_STATES: readonly FailureState[] = [
  { hasData: false, retrying: false, failed: true },
  { hasData: false, retrying: true, failed: true },
  { hasData: true, retrying: false, failed: true },
  { hasData: true, retrying: true, failed: true },
];

function referencesOwnFailure(node: ts.Node, guard: ReadGuard, aliases: Map<string, ts.Expression>): boolean {
  return (
    descendants(node, (child) => {
      if (!ts.isExpression(child)) return false;
      const alias = ts.isIdentifier(child) ? aliases.get(child.text) : undefined;
      return child.getText() === guard.failure || alias?.getText() === guard.failure;
    }).length > 0
  );
}

/** An explicit failed-read branch that drops the entire region. */
function hidesFailure(scope: ts.Node, guard: ReadGuard, aliases: Map<string, ts.Expression>): boolean {
  return (
    descendants(scope, (node) => {
      if (!ts.isIfStatement(node) || !referencesOwnFailure(node.expression, guard, aliases)) return false;
      if (truth(node.expression, guard, aliases, { hasData: false, retrying: false, failed: true }) !== true)
        return false;
      const branch = node.thenStatement;
      const returned = ts.isBlock(branch) && branch.statements.length === 1 ? branch.statements[0] : branch;
      return (
        returned !== undefined &&
        ts.isReturnStatement(returned) &&
        returned.expression?.kind === ts.SyntaxKind.NullKeyword
      );
    }).length > 0
  );
}

/** Scan both current files and reduced regression fixtures. */
export function clientReadVisibilityFindings(
  file: string,
  text = readFileSync(resolve(repositoryRoot, file), 'utf8'),
): string[] {
  if (!/useClientRead|RegionLoadError/.test(text)) return [];
  const source = parseProductSource(file, text);
  const findings = new Set<string>();
  const visit = (scope: ts.Node): void => {
    // Async Server Components gate the initial reader/trigger. The server
    // failure checks own them; this scan judges mounted client render paths.
    const asyncReader =
      ts.canHaveModifiers(scope) &&
      ts.getModifiers(scope)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword);
    if (ts.isFunctionLike(scope) && 'body' in scope && scope.body && !asyncReader) {
      const body = scope.body;
      const aliases = localAliases(body);
      const errors = descendants(body, (node) => /^(RegionLoadError|SectionError)$/.test(jsxName(node)));
      const dialogs = descendants(body, (node) => /Dialog$/.test(jsxName(node)));
      const name = 'name' in scope && scope.name ? scope.name.getText() : '<anonymous>';
      for (const guard of readGuards(body)) {
        // A failure surface must be reachable both with and without retained data.
        const ownErrors = errors.filter((error) => referencesOwnFailure(error, guard, aliases));
        if (guard.failure && hidesFailure(body, guard, aliases))
          findings.add(`${file}::${name}::${guard.data}: failure branch renders nothing`);
        if (guard.failure && ownErrors.length > 0) {
          for (const state of FAILURE_STATES) {
            if (!ownErrors.some((error) => reachable(error, body, guard, aliases, state)))
              findings.add(
                `${file}::${name}::${guard.data}: failure/retry hidden ${state.hasData ? 'with' : 'without'} last data${state.retrying ? ' during retry' : ''}`,
              );
          }
        }
        for (const dialog of dialogs) {
          // Compare reachability with data present/absent. An independent open
          // flag remains unknown in both, so a kept opening snapshot passes.
          if (
            reachable(dialog, body, guard, aliases, { hasData: true, retrying: false, failed: false }) &&
            FAILURE_STATES.some((state) => !reachable(dialog, body, guard, aliases, state))
          )
            findings.add(`${file}::${name}::${guard.data}: failed refresh unmounts ${jsxName(dialog)}`);
        }
      }
    }
    ts.forEachChild(scope, visit);
  };
  visit(source);
  return [...findings];
}
