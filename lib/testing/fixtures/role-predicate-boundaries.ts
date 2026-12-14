// Each role rule's predicate, false: every role a rule refuses drives the
// rule's sample Server Actions over the in-memory database, and the server
// refuses before it writes. The predicate says the same for that role, so a
// view that asks it never offers what the server refuses.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, installActionWorld, signInAs, type ActionWorld } from './action-boundary-world';
import { ROLE_PREDICATE_SAMPLES } from './role-predicate-samples';

process.env.AI_ORGANIZATION_IDS = ORGANIZATION_A;
const world = installActionWorld({});
const { ROLE_PRECHECKS } = await import('@/lib/ui/role-prechecks');
const REFUSALS = new Set(['not_authorized', 'forbidden']);

/** A module's export by name; a dynamic import is untyped until it is read here. */
function exportNamed(loaded: unknown, name: string): unknown {
  return typeof loaded === 'object' && loaded !== null
    ? Object.getOwnPropertyDescriptor(loaded, name)?.value
    : undefined;
}

/** Every write the world records: rows, database functions, Edge Functions and Auth deletions. */
function databaseState(world: ActionWorld): string {
  return JSON.stringify([world.tables, world.rpcCalls, world.functionCalls, world.deletedUserIds]);
}

function isRefusal(result: unknown): boolean {
  return (
    typeof result === 'object' &&
    result !== null &&
    'success' in result &&
    result.success === false &&
    'error' in result &&
    typeof result.error === 'string' &&
    REFUSALS.has(result.error)
  );
}

for (const rule of ROLE_PRECHECKS) {
  const predicate = exportNamed(await import(`@/${rule.predicate.module}`), rule.predicate.exportName);
  assert.equal(typeof predicate, 'function', `${rule.rule}: ${rule.predicate.exportName} is no function`);
  const samples = ROLE_PREDICATE_SAMPLES.filter((sample) => sample.rule === rule.rule);
  assert.ok(samples.length > 0, `${rule.rule} has no sample action`);
  for (const role of rule.refusedRoles) {
    assert.equal(
      typeof predicate === 'function' && predicate(role),
      false,
      `${rule.rule}: ${rule.predicate.exportName}(${role}) must be false`,
    );
    for (const sample of samples) {
      const action = exportNamed(await import(`@/${sample.module}`), sample.exportName);
      assert.equal(typeof action, 'function', `${sample.module} does not export ${sample.exportName}`);
      signInAs(world, role);
      const before = databaseState(world);
      let wrote = false;
      world.beforeNextWrite = () => {
        wrote = true;
      };
      const result: unknown = typeof action === 'function' ? await action(...sample.args) : null;
      world.beforeNextWrite = null;
      assert.ok(
        isRefusal(result),
        `${rule.rule}: ${sample.exportName} as ${role} answered ${JSON.stringify(result)}, not a refusal`,
      );
      assert.ok(!wrote, `${sample.exportName} as ${role} updated or deleted rows`);
      assert.equal(databaseState(world), before, `${sample.exportName} as ${role} reached the database`);
    }
  }
}
