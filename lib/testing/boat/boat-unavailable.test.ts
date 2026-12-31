// Rule test: a connection that fails on the way to Boat before a machine exists gets fresh
// attempts, permanent refusals get none, and an unavailable Boat never sends type-aware lint or a
// browser group to this workstation by default: they are named, priced and recorded blocked.
import { expect, test } from 'bun:test';

import { temporaryDirectory } from '../temporary-directory';
import { BoatError, boatClient } from './boat-api';
import { type BoatBudget } from './boat-budget';
import { createMachine } from './boat-machine';
import { heldBackNotice, retryingStart, unavailableNotice } from './boat-unavailable';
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

test('a group that reads the shared stack is held back while the stack lacks a migration of this tree', () => {
  const heldBack = PLAN.filter((id) => heldBackHere(id, false, true));
  expect(heldBack).toEqual(PLAN.filter((id) => id !== 'static:format'));
  expect(heldBackNotice(heldBack, [])).toContain(
    '  sql:security: cheap, but the shared stack lacks a migration of this tree',
  );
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
