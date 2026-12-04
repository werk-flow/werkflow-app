import ts from 'typescript';
import { liveOption, liveValueDeclaration } from './live-view-program';
import { stringValue, unwrap } from './query-chains';

/** Resolve subscription arrays without executing application code. Unsupported expressions fail closed. */
export function subscriptionTables(checker: ts.TypeChecker, root: ts.Expression | undefined): Set<string> {
  const seen = new Set<ts.Node>();
  const parameters = new Map<ts.Declaration, ts.Expression>();
  const union = (nodes: readonly ts.Expression[]): Set<string> =>
    new Set(nodes.flatMap((node) => [...values(node)]));
  function values(node: ts.Expression | undefined): Set<string> {
    if (!node || seen.has(node)) return new Set();
    seen.add(node);
    const value = unwrap(node);
    if (ts.isStringLiteralLike(value)) return new Set([value.text]);
    if (ts.isArrayLiteralExpression(value))
      return union(value.elements.map((e) => (ts.isSpreadElement(e) ? e.expression : e)));
    if (ts.isConditionalExpression(value)) return union([value.whenTrue, value.whenFalse]);
    if (ts.isElementAccessExpression(value)) {
      const object = liveValueDeclaration(checker, value.expression);
      if (object && ts.isVariableDeclaration(object) && object.initializer) {
        const literal = unwrap(object.initializer);
        if (ts.isObjectLiteralExpression(literal)) {
          const keyType = checker.getTypeAtLocation(value.argumentExpression);
          const key =
            stringValue(value.argumentExpression) ?? (keyType.isStringLiteral() ? keyType.value : undefined);
          if (key !== undefined) {
            const selected = liveOption(literal, key);
            if (!selected) throw new Error(`Unknown live-table key: ${key}`);
            return values(selected);
          }
          return union(tableMapValues(literal));
        }
      }
    }
    if (ts.isNewExpression(value) && value.expression.getText() === 'Set')
      return values(value.arguments?.[0]);
    if (ts.isCallExpression(value) && ts.isPropertyAccessExpression(value.expression)) {
      if (value.expression.name.text === 'flat') return values(value.expression.expression);
      if (value.expression.getText() === 'Object.values') {
        const argument = value.arguments[0];
        const object = argument && liveValueDeclaration(checker, argument);
        if (object && ts.isVariableDeclaration(object) && object.initializer) {
          const literal = unwrap(object.initializer);
          if (ts.isObjectLiteralExpression(literal)) return union(tableMapValues(literal));
        }
      }
    }
    const declaration = liveValueDeclaration(checker, ts.isCallExpression(value) ? value.expression : value);
    if (declaration && ts.isVariableDeclaration(declaration)) return values(declaration.initializer);
    if (declaration && ts.isParameter(declaration)) return values(parameters.get(declaration));
    if (
      ts.isCallExpression(value) &&
      declaration &&
      ts.isFunctionDeclaration(declaration) &&
      declaration.body
    ) {
      declaration.parameters.forEach((parameter, index) => {
        const argument = value.arguments[index];
        if (argument) parameters.set(parameter, argument);
      });
      const returns: ts.Expression[] = [];
      declaration.body.forEachChild(function visit(child) {
        if (ts.isReturnStatement(child) && child.expression) returns.push(child.expression);
        if (!ts.isFunctionLike(child)) ts.forEachChild(child, visit);
      });
      return union(returns);
    }
    throw new Error(
      `${node.getSourceFile().fileName}: declare live tables as literal arrays or shared array constants so their coverage can be checked`,
    );
  }
  return values(root);
}

function tableMapValues(literal: ts.ObjectLiteralExpression): ts.Expression[] {
  return literal.properties.flatMap((property) => {
    if (ts.isPropertyAssignment(property)) return [property.initializer];
    return ts.isShorthandPropertyAssignment(property) ? [property.name] : [];
  });
}
