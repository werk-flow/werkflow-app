import ts from 'typescript';
import { parseProductSource } from './product-sources';
import { chainCalls, continuationCalls, stringValue, unwrap } from './query-chains';
import type { ReadBoundFinding } from './script-read-bounds';

function hasThreadEquality(call: ts.CallExpression): boolean {
  let current = unwrap(chainCalls(call).top);
  while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
    const method = current.expression.name.text;
    if (
      stringValue(current.arguments[0]) === 'thread_id' &&
      (method === 'eq' || (method === 'filter' && stringValue(current.arguments[1]) === 'eq'))
    )
      return true;
    current = unwrap(current.expression.expression);
  }
  return false;
}

/** A scalar cursor must be unique in the filtered scope; ordering by id alone does not fix a timestamp boundary. */
export function cursorReadBounds(file: string, text: string): ReadBoundFinding[] {
  const source = parseProductSource(file, text);
  const findings: ReadBoundFinding[] = [];
  ts.forEachChild(source, function visit(node) {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    if (node.expression.name.text !== 'from') return;
    const { calls, top } = chainCalls(node);
    const all = [...calls, ...continuationCalls(top)];
    const pages = all.filter(({ method }) => method === 'limit' || method === 'range');
    if (!pages.length) return;
    for (const { method, call } of all) {
      const generic = method === 'filter';
      const comparison = generic ? stringValue(call.arguments[1]) : method;
      if (!comparison || !['lt', 'gt', 'lte', 'gte'].includes(comparison)) continue;
      const column = stringValue(call.arguments[0]);
      const value = call.arguments[generic ? 2 : 1]?.getText(source) ?? '';
      if (!column || column === 'id' || !/before|after|cursor/i.test(value)) continue;
      if (!all.some((item) => item.method === 'order' && stringValue(item.call.arguments[0]) === column))
        continue;
      // sequence is unique only inside one thread, enforced by the database's
      // (thread_id, sequence) constraints. A global sequence cursor still fails.
      const threadSequence =
        stringValue(node.arguments[0]) === 'ai_thread_items' &&
        column === 'sequence' &&
        (hasThreadEquality(node) || pages.every((page) => hasThreadEquality(page.call)));
      if (threadSequence) continue;
      findings.push({
        line: source.getLineAndCharacterOfPosition(call.getStart(source)).line + 1,
        fix: `Cursor on ${column} can skip ties. Carry a unique tie-breaker column in both the order and the cursor predicate, for example (${column}, id). See docs/technical/realtime-and-caching.md#add-a-list.`,
      });
    }
  });
  return findings;
}
