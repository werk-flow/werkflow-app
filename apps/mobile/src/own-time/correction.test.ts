import { expect, test } from 'bun:test';
import { fieldSyncBatchSchema, fieldSyncEnvelopeSchema } from '@werkflow/contracts/operations';
import type { createFieldSyncClient } from '../api/field-sync-client';
import { ANNA, ORGANIZATION } from '../session/fixtures';
import { checkedInput, recordedInput, sendCorrection } from './correction';
import { correctionPayload } from './correction-payload';
import { EMPLOYEE_RECORD, ownEntryOf } from './fixtures';

const REASON = 'War bis halb acht da.';
const entry = ownEntryOf('clock_out', '2026-12-22T06:24:31.000Z');

test('the form opens with the recorded Berlin time, and any way to type a time names the same one', () => {
  expect(recordedInput(entry)).toEqual({ day: '2026-12-22', time: '07:24', reason: '' });
  for (const time of ['07:30', '7:30', '730', '0730', '7.30', ' 07 30 '])
    expect(checkedInput(entry, { day: '2026-12-22', time, reason: ` ${REASON} ` }), time).toEqual({
      correction: { timestamp: '2026-12-22T06:30:00.000Z', reason: REASON },
      problems: null,
    });
});

test('a missing, an impossible and the recorded time are named, and so is a missing reason', () => {
  const problems = (time: string, reason = REASON, day = '2026-12-22') =>
    checkedInput(entry, { day, time, reason }).problems;
  for (const time of ['', '7', '12', '24:00', '07:60', 'acht'])
    expect(problems(time), time).toEqual({ time: 'missing' });
  expect(problems('0724')).toEqual({ time: 'unchanged' });
  expect(problems('0724', REASON, '2026-12-21')).toBeNull();
  expect(problems('0730', ' x ')).toEqual({ reason: 'missing' });
  expect(problems('', '')).toEqual({ time: 'missing', reason: 'missing' });
});

test('in the repeated autumn hour a time keeps the side of the recorded one', () => {
  for (const [recorded, changed] of [
    ['2026-10-25T00:10:00.000Z', '2026-10-25T00:40:00.000Z'],
    ['2026-10-25T01:10:00.000Z', '2026-10-25T01:40:00.000Z'],
  ] as const) {
    const input = { day: '2026-10-25', time: '0240', reason: REASON };
    expect(checkedInput(ownEntryOf('clock_in', recorded), input).correction?.timestamp).toBe(changed);
  }
});

const binding = { userId: ANNA, organizationId: ORGANIZATION, generation: 1, signIn: 1 };
const OPERATION = 'e0000000-0000-4000-8000-000000000001';
type Reply = { outcome: string; code: string; operationId?: string } | 'offline' | 'failed' | 'ended';
/** Sends a correction to a server that answers `reply`. */
async function send(reply: Reply) {
  const server = { sent: '', checks: 0 };
  const request: ReturnType<typeof createFieldSyncClient>['request'] = async (_, { body = '' }, schema) => {
    server.sent = body;
    if (typeof reply === 'string') return { kind: reply };
    return { kind: 'ok', value: schema.parse({ results: [{ operationId: OPERATION, later: 1, ...reply }] }) };
  };
  const checkAccess = async () => void (server.checks += 1);
  const correction = { factId: 'new-end', timestamp: '2026-12-22T06:30:00.000Z', reason: REASON };
  const payload = correctionPayload(entry, EMPLOYEE_RECORD, correction);
  const result = await sendCorrection({ request, checkAccess }, binding, OPERATION, payload);
  return { ...server, result };
}

test('it goes out as one operation of the person in their organization', async () => {
  const { sent } = await send({ outcome: 'accepted', code: 'accepted' });
  const [operation] = fieldSyncBatchSchema.parse(JSON.parse(sent)).operations;
  expect(fieldSyncEnvelopeSchema.parse(operation)).toMatchObject({
    operationId: OPERATION,
    kind: 'time.correction_request',
    organizationId: ORGANIZATION,
    actorUserId: ANNA,
    payload: { kind: 'edit', source: entry.correctionSource, subjectEmployeeRecordId: EMPLOYEE_RECORD },
  });
});

test('each answer of the server means one thing to the person', async () => {
  for (const [outcome, code, result] of [
    ['accepted', 'accepted', 'filed'],
    ['replayed', 'replayed', 'filed'],
    ['conflict', 'version_conflict', 'changed'],
    ['conflict', 'office_changed', 'changed'],
    ['rejected', 'closed_period', 'closed_period'],
    ['rejected', 'invalid', 'invalid'],
    ['rejected', 'forbidden', 'forbidden'],
    ['rejected', 'idempotency_conflict', 'earlier_stands'],
    ['rejected', 'a_later_code', 'failed'],
    ['retry', 'unavailable', 'failed'],
  ] as const)
    expect((await send({ outcome, code })).result, code).toBe(result);
  for (const kind of ['offline', 'failed', 'ended'] as const) expect((await send(kind)).result).toBe(kind);
  // The answer to another operation says nothing about this one.
  expect((await send({ outcome: 'accepted', code: 'accepted', operationId: ANNA })).result).toBe('failed');
});

test('a session that is no longer the person’s is asked about', async () => {
  for (const code of ['unauthenticated', 'organization_mismatch'])
    expect(await send({ outcome: 'rejected', code }), code).toMatchObject({ result: 'failed', checks: 1 });
});
