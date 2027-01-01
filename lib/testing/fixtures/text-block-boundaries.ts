// The real Textbaustein actions over the in-memory database: a field worker is
// refused before any database access, another organization's Textbaustein is
// neither changed nor archived, and Büro's save hands its own organization and
// actor to one database call. supabase/tests/offer_text_blocks.sql proves the
// grants, the versions and the history guard.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const ownId = '99a00000-0000-4000-8000-000000000001';
const foreignId = '99a00000-0000-4000-8000-000000000009';

const world = installActionWorld({
  offer_text_blocks: [
    { id: ownId, organization_id: ORGANIZATION_A, kind: 'einleitung', name: 'Einleitung', archived_at: null },
    { id: foreignId, organization_id: ORGANIZATION_B, kind: 'einleitung', name: 'Fremd', archived_at: null },
  ],
});
world.rpc = ({ name, args }) => {
  if (name === 'search_offer_text_block_options')
    return {
      data: { options: [{ id: ownId, name: 'Wartung', body: 'Brenner reinigen.' }], hasMore: false },
      error: null,
    };
  if (name !== 'save_offer_text_block') return { data: null, error: { message: `unexpected ${name}` } };
  if (args.p_organization_id !== ORGANIZATION_A || args.p_text_block_id === foreignId) {
    return { data: null, error: { code: 'P0001', message: 'text_block_not_found' } };
  }
  return {
    data: { textBlockId: ownId, version: 2, updatedAt: '2026-12-04T08:00:00.123456+00:00' },
    error: null,
  };
};
const revalidated: string[] = [];
mock.module('next/cache', () => ({
  updateTag: () => {},
  revalidatePath: (path: string) => revalidated.push(path),
  revalidateTag: () => {},
}));

const { saveTextBlock, setTextBlockArchived } = await import('@/lib/price-catalog/text-block-actions');

const saveInput = {
  organizationId: ORGANIZATION_A,
  textBlockId: ownId,
  expectedVersion: 1,
  attemptKey: '99b00000-0000-4000-8000-000000000001',
  kind: 'einleitung' as const,
  name: 'Einleitung Wartung',
  body: 'Vielen Dank für Ihre Anfrage.',
};

// A field worker never saves or archives a Textbaustein.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['saveTextBlock', () => saveTextBlock(saveInput)],
    ['setTextBlockArchived', () => setTextBlockArchived({ textBlockId: ownId, archived: true })],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

signInAs(world, 'buero');
const { readEntityOptions } = await import('@/lib/jobs/option-server');
for (const kind of ['einleitung', 'position'] as const) {
  const result = await readEntityOptions({
    organizationId: ORGANIZATION_A,
    kind: 'offer-text-blocks',
    purpose: `text-${kind}`,
    query: 'Wartung',
  });
  assert.equal(world.rpcCalls.at(-1)?.args.p_organization_id, ORGANIZATION_A);
  assert.equal(world.rpcCalls.at(-1)?.args.p_kind, kind);
  assert.equal(world.rpcCalls.at(-1)?.args.p_search, 'Wartung');
  assert.equal(world.rpcCalls.at(-1)?.args.p_offset, 0, 'the first match would be left out');
  assert.ok(result.success);
  // The picker lists it by its name; its text is what the editor copies.
  assert.deepEqual(
    result.options.map(({ value, label, description }) => ({ value, label, description })),
    [{ value: ownId, label: 'Wartung', description: 'Brenner reinigen.' }],
  );
}

// Bad input never reaches the database: an unknown kind, an empty text, a new one at a version.
await assertRefused(
  world,
  [
    ['saveTextBlock unknown kind', () => saveTextBlock(Object.assign({ ...saveInput }, { kind: 'gruss' }))],
    ['saveTextBlock empty text', () => saveTextBlock({ ...saveInput, body: '  ' })],
    ['saveTextBlock new at a version', () => saveTextBlock({ ...saveInput, textBlockId: null })],
    ['setTextBlockArchived bad id', () => setTextBlockArchived({ textBlockId: 'T-1', archived: true })],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// Another organization's Textbaustein is neither changed nor archived.
await assertRefused(
  world,
  [['saveTextBlock foreign', () => saveTextBlock({ ...saveInput, textBlockId: foreignId })]],
  { success: false, error: 'text_block_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [['setTextBlockArchived foreign', () => setTextBlockArchived({ textBlockId: foreignId, archived: true })]],
  { success: false, error: 'text_block_not_found' },
  'reads',
);

// A form rendered for another organization than the active one is refused before any write.
await assertRefused(
  world,
  [
    [
      'saveTextBlock other organization',
      () => saveTextBlock({ ...saveInput, organizationId: ORGANIZATION_B }),
    ],
  ],
  { success: false, error: 'organization_changed' },
  'reads',
);

// Büro saves in its own organization, as itself, in one database call, and archives its own.
world.rpcCalls.length = 0;
assert.deepEqual(await saveTextBlock(saveInput), {
  success: true,
  textBlockId: ownId,
  version: 2,
  updatedAt: '2026-12-04T08:00:00.123456+00:00',
});
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_actor_id]),
  [['save_offer_text_block', ORGANIZATION_A, CALLER_ID]],
);
const archivedAnswer = await setTextBlockArchived({ textBlockId: ownId, archived: true });
assert.ok(archivedAnswer.success && archivedAnswer.textBlockId === ownId);
assert.ok(
  typeof tableRows(world, 'offer_text_blocks').find((row) => row.id === ownId)?.archived_at === 'string',
);
assert.equal(tableRows(world, 'offer_text_blocks').find((row) => row.id === foreignId)?.archived_at, null);
assert.deepEqual(revalidated, ['/angebote/textbausteine', '/angebote/textbausteine']);
