// Rule test: a live view's reader returns what it learned and writes nothing itself.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { listProductSources, parseProductSource, repositoryRoot } from './product-sources';

// Tier 2 for the reader contract of hooks/use-live-view.ts: a read the view
// drops or aborts still completes, so whatever a reader writes while it runs
// applies even when its result never shows (the week's fallback targets, the
// clock's last read time). A reader returns its result, and anything it learned
// beyond its data goes in the result's `onCommit`. Whether a read is dropped
// depends on who asks for it, so a contract proves it only where a caller can
// drop the read; this scan holds for every reader.
//
// The scan reads the `read` function written inline in a `useLiveView({ … })`
// call, without the functions nested in it: `onCommit` and other callbacks run
// later or elsewhere. It flags an assignment to a ref's `.current` and a call of
// a state setter (`setFoo(…)`). Its limits: a reader that calls a named helper
// is not followed into it, and a write through another name (a `Map.set`, a
// module variable) stays a reviewer's call.

/**
 * Writes a reader may make, each with its reason: the clock records when the
 * newest read started, also a dropped one, so the shown clock never asks again
 * for a read already running (components/clock-state-provider.tsx).
 */
const ALLOWED_WRITES = new Set(['components/clock-state-provider.tsx readStartRef']);

const STATE_SETTER = /^set[A-Z]/;

function isFunctionLike(node: ts.Node): boolean {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node);
}

/** The `read` functions written inline in `useLiveView({ … })` calls. */
function inlineReaders(source: ts.SourceFile): ts.Node[] {
  const readers: ts.Node[] = [];
  ts.forEachChild(source, function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'useLiveView'
    ) {
      const options = node.arguments[0];
      for (const property of options && ts.isObjectLiteralExpression(options) ? options.properties : []) {
        if (property.name?.getText(source) !== 'read') continue;
        if (ts.isMethodDeclaration(property) && property.body) readers.push(property.body);
        if (ts.isPropertyAssignment(property) && isFunctionLike(property.initializer))
          readers.push(property.initializer);
      }
    }
    ts.forEachChild(node, visit);
  });
  return readers;
}

function isAssignment(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

/** Findings of one file: each write a reader makes while it runs. */
export function readerWriteFindings(file: string, text: string): string[] {
  const source = parseProductSource(file, text);
  const findings: string[] = [];
  const line = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  for (const reader of inlineReaders(source)) {
    const body = ts.isArrowFunction(reader) || ts.isFunctionExpression(reader) ? reader.body : reader;
    ts.forEachChild(body, function visit(node) {
      if (isFunctionLike(node)) return;
      if (
        ts.isBinaryExpression(node) &&
        isAssignment(node.operatorToken.kind) &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.name.text === 'current'
      ) {
        const target = node.left.expression.getText(source);
        if (!ALLOWED_WRITES.has(`${file} ${target}`))
          findings.push(`${file}:${line(node)} the reader writes ${target}.current`);
      }
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        STATE_SETTER.test(node.expression.text)
      )
        findings.push(`${file}:${line(node)} the reader calls ${node.expression.text}`);
      ts.forEachChild(node, visit);
    });
  }
  return findings;
}

test('every live view reader writes nothing while it runs', () => {
  const findings = listProductSources(['app', 'components', 'hooks']).flatMap((file) => {
    const text = readFileSync(resolve(repositoryRoot, file), 'utf8');
    return text.includes('useLiveView') ? readerWriteFindings(file, text) : [];
  });
  expect(
    findings,
    'Return what the read learned: write it in the result’s onCommit, which the view runs only when that result commits (hooks/use-live-view.ts).',
  ).toEqual([]);
});

test('the scan flags a write during the read and accepts one in onCommit', () => {
  const planted = readerWriteFindings(
    'components/planted.tsx',
    `const view = useLiveView({
      tables: [],
      read: async ({ signal }) => {
        const targets = await load(signal);
        if (!signal.aborted) fallbackRef.current = targets;
        setFailedFrom(1);
        return { ok: true, data: targets };
      },
    });`,
  );
  expect(planted).toEqual([
    'components/planted.tsx:5 the reader writes fallbackRef.current',
    'components/planted.tsx:6 the reader calls setFailedFrom',
  ]);
  const accepted = readerWriteFindings(
    'components/planted.tsx',
    `const view = useLiveView({
      tables: [],
      read: async ({ signal }) => {
        const targets = await load(signal);
        const onCommit = () => {
          fallbackRef.current = targets;
          setFailedFrom(1);
        };
        return { ok: true, data: targets, onCommit };
      },
    });`,
  );
  expect(accepted).toEqual([]);
});
