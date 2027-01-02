// Rule test: the field page and its client-owned material lines refresh independently.
// check:changed scans components/auftraege/work-pack/field-live-overview.tsx components/inventar/job-materials-section.tsx
import { expect, test } from 'bun:test';
import { liveSubscriptionAt } from './live-subscriptions';
import { liveViewProgram } from './live-view-program';
import { repositorySources } from './module-imports';

const overview = 'components/auftraege/work-pack/field-live-overview.tsx';
const materials = 'components/inventar/job-materials-section.tsx';
const files = [overview, materials];
const program = liveViewProgram(files, (file) => (files.includes(file) ? repositorySources(file) : null));

test.each([
  [overview, 'useRealtimeRouterRefresh', 'work_handover_packages'],
  [overview, 'useRealtimeRouterRefresh', 'job_instruction_item_evidence_fulfillments'],
  [materials, 'useLiveView', 'job_equipment_signals'],
] as const)('%s refreshes through %s on %s', (file, hook, table) => {
  const source = program.getSourceFile(file);
  const listens = source?.forEachChild(function visit(node): boolean | undefined {
    const view = liveSubscriptionAt(program.getTypeChecker(), node);
    if (view?.hook === hook && view.tables.has(table)) return true;
    return node.forEachChild(visit);
  });
  expect(listens).toBe(true);
});
