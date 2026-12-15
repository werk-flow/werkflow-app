import { expect, test } from 'bun:test';
import ts from 'typescript';
import { listProductSources, parseProductSource } from './product-sources';
import { parsedSources, sourceOf } from './server-action-feedback-scan';

// check:changed scans {app,components,hooks,lib,packages}/**/*.{ts,tsx}
//
// Tier 2 for "another person's realtime change never moves what the user
// drags" (realtime-and-caching.md, "Feedback and stability"). The live
// primitives hold their event reads while a pointer is captured
// (lib/ui/interaction-hold.ts). A drag that follows the pointer on `window`
// or `document` without capturing it holds nothing by itself, so its module
// captures the pointer or calls `holdLiveUpdates` while the drag runs.

const DRAG_TARGETS = new Set(['window', 'document']);

function calls(source: ts.SourceFile, matches: (call: ts.CallExpression) => boolean): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node) && matches(node)) found = true;
    else ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function followsPointerOnWindow(call: ts.CallExpression): boolean {
  const callee = call.expression;
  const [event] = call.arguments;
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'addEventListener' &&
    ts.isIdentifier(callee.expression) &&
    DRAG_TARGETS.has(callee.expression.text) &&
    event !== undefined &&
    ts.isStringLiteral(event) &&
    event.text === 'pointermove'
  );
}

function holdsLiveUpdates(call: ts.CallExpression): boolean {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text === 'holdLiveUpdates';
  return ts.isPropertyAccessExpression(callee) && callee.name.text === 'setPointerCapture';
}

/** Modules whose drag follows the pointer on `window` or `document` and neither captures it nor holds. */
function unheldDrags(files: readonly string[]): string[] {
  return files.filter((file) => {
    const source = sourceOf(file);
    return calls(source, followsPointerOnWindow) && !calls(source, holdsLiveUpdates);
  });
}

test('a drag that follows the pointer on window captures it or holds live updates', () => {
  expect(unheldDrags(listProductSources())).toEqual([]);
});

test('the scan finds a planted drag that holds nothing and passes one that holds', () => {
  const unheld = 'components/probe/planted-drag.ts';
  const held = 'components/probe/planted-held-drag.ts';
  const drag = (start: string): string => `
    export function startDrag() {
      ${start}
      window.addEventListener('pointermove', () => {});
    }
  `;
  parsedSources.set(unheld, parseProductSource(unheld, drag('')));
  parsedSources.set(held, parseProductSource(held, drag("holdLiveUpdates(Symbol('drag'), true);")));
  try {
    expect(unheldDrags([unheld, held])).toEqual([unheld]);
  } finally {
    parsedSources.delete(unheld);
    parsedSources.delete(held);
  }
});
