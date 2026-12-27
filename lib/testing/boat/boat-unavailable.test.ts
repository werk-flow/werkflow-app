// Rule test: a connection that fails on the way to Boat before a machine exists gets fresh
// attempts, permanent refusals get none, and an unavailable Boat never sends type-aware lint or a
// browser group to this workstation by default: they are named, priced and recorded blocked.
import { expect, test } from 'bun:test';

import { temporaryDirectory } from '../temporary-directory';
import { BoatError, boatClient } from './boat-api';
import { type BoatBudget } from './boat-budget';
import { createMachine } from './boat-machine';
import { retryingStart, unavailableNotice } from './boat-unavailable';
import { heldBackHere } from './boat-plan';
import { unavailable, verifyOnBoat } from './verify-on-boat';

/** A budget with room left: these tests start machines without asking werkflow-planning. */
const withinBudget: BoatBudget = () => ({ within: true, line: '$1.00 of the $20.00 Boat budget is spent.' });

/** Bun's fetch error for a refused or unroutable connection, as the 2026-11-09 run logged it. */
const refused = () =>
  Object.assign(new TypeError('ECONNREFUSED: Unable to connect. Is the computer able to access the url?'), {
    code: 'ECONNREFUSED',
  });

/** A Boat whose machine creation answers each POST with `answers`' next entry; reads say ready. */
function boatAnswering(answers: (() => Response)[]) {
  const lookups: string[] = [];
  const creations: (string | null)[] = [];
  const client = boatClient('boat_secret', withinBudget, async (url, init) => {
    if (url.includes('/limits?')) return Response.json({ nextStartDollars: 0 });
    if (url.includes('/sandboxes?')) {
      lookups.push(...new URL(url).searchParams.getAll('label'));
      return Response.json({ sandboxes: [] });
    }
    if (init?.method === 'POST') {
      creations.push(new Headers(init.headers).get('idempotency-key'));
      const answer = answers.shift();
      if (!answer) throw new Error('no answer left');
      return answer();
    }
    return Response.json({ sandbox: { id: 'bx_test', state: 'ready' } });
  });
  return { client, creations, lookups };
}

async function start(answers: (() => Response)[], clock = { elapsed: 0 }) {
  const { client, creations, lookups } = boatAnswering(answers);
  const waits: number[] = [];
  const lines: string[] = [];
  const signal = new AbortController().signal;
  const context = {
    signal,
    log: (line: string) => lines.push(line),
    wait: async (milliseconds: number) => {
      waits.push(milliseconds);
      clock.elapsed += milliseconds;
    },
  };
  const outcome = await createMachine(retryingStart(client, context), {
    from: 'werkflow-verify',
    now: () => clock.elapsed,
    wait: context.wait,
    signal,
    records: temporaryDirectory('boat-start-'),
    name: 'verify-test',
    ttlSeconds: 60,
    purpose: 'run',
    log: () => undefined,
  }).catch((error: unknown) => error);
  return { outcome, creations, waits, lines, signal, lookups };
}

test('a refused connection before a machine exists gets a fresh attempt with the same idempotency key', async () => {
  const { outcome, creations, waits, lines } = await start([
    () => {
      throw refused();
    },
    () => Response.json({ sandbox: { id: 'bx_test', state: 'provisioning' } }),
  ]);
  expect(outcome).toMatchObject({ id: 'bx_test' });
  // The same key on both requests: a request that reached Boat before its connection failed starts no second machine.
  expect(creations).toHaveLength(2);
  expect(creations[0]).toBeTruthy();
  expect(creations[1]).toBe(creations[0]);
  expect(waits).toEqual([10_000]);
  expect(lines).toEqual(['Starting a Boat machine failed (ECONNREFUSED); attempt 2 of 3 in 10 s.']);
});

test('a start Boat is still creating gets a fresh attempt with the same key and learns its machine', async () => {
  const { outcome, creations, waits } = await start([
    () => Response.json({ code: 'idempotency_in_progress' }, { status: 409 }),
    () => Response.json({ sandbox: { id: 'bx_test', state: 'provisioning' } }),
  ]);
  expect(outcome).toMatchObject({ id: 'bx_test' });
  expect(creations).toHaveLength(2);
  expect(creations[1]).toBe(creations[0]);
  expect(waits).toEqual([10_000]);
});

test('a network that stays down ends after three attempts over 30 s with the connection failure as the reason', async () => {
  const { outcome, creations, waits, signal } = await start(
    Array.from({ length: 3 }, () => () => {
      throw refused();
    }),
  );
  expect(creations).toHaveLength(3);
  expect(waits).toEqual([10_000, 20_000]);
  expect(unavailable(outcome, signal)).toEqual({
    unavailable: 'ECONNREFUSED: Unable to connect. Is the computer able to access the url?',
  });
});

test('a permanent or unknown refusal ends the start immediately', async () => {
  for (const [status, code] of [
    [401, 'api_key_invalid'],
    [403, 'api_key_expired'],
    [409, 'idempotency_key_reused'],
    [402, 'billing_required'],
    [429, 'trial_compute_limit_reached'],
    [503, 'maintenance'],
  ] as const) {
    const { outcome, creations, waits } = await start([() => Response.json({ code }, { status })]);
    expect(outcome instanceof BoatError && [outcome.status, outcome.code], code).toEqual([status, code]);
    expect(creations, code).toHaveLength(1);
    expect(waits, code).toEqual([]);
  }
});

test('no key and an unusable key make Boat unavailable instead of a silent local run', async () => {
  expect(await verifyOnBoat([], '/nowhere', {}, () => ({ kind: 'absent' }))).toEqual({
    unavailable:
      'this workstation has no Boat key (docs/technical/boat-verification.md, "Set up a workstation").',
  });
  const expired = 'the Boat key expired on 2026-11-08. Renew it.';
  expect(await verifyOnBoat([], '/nowhere', {}, () => ({ kind: 'unusable', reason: expired }))).toEqual({
    unavailable: expired,
  });
  // CI and an explicit local run stay whole local runs; neither reads the key.
  const unread = () => {
    throw new Error('the key was read');
  };
  expect(await verifyOnBoat([], '/nowhere', { CI: 'true' }, unread)).toBeUndefined();
  expect(await verifyOnBoat([], '/nowhere', { WERKFLOW_VERIFY_LOCAL: '1' }, unread)).toBeUndefined();
});

const PLAN = [
  'static:format',
  'static:lint',
  'unit:all',
  'sql:security',
  'ui:contracts',
  'golden:p1-01',
  'audit:lab:office',
  'audit:visual',
  'audit:performance:calendar',
];

const timedHeldBack = (id: string): boolean => heldBackHere(id, false, false);

test('without Boat only the cheap and the wall-clock groups run here; lint, the unit suite and every browser group are held back', () => {
  expect(PLAN.filter(timedHeldBack)).toEqual([
    'static:lint',
    'unit:all',
    'ui:contracts',
    'golden:p1-01',
    'audit:lab:office',
    'audit:visual',
  ]);
});

test('an untimed wall-clock group is a browser group like any other and stays held back', () => {
  expect(heldBackHere('audit:performance:calendar', true, false)).toBe(true);
  expect(heldBackHere('sql:security', true, false)).toBe(false);
});

test('a group that reads the shared stack is held back while the stack lacks a migration of this tree', () => {
  const heldBack = PLAN.filter((id) => heldBackHere(id, false, true));
  expect(heldBack).toEqual(PLAN.filter((id) => id !== 'static:format'));
  expect(unavailableNotice('no key.', heldBack, [])).toContain(
    '  sql:security: cheap, but the shared stack lacks a migration of this tree',
  );
});

test('every unavailability names its reason, the held-back groups and their cost, and the deliberate local run', () => {
  const reasons = [
    'this workstation has no Boat key (docs/technical/boat-verification.md, "Set up a workstation").',
    'the Boat key expired on 2026-11-08. Renew it.',
    unavailable(new BoatError(503, 'no_ready_machine', ''), new AbortController().signal).unavailable,
    unavailable(refused(), new AbortController().signal).unavailable,
    'the untracked file .npmrc may hold a credential or a local setting, which Boat never gets.',
    'the Boat machine ran out of memory.',
  ];
  for (const reason of reasons) {
    const notice = unavailableNotice(reason, PLAN.filter(timedHeldBack), ['--group', PLAN.join(',')]);
    expect(notice[1], reason).toBe(`BOAT IS UNAVAILABLE: ${reason}`);
    expect(notice, reason).toContain(
      '  static:lint: type-aware lint, 170 to 370 s at up to 4.1 GiB on an idle PC',
    );
    expect(notice, reason).toContain(
      '  golden:p1-01: a production build at up to 2.9 GiB, then the stack and a browser',
    );
    expect(notice.join('\n'), reason).toContain('This run cannot pass: it exits 1');
    expect(notice, reason).toContain(
      `  WERKFLOW_VERIFY_LOCAL=1 bun run test:verify '--group' '${PLAN.join(',')}'`,
    );
  }
  // A plan of cheap groups loses nothing: one line names the reason.
  expect(unavailableNotice(reasons[0] ?? '', [], [])).toEqual([
    `Boat is unavailable: ${reasons[0]} The plan runs only cheap groups, here.`,
  ]);
});

test('a refusal after a lost response looks up the original key and never starts another machine', async () => {
  const { outcome, creations, lookups } = await start([
    () => {
      throw refused();
    },
    () => Response.json({ code: 'rate_limited' }, { status: 429 }),
  ]);
  expect(String(outcome)).toContain('could not confirm the original start');
  expect(creations).toEqual([expect.any(String), creations[0]]);
  expect(lookups).toEqual([`start=${creations[0]}`]);
});

test('a connection failure at 29:59 allows recovery but no POST past the queue deadline', async () => {
  const clock = { elapsed: 0 };
  const { outcome, creations, lookups } = await start(
    [
      () => {
        clock.elapsed = 30 * 60_000 - 1000;
        throw refused();
      },
    ],
    clock,
  );
  expect(String(outcome)).toContain('30 minutes');
  expect(creations).toHaveLength(1);
  expect(lookups).toEqual([`start=${creations[0]}`]);
});
