import { expect, test } from 'bun:test';
import { UPDATE_REQUIRED } from '@werkflow/contracts/outcomes';
import { ORGANIZATION, OTHER_ORGANIZATION, ANNA } from '../session/fixtures';
import { anna, app, ben, quiet } from '../photos/fixtures';
import { addOperation } from './operation-store';
import { answerOf } from './operations';

const KIND = 'some.kind';
const FIRST = 'e0000000-0000-4000-8000-000000000001';
const SECOND = 'e0000000-0000-4000-8000-000000000002';
const made = (operationId: string) => ({
  operationId,
  kind: KIND,
  capturedAt: '2026-12-24T12:00:00.000Z',
  payload: { text: 'Pumpe getauscht' },
});

/** Anna with signal and two operations in the box that nobody has sent yet. */
async function twoWaiting() {
  const running = app();
  await running.signIn('anna');
  await running.device.use(async (database) => {
    for (const id of [FIRST, SECOND]) await addOperation(database, anna, made(id));
  });
  running.phone.server.asked.length = 0;
  const waiting = async () =>
    (await running.box.read(anna)).map(({ operationId, state }) => [operationId, state]);
  return { ...running, waiting };
}
const answers = (outcome: string, code: string) =>
  Response.json({ results: [{ operationId: FIRST, outcome, code }] });

test('a refused operation stays for its person and holds no other one back', async () => {
  for (const [outcome, code] of [
    ['rejected', 'invalid'],
    ['conflict', 'version_conflict'],
    ['something', 'new'],
    ['retry', 'new_code'],
  ] as const) {
    const { phone, operations, waiting } = await twoWaiting();
    let first = true;
    phone.server.reply = () => (first ? ((first = false), answers(outcome, code)) : undefined);
    await operations.send();
    expect(await waiting()).toEqual([[FIRST, 'refused']]);
    await operations.send();
    expect(phone.server.asked).toHaveLength(2);
  }
});

test('an operation the server could not take now goes again unchanged, and the next one still goes', async () => {
  const { phone, operations, waiting } = await twoWaiting();
  let first = true;
  phone.server.reply = () => (first ? ((first = false), answers('retry', 'unavailable')) : undefined);
  await operations.send();
  expect(await waiting()).toEqual([[FIRST, 'waiting']]);
  await operations.send();
  expect(await waiting()).toEqual([]);
  expect(phone.server.envelopes.at(-1)).toMatchObject({
    ...made(FIRST),
    actorUserId: ANNA,
    organizationId: ORGANIZATION,
  });
});

test('an operation waits for its own organization, and behind a fault of the server', async () => {
  const passing = [
    () => answers('rejected', 'organization_mismatch'),
    () => Response.json({ outcome: 'something', code: 'new' }, { status: 500 }),
  ];
  for (const reply of passing) {
    const { phone, operations, waiting } = await twoWaiting();
    phone.server.reply = reply;
    await operations.send();
    expect((await waiting()).map(([, state]) => state)).toEqual(['waiting', 'waiting']);
  }
});

test('an unknown word needs the person, unless the server failed', () => {
  const word = { outcome: 'something', code: 'new' };
  expect(answerOf(word, 200).means).toBe('refused');
  expect(answerOf(word, 503).means).toBe('waiting');
});

test('without an answer the pass ends and nothing changes', async () => {
  for (const how of ['cut', 'lost'] as const) {
    const { phone, operations, waiting } = await twoWaiting();
    phone.server.reply = () => how;
    await operations.send();
    expect(phone.server.asked).toHaveLength(1);
    expect(await waiting()).toEqual([
      [FIRST, 'waiting'],
      [SECOND, 'waiting'],
    ]);
  }
});

test('an answer about another operation settles nothing', async () => {
  const { phone, operations, waiting } = await twoWaiting();
  phone.server.reply = () =>
    Response.json({ results: [{ operationId: null, outcome: 'accepted', code: 'accepted' }] });
  await operations.send();
  expect((await waiting()).map(([, state]) => state)).toEqual(['waiting', 'waiting']);
});

test('an app that is too old keeps every operation as it is', async () => {
  const { phone, operations, waiting } = await twoWaiting();
  phone.server.reply = () => Response.json(UPDATE_REQUIRED, { status: 426 });
  await operations.send();
  await quiet();
  expect(phone.server.asked).toHaveLength(1);
  expect((await waiting()).map(([, state]) => state)).toEqual(['waiting', 'waiting']);
});

test('only the live person’s operations of the organization they are in go out', async () => {
  const { phone, device, session, signIn, operations, box, client } = await twoWaiting();
  await device.use((database) =>
    addOperation(
      database,
      { ...anna, organizationId: OTHER_ORGANIZATION },
      made('e0000000-0000-4000-8000-000000000003'),
    ),
  );
  session.signOutHere();
  await signIn('ben');
  await operations.send();
  expect(phone.server.envelopes).toEqual([]);
  expect(await box.read(ben)).toEqual([]);
  session.signOutHere();
  await signIn('anna');
  await client.checkAccess();
  await quiet();
  expect(phone.server.envelopes.map(({ organizationId }) => organizationId)).toEqual([
    ORGANIZATION,
    ORGANIZATION,
  ]);
  expect(await box.read({ ...anna, organizationId: OTHER_ORGANIZATION })).toHaveLength(1);
});

test('backgrounding during the first operation leaves the next for the return', async () => {
  const { session, phone, operations, waiting, comeBack } = await twoWaiting();
  phone.server.reply = () => {
    session.setForeground(false);
    return undefined;
  };
  await operations.send();
  expect(phone.server.asked).toHaveLength(1);
  expect(await waiting()).toEqual([[SECOND, 'waiting']]);
  phone.server.reply = () => undefined;
  await comeBack();
  expect(await waiting()).toEqual([]);
});

test('only a recognized success pair for the operation can release its work', async () => {
  for (const [outcome, code] of [
    ['accepted', 'new_code'],
    ['replayed', 'accepted'],
    ['accepted', 'accepted'],
  ] as const) {
    const { phone, operations, waiting } = await twoWaiting();
    const whole = outcome === code;
    phone.server.reply = () =>
      whole ? Response.json({ operationId: SECOND, outcome, code }, { status: 400 }) : answers(outcome, code);
    await operations.send();
    expect(await waiting()).toEqual([
      [FIRST, 'refused'],
      [SECOND, whole ? 'refused' : 'waiting'],
    ]);
  }
});
