import { expect, test } from 'bun:test';
import {
  DOCUMENT_REGISTER_KIND,
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  JOB_VISIT_OUTCOME_KIND,
  MATERIAL_BOOKING_KIND,
  TIME_TRANSITION_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import { newMaterialPhone } from '../material/fixtures';
import { anna, quiet } from '../photos/fixtures';
import { settled } from '../session/fixtures';
import { app, DONE } from './fixtures';

const LINE = 'd0000000-0000-4000-8000-000000000001';
/** What the server must have of each kind before it lets the job be completed here. */
const GATES = {
  [TIME_TRANSITION_KIND]: 1,
  [DOCUMENT_REGISTER_KIND]: 1,
  [WORK_ARTIFACT_DRAFT_KIND]: 1,
  [MATERIAL_BOOKING_KIND]: 2,
};
const OPERATIONS = 6;

/**
 * A phone and a server with the gates of a visit: a photo is registered before its Arbeitsnachweis, a take
 * before its use, and all of it before „Erledigt“. The answer to operation number `breaksAt` is lost, and
 * with it the signal; 0 loses none.
 */
function phoneThatBreaks(breaksAt: number) {
  const phone = newMaterialPhone();
  const { server } = phone;
  let arrived = 0;
  const has = (wanted: string): number =>
    new Set(server.envelopes.filter(({ kind }) => kind === wanted).map(({ operationId }) => operationId))
      .size;
  const send = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    const batch = fieldSyncBatchSchema.safeParse(body).data;
    if (!batch || server.away) return phone.send(input, init);
    const { kind, operationId } = fieldSyncEnvelopeSchema.parse(batch.operations[0]);
    if (kind === JOB_VISIT_OUTCOME_KIND && Object.entries(GATES).some(([gate, count]) => has(gate) < count))
      return Response.json({ results: [{ operationId, outcome: 'conflict', code: 'completion_blocked' }] });
    // The end of the clock takes longest, so only the phone's own rule keeps it before the visit outcome.
    if (kind === TIME_TRANSITION_KIND) for (let turn = 0; turn < 60; turn += 1) await settled();
    if (server.away) throw new Error('no connection');
    arrived += 1;
    if (arrived !== breaksAt) return phone.send(input, init);
    const written = phone.send(input, init);
    server.away = true;
    await written;
    throw new Error('the answer was lost');
  };
  return { ...phone, send: Object.assign(send, { preconnect: () => undefined }) };
}

test('a visit captured without signal arrives in the order of the server’s gates, each part once, also over a restart in the middle', async () => {
  for (let breaksAt = 0; breaksAt <= OPERATIONS; breaksAt += 1) {
    const phone = phoneThatBreaks(breaksAt);
    const { server } = phone;
    const first = app(phone);
    await first.signIn('anna');
    server.away = true;
    await first.endClock();
    const written = await first.draft();
    await first.reports.finish(written);
    await first.book('take', LINE);
    await first.book('use', LINE);
    const id = await first.report(DONE);
    expect(server.envelopes).toEqual([]);

    // As the return of the network does.
    server.away = false;
    await first.send();
    await quiet();
    if (breaksAt > 0) {
      expect(server.envelopes, `broken at ${breaksAt}`).toHaveLength(breaksAt);
      first.session.setForeground(false);
      server.away = false;
    }
    const second = app(phone);
    await second.session.restore();
    await second.client.checkAccess();
    await quiet();

    const kinds = server.envelopes.map(({ kind }) => kind);
    expect(kinds.at(-1), `broken at ${breaksAt}`).toBe(JOB_VISIT_OUTCOME_KIND);
    expect(kinds).toContain(TIME_TRANSITION_KIND);
    expect(kinds.indexOf(TIME_TRANSITION_KIND)).toBeLessThan(kinds.indexOf(JOB_VISIT_OUTCOME_KIND));
    expect(kinds.indexOf(DOCUMENT_REGISTER_KIND)).toBeLessThan(kinds.indexOf(WORK_ARTIFACT_DRAFT_KIND));
    expect([...phone.material.booked.values()].map(({ action }) => action)).toEqual(['take', 'use']);
    expect([...server.drafts.values()]).toMatchObject([{ photos: [{ documentId: server.documents[0] }] }]);
    expect(new Set(second.reported().map(([operationId]) => operationId))).toEqual(new Set([id]));
    // Only the operation whose answer was lost goes again, under its id. The photo's bytes never do.
    expect(new Set(server.envelopes.map(({ operationId }) => operationId)).size).toBe(OPERATIONS);
    expect(server.envelopes).toHaveLength(breaksAt > 0 ? OPERATIONS + 1 : OPERATIONS);
    expect(server.asked.filter(({ what }) => what === 'PUT')).toHaveLength(1);
    expect(await second.unsent.count(anna)).toEqual([]);
    expect(await second.box.read(anna)).toEqual([]);
  }
});
