import ts from 'typescript';
import { parseProductSource } from './product-sources';
import { chainCalls, continuationCalls, stringValue } from './query-chains';
import type { ReadBoundFinding } from './script-read-bounds';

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
    if (!all.some(({ method }) => method === 'limit' || method === 'range')) return;
    for (const { method, call } of all) {
      if (!['lt', 'gt', 'lte', 'gte'].includes(method)) continue;
      const column = stringValue(call.arguments[0]);
      const value = call.arguments[1]?.getText(source) ?? '';
      if (!column || column === 'id' || !/before|after|cursor/i.test(value)) continue;
      if (!all.some((item) => item.method === 'order' && stringValue(item.call.arguments[0]) === column))
        continue;
      // sequence is unique only inside one thread, enforced by the database's
      // (thread_id, sequence) constraints. A global sequence cursor still fails.
      const threadSequence =
        stringValue(node.arguments[0]) === 'ai_thread_items' &&
        column === 'sequence' &&
        all.some((item) => item.method === 'eq' && stringValue(item.call.arguments[0]) === 'thread_id');
      if (threadSequence) continue;
      findings.push({
        line: source.getLineAndCharacterOfPosition(call.getStart(source)).line + 1,
        fix: `Cursor on ${column} can skip ties. Carry a unique tie-breaker column in both the order and the cursor predicate, for example (${column}, id).`,
      });
    }
  });
  return findings;
}
