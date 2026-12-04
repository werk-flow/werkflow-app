// Rule test: no Boat machine starts past the budget. Every method of the client runs here over the
// budget, so a new start method (a create, a fork, a resume) that skips the budget fails this test,
// and no other module talks to Boat's API (owner decision 2026-12-04, "Cap at $20 a month").
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { boatClient } from './boat-api';
import { type BoatBudget, BoatBudgetRefusal } from './boat-budget';
import { gitEnvironment } from './git-environment';

const OVER = '$19.40 of the $20.00 Boat budget is spent this billing period.';
const overBudget: BoatBudget = () => ({ within: false, line: OVER });
const withinBudget: BoatBudget = () => ({ within: true, line: 'room left' });

/** A Boat request that starts a machine: a create, or a fork or resume of one. */
const START = /^POST \/api\/v1\/sandboxes(?:\/[^/]+\/(?:fork|resume))?$/;

/** A client whose every request is recorded and answered with an empty success. */
function recordingClient(budget: BoatBudget) {
  const requests: string[] = [];
  const client = boatClient('boat_secret', budget, async (url, init) => {
    requests.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    return new Response('{}', { status: 200 });
  });
  return { client, requests };
}

test('over the budget, no method of the client sends a start, and a create says why', async () => {
  const { client, requests } = recordingClient(overBudget);
  const methods = Object.entries(client);
  expect(methods.length).toBeGreaterThan(10);
  for (const [name, method] of methods) {
    if (typeof method !== 'function') continue;
    // Arguments of every shape a method takes; a schema refusal of the empty answer is fine here.
    await Promise.resolve()
      .then(() =>
        Reflect.apply(method, client, [
          'bx_00000000',
          'bx_00000000',
          { stdout: 0, stderr: 0 },
          new AbortController().signal,
        ]),
      )
      .catch((error: unknown) => {
        if (name === 'create' || name === 'withinBudget') expect(error).toEqual(new BoatBudgetRefusal(OVER));
      });
  }
  expect(requests.filter((request) => START.test(request))).toEqual([]);
  expect(requests.length).toBeGreaterThan(5);
});

test('within the budget, a create reaches Boat', async () => {
  const { client, requests } = recordingClient(withinBudget);
  // The empty answer holds no sandbox, so the create fails after its request went out.
  const created = await client.create({ type: 'large' }, 'idempotency').catch(() => null);
  expect(created).toBeNull();
  expect(requests).toEqual(['POST /api/v1/sandboxes']);
  expect(client.withinBudget()).toBe('room left');
});

test("only boat-api.ts names Boat's API, so every request goes through the budgeted client", () => {
  const root = join(import.meta.dir, '../../..');
  const files = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    env: gitEnvironment(),
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => /\.(?:[cm]?[jt]sx?|sh|py)$/.test(file) && !/\.test\.ts$/.test(file));
  const naming = files.filter((file) => readFileSync(join(root, file), 'utf8').includes('boat.dev/api'));
  expect(naming).toEqual([relative(root, join(import.meta.dir, 'boat-api.ts'))]);
});
