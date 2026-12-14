// wareneingang_vorschlagen's foreign-organization case for the boundary walk in
// ai-tool-boundaries.ts (werk-flow/werkflow-planning#544).
import assert from 'node:assert/strict';
import { tableRows } from './action-boundary-world';
import { IDS } from './ai-tool-world';
import type { AiTurnWorld } from './ai-turn-world';

/** The turn's call: the caller's Lieferschein line GC-22090, as lieferschein_lesen read it. */
export const RECEIPT = {
  name: 'wareneingang_vorschlagen',
  input: {
    datei: 1,
    positionen: [{ artikelnummer: 'GC-22090', menge: 2, einheit: 'VE', packungsinhalt: 10 }],
  },
} as const;

type Propose = (request?: {
  name: 'wareneingang_vorschlagen';
  input: Record<string, unknown>;
}) => Promise<{ status: number; output: string }>;

/**
 * Both organizations have an open order with the article: the card binds the caller's order,
 * and once that one is delivered the other's open order is not found.
 */
export async function onlyOwnOrderBound(world: AiTurnWorld, propose: Propose): Promise<void> {
  assert.equal((await propose()).status, 200);
  const bound = JSON.stringify(tableRows(world, 'ai_approvals').map((row) => row.arguments));
  assert.ok(bound.includes(IDS.order), "the card must bind the caller's order");
  assert.equal(bound.includes(IDS.foreignOrder), false, "another organization's order must stay out");
  const own = tableRows(world, 'inventory_purchase_orders').find((row) => row.id === IDS.order);
  assert.ok(own);
  own.state = 'geliefert';
  const { output } = await propose();
  own.state = 'bestellt';
  assert.match(output, /Keine offene Bestellung/, "another organization's open order must not be found");
  assert.deepEqual(tableRows(world, 'ai_approvals'), [], 'no card without an own open order');
  await unboundProposalFails(world, propose);
}

/**
 * A quantity that rounds to 0 at the stored 3 decimals fails the approval's binding: no card
 * waits, so the model must read that the change failed, never that it waits for the person.
 */
async function unboundProposalFails(world: AiTurnWorld, propose: Propose): Promise<void> {
  const [position] = RECEIPT.input.positionen;
  const { status, output } = await propose({
    ...RECEIPT,
    input: { ...RECEIPT.input, positionen: [{ ...position, menge: 0.00001 }] },
  });
  assert.equal(status, 200);
  assert.deepEqual(tableRows(world, 'ai_approvals'), [], 'a binding that fails must leave no approval');
  assert.equal(
    output,
    JSON.stringify({ type: 'json', value: { status: 'failed' } }),
    'the model must read a change without an approval as failed',
  );
}
