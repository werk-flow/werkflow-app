import { createAdminClient } from '../../golden/support/db/shared';
import { countSessions, recordedOperation } from '../../golden/support/db/time-operations';
import type { TestUser } from '../../golden/support/world';
import { expect, test } from '../support/fixtures';
import { closeCurrentMonth, reopenCurrentMonth } from '../support/offline-visit';
import { expectVerdictPastThePhone, setAccess, startReplayPhone } from '../support/replay-phone';

// The phone's time outbox against the real server (decision records 0010 and 0013,
// werk-flow/werkflow-planning#700): whatever happens between the tap and the send, the server records
// each time once, for the person who tapped, in their organization and at the time of the tap.

async function join(organizationId: string, user: TestUser): Promise<void> {
  await createAdminClient()
    .from('organization_members')
    .insert({ organization_id: organizationId, user_id: user.id, role: 'employee' })
    .throwOnError();
}

test('the phone sends each time once, for the person who tapped and in their organization @AUDIT-SECURITY-PHONE-OUTBOX', async ({
  world,
  baseURL,
}) => {
  if (!baseURL) throw new Error('The replay needs the app origin.');
  const anna = world.users.employee;
  const ben = world.removableEmployee;
  const home = world.orgId;
  const elsewhere = world.outsider.orgId;
  await join(elsewhere, anna);
  const phone = startReplayPhone(baseURL);

  /** What the server must hold of an event: the tap's person, organization and time. */
  const recordedAs = (person: TestUser, organization: string, capturedAt: string | undefined) => ({
    actor: person.id,
    organization,
    capturedAt,
    session: expect.objectContaining({ person: person.id, organization }),
  });
  try {
    await test.step('a lost answer: the resend is the same operation, and one session stands', async () => {
      expect(await phone.signIn(anna)).toBe('signed_in');
      expect(await phone.choose(home)).toBe('chosen');
      const before = await countSessions(anna.id);
      await phone.network('answers-lost');
      const start = await phone.tap('start');
      await phone.send();
      const [waiting] = await phone.held(anna.id, home);
      expect(waiting).toMatchObject({ operationId: start, verdict: null });
      const recorded = await recordedOperation(start);
      expect(recorded).toEqual(recordedAs(anna, home, waiting?.capturedAt));
      await phone.network('on');
      await phone.send();
      expect(await phone.held(anna.id, home)).toEqual([]);
      expect(await recordedOperation(start)).toEqual(recorded);
      const end = await phone.tap('end');
      await phone.send();
      expect(await countSessions(anna.id)).toBe(before + 1);
      const ended = await recordedOperation(end);
      expect(ended).not.toBeNull();
      expect(ended?.session.endedAt).toBe(ended?.capturedAt);
    });

    await test.step('a shared phone: the next person never sends them, and the server refuses them under their token', async () => {
      await phone.network('off');
      const annas = await phone.tap('start');
      await phone.leave();
      await phone.network('on');
      const before = await countSessions(ben.id);
      expect(await phone.signIn(ben)).toBe('signed_in');
      await phone.send();
      const [event] = await phone.held(anna.id, home);
      expect(event).toMatchObject({ operationId: annas, verdict: null });
      await expectVerdictPastThePhone(baseURL, ben, home, event, {
        outcome: 'retry',
        code: 'unauthenticated',
      });
      expect(await recordedOperation(annas)).toBeNull();
      expect(await countSessions(ben.id)).toBe(before);

      const bens = await phone.tap('start');
      await phone.tap('end');
      await phone.send();
      expect((await recordedOperation(bens))?.actor).toBe(ben.id);
      await phone.leave();
      await phone.signIn(anna);
      await phone.choose(home);
      expect(await recordedOperation(annas)).toEqual(recordedAs(anna, home, event?.capturedAt));
      await phone.tap('end');
      await phone.send();
      expect(await phone.held(anna.id, home)).toEqual([]);
    });

    await test.step('another organization: the event waits for its own, on the phone and at the server', async () => {
      await phone.network('off');
      const start = await phone.tap('start');
      await phone.network('on');
      // The choice itself sends what is due in the new organization, and this event is not.
      expect(await phone.choose(elsewhere)).toBe('chosen');
      await phone.send();
      const [event] = await phone.held(anna.id, home);
      expect(event).toMatchObject({ operationId: start, verdict: null });
      await expectVerdictPastThePhone(baseURL, anna, elsewhere, event, {
        outcome: 'rejected',
        code: 'organization_mismatch',
      });
      expect(await recordedOperation(start)).toBeNull();
      expect(await phone.choose(home)).toBe('chosen');
      expect(await recordedOperation(start)).toEqual(recordedAs(anna, home, event?.capturedAt));
      await phone.tap('end');
      await phone.send();
    });

    await test.step('a suspended access: nothing is recorded, and the event stays unmarked until the person is back', async () => {
      await phone.network('off');
      const start = await phone.tap('start');
      await setAccess(world, anna, 'suspend_now');
      await phone.network('on');
      expect(await phone.send()).toBe('signedOut');
      expect(await phone.held(anna.id, home)).toEqual([
        expect.objectContaining({ operationId: start, verdict: null }),
      ]);
      expect(await recordedOperation(start)).toBeNull();
      await setAccess(world, anna, 'activate_now');
      await phone.signIn(anna);
      expect(await phone.choose(home)).toBe('chosen');
      expect((await recordedOperation(start))?.actor).toBe(anna.id);
      await phone.tap('end');
      await phone.send();
      expect(await phone.held(anna.id, home)).toEqual([]);
    });

    await test.step('a closed month: the server refuses the event, and it stays with what was tapped after it', async () => {
      await closeCurrentMonth(world);
      try {
        const start = await phone.tap('start');
        const end = await phone.tap('end');
        await phone.send();
        expect(
          (await phone.held(anna.id, home)).map(({ operationId, verdict }) => [operationId, verdict]),
        ).toEqual([
          [start, { outcome: 'rejected', code: 'closed_period' }],
          [end, null],
        ]);
        for (const operation of [start, end]) expect(await recordedOperation(operation)).toBeNull();
      } finally {
        await reopenCurrentMonth(world);
      }
    });
  } finally {
    phone.stop();
  }
});
