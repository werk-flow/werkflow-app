import { expect, test } from 'bun:test';
import { fieldJobDocumentsSchema } from '@werkflow/contracts/work-pack';
import type { Answer } from '../api/field-sync-client';
import { ANNA, memoryVault, scriptedAuth, tokensOf } from '../session/fixtures';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { createDocumentOpener } from './documents';

const JOB = 'c0000000-0000-4000-8000-000000000001';
const list = {
  items: [{ id: 'plan', name: 'Plan.pdf', signedUrl: 'https://files.example.test/plan?token=1' }],
  overflow: false,
};

/** Anna, whose server answers the documents with `answer`, on a phone that can open an address or not. */
async function openerWith(answer: Answer<unknown>, { opens = true, leaves = false, closes = false } = {}) {
  const { auth } = scriptedAuth({
    signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'token') }),
  });
  const session = createSession({ store: createSessionStore(memoryVault().vault), auth });
  await session.signIn('anna@example.test', 'x');
  const did: string[] = [];
  const access = Symbol();
  let isShown = true;
  const opener = createDocumentOpener({
    session,
    request: async (_, { path }, schema) => {
      did.push(path);
      if (leaves) session.signOutHere();
      if (closes) isShown = false;
      return answer.kind === 'ok' ? { kind: 'ok', value: schema.parse(answer.value) } : answer;
    },
    packs: {
      dayVersion: () => '1',
      documentAccess: () => access,
      refuse: async (jobId, version) => void did.push(`refuse ${jobId} of day ${version}`),
      reload: async (jobId) => void did.push(`reload ${jobId}`),
    },
    openAddress: async (address) => {
      did.push(address);
      if (!opens) throw new Error('No app opens it.');
    },
  });
  return { did, open: (jobId: string, id: string) => opener(jobId, id, () => isShown) };
}
const asked = `/api/field-sync/v1/jobs/${JOB}/documents`;

test('a tap asks for the address of that document and opens it', async () => {
  const { did, open } = await openerWith({ kind: 'ok', value: list });
  expect(await open(JOB, 'plan')).toBeNull();
  expect(did).toEqual([asked, fieldJobDocumentsSchema.parse(list).items[0]?.signedUrl ?? '']);
});

test('without signal, a server that fails and a phone that cannot open it are named', async () => {
  expect(await (await openerWith({ kind: 'offline' })).open(JOB, 'plan')).toBe('offline');
  expect(await (await openerWith({ kind: 'failed' })).open(JOB, 'plan')).toBe('failed');
  const update = {
    kind: 'refused',
    status: 426,
    verdict: { outcome: 'retry', code: 'update_required' },
  } as const;
  expect(await (await openerWith(update)).open(JOB, 'plan')).toBe('failed');
  expect(await (await openerWith({ kind: 'ok', value: list }, { opens: false })).open(JOB, 'plan')).toBe(
    'failed',
  );
});

test('only a missing document reloads the pack, a job refusal hides it immediately', async () => {
  const forbidden = {
    kind: 'refused',
    status: 403,
    verdict: { outcome: 'rejected', code: 'forbidden' },
  } as const;
  for (const answer of [forbidden, { kind: 'ok', value: { items: [], overflow: false } } as const]) {
    const { did, open } = await openerWith(answer);
    expect(await open(JOB, 'plan')).toBe('gone');
    expect(did).toEqual([asked, answer.kind === 'refused' ? `refuse ${JOB} of day 1` : `reload ${JOB}`]);
  }
});

test('nothing opens for a person who left while the server answered', async () => {
  const { did, open } = await openerWith({ kind: 'ok', value: list }, { leaves: true });
  expect(await open(JOB, 'plan')).toBeNull();
  expect(did).toEqual([asked]);
});

test('a late address opens nothing after the person closed the visit', async () => {
  const { did, open } = await openerWith({ kind: 'ok', value: list }, { closes: true });
  expect(await open(JOB, 'plan')).toBeNull();
  expect(did).toEqual([asked]);
});
