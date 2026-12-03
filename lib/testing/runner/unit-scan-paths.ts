import { dirname, isAbsolute, relative, resolve } from 'node:path';
import ts from 'typescript';

function literalPath(node: ts.Node | undefined): string | undefined {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

function resolveScanRoot(
  node: ts.Expression,
  source: ts.SourceFile,
  repositoryRoot: string,
): string | undefined {
  const literal = literalPath(node);
  if (literal !== undefined) return resolve(repositoryRoot, literal);
  if (ts.isIdentifier(node)) {
    // The test can name a top-level constant for the directory containing its inputs.
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Const) === 0)
        continue;
      for (const { name, initializer } of statement.declarationList.declarations)
        if (ts.isIdentifier(name) && name.text === node.text && initializer && !ts.isIdentifier(initializer))
          return resolveScanRoot(initializer, source, repositoryRoot);
    }
    return undefined;
  }
  if (!ts.isCallExpression(node) || node.expression.getText(source) !== 'resolve') return undefined;
  const [base, ...parts] = node.arguments;
  if (base?.getText(source) !== 'import.meta.dir') return undefined;
  const segments: string[] = [];
  for (const part of parts) {
    const segment = literalPath(part);
    if (segment === undefined) return undefined;
    segments.push(segment);
  }
  return resolve(repositoryRoot, dirname(source.fileName), ...segments);
}

function scanRoot(
  options: ts.Expression | undefined,
  source: ts.SourceFile,
  repositoryRoot: string,
): string | undefined {
  if (options === undefined) return repositoryRoot;
  if (ts.isStringLiteralLike(options)) return resolve(repositoryRoot, options.text);
  if (!ts.isObjectLiteralExpression(options)) return undefined;
  let cwd: ts.Expression | undefined;
  for (const option of options.properties) {
    if (!ts.isPropertyAssignment(option) || ts.isComputedPropertyName(option.name)) return undefined;
    if (option.name.getText(source) === 'cwd' || literalPath(option.name) === 'cwd') cwd = option.initializer;
  }
  return cwd ? resolveScanRoot(cwd, source, repositoryRoot) : repositoryRoot;
}

/** Files named by a literal Bun glob whose scan directory can be read from the test. */
export function unitScanMatches(input: {
  test: string;
  source: string;
  files: readonly string[];
  repositoryRoot: string;
}): boolean {
  if (!input.source.includes('Bun.Glob') || !/\.scan(?:Sync)?\s*\(/.test(input.source)) return false;
  const source = ts.createSourceFile(input.test, input.source, ts.ScriptTarget.Latest);
  const visit = (node: ts.Node): boolean => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { name, expression } = node.expression;
      if ((name.text === 'scanSync' || name.text === 'scan') && ts.isNewExpression(expression)) {
        const pattern = literalPath(expression.arguments?.[0]);
        if (expression.expression.getText(source) === 'Bun.Glob' && pattern !== undefined) {
          const root = scanRoot(node.arguments[0], source, input.repositoryRoot);
          if (root === undefined) return false;
          const glob = new Bun.Glob(pattern);
          return input.files.some((file) => {
            const path = relative(root, resolve(input.repositoryRoot, file)).replaceAll('\\', '/');
            return path !== '..' && !path.startsWith('../') && !isAbsolute(path) && glob.match(path);
          });
        }
      }
    }
    return ts.forEachChild(node, (child) => visit(child) || undefined) === true;
  };
  return visit(source);
}
