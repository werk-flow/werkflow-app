// Rule test: the React Compiler memoizes the WerkFlow KI chat's timeline, thread list and page
// (werk-flow/werkflow-planning#537, brief non-negotiable 3), and nothing else yet. It runs in
// annotation mode (lib/react-compiler.ts): a component or hook compiles when its body declares
// 'use memo' (the compiler ignores the directive at module level). Each component and hook of the
// chat modules declares it, and the modules import no hand-written memoization, so a finished
// message keeps its render because the compiler kept it. A declaration anywhere else would widen
// the compiler without the measured change the whole app needs.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

import { listProductSources, parseProductSource, repositoryRoot } from './product-sources';

/** The chat components the compiler memoizes. */
const COMPILED_CHAT_MODULES = [
  'components/ki/ki-chat.tsx',
  'components/ki/ki-file-card.tsx',
  'components/ki/ki-panel.tsx',
  'components/ki/ki-rows.tsx',
  'components/ki/ki-thread-list.tsx',
  'components/ki/ki-timeline.tsx',
  'components/ki/use-thread-prefetch.ts',
  'components/ki/use-virtual-timeline.ts',
];

const HAND_MEMO = new Set(['memo', 'useMemo', 'useCallback']);

/** Whether a body's prologue declares 'use memo'. */
function bodyDeclaresUseMemo(body: ts.Block): boolean {
  for (const statement of body.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === 'use memo') return true;
  }
  return false;
}

/** The module's top-level components and hooks that do not declare 'use memo'. */
function uncompiled(source: ts.SourceFile): string[] {
  return source.statements.flatMap((statement) =>
    ts.isFunctionDeclaration(statement) &&
    statement.name &&
    statement.body &&
    /^(?:[A-Z]|use[A-Z])/.test(statement.name.text) &&
    !bodyDeclaresUseMemo(statement.body)
      ? [statement.name.text]
      : [],
  );
}

/** Whether any function of a module declares 'use memo'. */
function declaresUseMemo(node: ts.Node): boolean {
  if (
    ts.isExpressionStatement(node) &&
    ts.isStringLiteral(node.expression) &&
    node.expression.text === 'use memo'
  )
    return true;
  return ts.forEachChild(node, declaresUseMemo) ?? false;
}

/** The names the module imports from 'react'. */
function reactImports(source: ts.SourceFile): string[] {
  return source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement)) return [];
    if (!ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== 'react')
      return [];
    const bindings = statement.importClause?.namedBindings;
    return bindings && ts.isNamedImports(bindings)
      ? bindings.elements.map((element) => (element.propertyName ?? element.name).text)
      : [];
  });
}

test('each component and hook of the chat modules declares use memo, and none memoizes by hand', () => {
  const offenders = COMPILED_CHAT_MODULES.flatMap((file) => {
    const source = parseProductSource(file);
    const problems = uncompiled(source).map((name) => `${file}: ${name} does not declare 'use memo'`);
    const memo = reactImports(source).filter((name) => HAND_MEMO.has(name));
    if (memo.length > 0) problems.push(`${file}: imports ${memo.join(', ')}`);
    return problems;
  });
  expect(offenders, 'the React Compiler memoizes the chat; drop the hand-written memoization').toEqual([]);
});

test('no module outside the chat declares use memo', () => {
  const compiled = listProductSources().filter((file) => {
    const text = readFileSync(resolve(repositoryRoot, file), 'utf8');
    return text.includes('use memo') && declaresUseMemo(parseProductSource(file, text));
  });
  expect(compiled, 'compiling more of the app is its own measured change').toEqual(COMPILED_CHAT_MODULES);
});
