// The real note action of „Was WerkFlow KI sich merkt“ over the in-memory database
// (werk-flow/werkflow-planning#538): every role writes only its own note in the
// organization it is a member of, as itself; a foreign organization's id, a
// suspended member and a signed-out caller write nothing.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { sortedTable } from './in-memory-admin';

const world = installActionWorld({});
world.rpc = ({ name }) => {
  assert.equal(name, 'save_person_memory');
  return { data: 2, error: null };
};
const { savePersonMemory } = await import('@/lib/ai/memory/actions');
const save = (organizationId: string) =>
  savePersonMemory({ organizationId, expectedVersion: 1, content: 'Kurze Antworten, bitte.' });

async function assertRefused(error: string, organizationId: string = ORGANIZATION_A): Promise<void> {
  const calls = world.rpcCalls.length;
  assert.deepEqual(await save(organizationId), { success: false, error });
  assert.equal(world.rpcCalls.length, calls, `${error} still wrote a note`);
}

world.callerId = null;
await assertRefused('not_authenticated');

// A member of A names B, whose member they are not: refused, whatever the cookie says.
signInAs(world, 'employee');
world.activeOrganizationCookie = ORGANIZATION_B;
await assertRefused('not_a_member', ORGANIZATION_B);

signInAs(world, 'employee');
world.memberships = [{ orgId: ORGANIZATION_A, role: 'employee', accessState: 'suspended' }];
await assertRefused('not_a_member');

// Every role writes its own note in its own organization, never one the input names.
for (const role of ['admin', 'buero', 'employee'] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  assert.deepEqual(await save(ORGANIZATION_A), { success: true, version: 2 });
  assert.deepEqual(
    world.rpcCalls.map((call) => [call.args.p_organization_id, call.args.p_user_id]),
    [[ORGANIZATION_A, CALLER_ID]],
    `${role} must write their own note in their organization`,
  );
}

// A note over the cap never reaches the database.
signInAs(world, 'buero');
const calls = world.rpcCalls.length;
assert.deepEqual(
  await savePersonMemory({ organizationId: ORGANIZATION_A, expectedVersion: 1, content: 'ä'.repeat(1001) }),
  { success: false, error: 'invalid_input' },
);
assert.equal(world.rpcCalls.length, calls, 'a note over the cap must not be written');

// A version the retention job removed meanwhile is refused as gone, not as a changed note.
signInAs(world, 'buero');
world.rpc = () => ({ data: null, error: { message: 'ai_memory_version_not_found' } });
assert.deepEqual(
  await savePersonMemory({ organizationId: ORGANIZATION_A, expectedVersion: 3, restoreVersion: 1 }),
  { success: false, error: 'memory_version_gone' },
);

// The organization's memory (werk-flow/werkflow-planning#539): only Admin and Büro of the
// organization the page showed review a proposal or write a document, as themselves; an employee,
// a foreign organization's id and a suspended Büro member reach no database function.
const { decideOrganizationMemoryProposal, saveOrganizationMemory } = await import('@/lib/ai/memory/actions');
const PROPOSAL_ID = 'ae710000-0000-4000-8000-0000000000a1';
world.rpc = ({ name }) => ({ data: name === 'decide_organization_memory_proposal' ? 4 : 5, error: null });
const review = (organizationId: string) =>
  decideOrganizationMemoryProposal({ organizationId, proposalId: PROPOSAL_ID, approve: true });
const write = (organizationId: string) =>
  saveOrganizationMemory({ organizationId, document: 'regeln', expectedVersion: 3, content: 'Erst spülen.' });

async function assertOrganizationRefused(
  error: string,
  organizationId: string = ORGANIZATION_A,
): Promise<void> {
  const calls = world.rpcCalls.length;
  assert.deepEqual(await review(organizationId), { success: false, error });
  assert.deepEqual(await write(organizationId), { success: false, error });
  assert.equal(world.rpcCalls.length, calls, `${error} still reached the organization memory`);
}

signInAs(world, 'employee');
await assertOrganizationRefused('not_authorized');

signInAs(world, 'buero');
world.activeOrganizationCookie = ORGANIZATION_B;
await assertOrganizationRefused('not_a_member', ORGANIZATION_B);

signInAs(world, 'buero');
world.memberships = [{ orgId: ORGANIZATION_A, role: 'buero', accessState: 'suspended' }];
await assertOrganizationRefused('not_a_member');

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  assert.deepEqual(await review(ORGANIZATION_A), { success: true, version: 4 });
  assert.deepEqual(await write(ORGANIZATION_A), { success: true, version: 5 });
  assert.deepEqual(
    world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_user_id]),
    [
      ['decide_organization_memory_proposal', ORGANIZATION_A, CALLER_ID],
      ['save_organization_memory', ORGANIZATION_A, CALLER_ID],
    ],
    `${role} must review and write as themselves in their organization`,
  );
}

// A document over the 2,000 bytes a turn loads never reaches the database; a decided proposal is gone.
signInAs(world, 'admin');
const before = world.rpcCalls.length;
assert.deepEqual(
  await saveOrganizationMemory({
    organizationId: ORGANIZATION_A,
    document: 'betrieb',
    expectedVersion: 1,
    content: 'ä'.repeat(1001),
  }),
  { success: false, error: 'invalid_input' },
);
assert.equal(world.rpcCalls.length, before, 'a document over the cap must not be written');
world.rpc = () => ({ data: null, error: { message: 'ai_memory_proposal_not_found' } });
assert.deepEqual(await review(ORGANIZATION_A), { success: false, error: 'proposal_gone' });

// Before approval the office must see every waiting proposal, the next to expire first and two for one
// document included, and which instruction a proposed rule replaces.
const { readOrganizationMemoryPage } = await import('@/lib/ai/memory/organization-memory');
const { resolveActionContext } = await import('@/lib/org/action-context');
const caller = await resolveActionContext();
assert.ok(caller.success);
const keptVersion = (version: number, source: string, content: string) => ({
  version,
  source,
  content,
  created_at: `2026-12-0${version}T10:00:00Z`,
});
/** A document with a version of each source, which its page shows newest first and takes back. */
const savedDocument = (document: string, userId: string | null, text: string) => ({
  organization_id: ORGANIZATION_A,
  document,
  user_id: userId,
  content: `${text} 3`,
  version: 3,
  ai_memory_versions: [
    keptVersion(1, 'person', `${text} 1`),
    keptVersion(3, 'revert', `${text} 3`),
    keptVersion(2, 'ki', `${text} 2`),
  ],
});
const shownDocument = (text: string) => ({
  content: `${text} 3`,
  version: 3,
  versions: [
    { version: 3, source: 'revert', content: `${text} 3`, createdAt: '2026-12-03T10:00:00Z' },
    { version: 2, source: 'ki', content: `${text} 2`, createdAt: '2026-12-02T10:00:00Z' },
    { version: 1, source: 'person', content: `${text} 1`, createdAt: '2026-12-01T10:00:00Z' },
  ],
});
world.tables.ai_memories = [
  savedDocument('person', CALLER_ID, 'Notiz'),
  savedDocument('betrieb', null, 'Betrieb'),
  savedDocument('regeln', null, 'Regel'),
];
world.tables.ai_memory_proposals = sortedTable([
  {
    id: 'ae710000-0000-4000-8000-0000000000a2',
    organization_id: ORGANIZATION_A,
    document: 'betrieb',
    change: { aktion: 'hinzufuegen', neu: 'Samstags geschlossen.' },
    expires_at: '2099-01-02T00:00:00Z',
  },
  {
    id: 'ae710000-0000-4000-8000-0000000000a3',
    organization_id: ORGANIZATION_A,
    document: 'regeln',
    change: { aktion: 'hinzufuegen', neu: 'Vor dem Termin anrufen.' },
    expires_at: '2098-12-31T00:00:00Z',
  },
  {
    id: PROPOSAL_ID,
    organization_id: ORGANIZATION_A,
    document: 'regeln',
    change: { aktion: 'ersetzen', alt: 'Vor Ort Schuhe aus.', neu: 'Überschuhe tragen.' },
    expires_at: '2099-01-01T00:00:00Z',
  },
]);
const page = await readOrganizationMemoryPage(caller.context);
assert.ok(page !== 'load_failed');
assert.deepEqual(
  page.proposals.map(({ document, alt, neu }) => [document, alt, neu]),
  [
    ['regeln', null, 'Vor dem Termin anrufen.'],
    ['regeln', 'Vor Ort Schuhe aus.', 'Überschuhe tragen.'],
    ['betrieb', null, 'Samstags geschlossen.'],
  ],
);

// Every kept version can be taken back, whoever wrote it: in the organization's documents and in the person's own note.
const { readOwnPersonMemory } = await import('@/lib/ai/memory/person-memory');
assert.deepEqual(page.documents, { betrieb: shownDocument('Betrieb'), regeln: shownDocument('Regel') });
assert.deepEqual(await readOwnPersonMemory(caller.context), shownDocument('Notiz'));
