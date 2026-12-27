// The phone app's staging address shows the web app to nobody: the weekly check
// (.github/scripts/staging-door.sh) fails when Vercel's firewall lets a page through, and when the
// phone's own routes stop answering.
import { beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from './temporary-directory';

const script = resolve(import.meta.dir, '../../.github/scripts/staging-door.sh');
const ADDRESS = 'https://staging.example.test';

// Answers like curl, by path: login.* for /login and phone.* for the phone's route.
const CURL_STUB = `#!/usr/bin/env bash
answer=other
for argument in "$@"; do
  case "$argument" in
    ${ADDRESS}/login) answer=login ;;
    ${ADDRESS}/api/field-sync/v1/me) answer=phone ;;
  esac
done
previous=
for argument in "$@"; do
  case "$previous" in
    --dump-header) cp "$STUB/$answer.headers" "$argument" ;;
    --output) cp "$STUB/$answer.body" "$argument" ;;
  esac
  previous="$argument"
done
cat "$STUB/$answer.status"
exit "$(cat "$STUB/$answer.exit")"
`;

interface Answer {
  status: string;
  headers?: string;
  body?: string;
  /** What curl exits with: 28 is a timeout, 18 an answer cut off on the way. */
  exit?: number;
}

const DENIED: Answer = { status: '403', headers: 'HTTP/2 403\r\nx-vercel-mitigated: deny\r\n' };
const REFUSED_BY_APP: Answer = {
  status: '403',
  headers: 'HTTP/2 403\r\ncontent-type: application/json\r\n',
  body: '{"outcome":"rejected","code":"forbidden"}',
};

let stub = '';

beforeEach(() => {
  stub = temporaryDirectory('staging-door-');
  writeFileSync(join(stub, 'curl'), CURL_STUB);
  chmodSync(join(stub, 'curl'), 0o755);
});

function check(login: Answer, phone: Answer, breakCheck = 'none') {
  for (const [name, answer] of Object.entries({ login, phone })) {
    writeFileSync(join(stub, `${name}.status`), answer.status);
    writeFileSync(join(stub, `${name}.headers`), answer.headers ?? '');
    writeFileSync(join(stub, `${name}.body`), answer.body ?? '');
    writeFileSync(join(stub, `${name}.exit`), String(answer.exit ?? 0));
  }
  const result = spawnSync('bash', [script, ADDRESS], {
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH ?? ''}`,
      STUB: stub,
      GITHUB_OUTPUT: join(stub, 'output'),
      BREAK_CHECK: breakCheck,
    },
  });
  return { status: result.status, printed: `${result.stdout}${result.stderr}` };
}

test('passes while the firewall denies the login page and the phone route answers', () => {
  const { status, printed } = check(DENIED, REFUSED_BY_APP);
  expect(printed).toContain('staging-door: ok');
  expect(status).toBe(0);
  expect(readFileSync(join(stub, 'output'), 'utf8')).toBe('environment=dev\n');
});

test('fails when the login page is open, or refused by anything but the firewall', () => {
  for (const login of [
    { status: '200', headers: 'HTTP/2 200\r\n', body: '<title>Anmelden</title>' },
    { status: '302', headers: 'HTTP/2 302\r\nlocation: https://vercel.com/sso-api\r\n' },
    { status: '403', headers: 'HTTP/2 403\r\nx-vercel-mitigated: challenge\r\n' },
    { status: '403', headers: 'HTTP/2 403\r\nx-vercel-mitigated: deny-other\r\n' },
    { ...DENIED, status: '200' },
    REFUSED_BY_APP,
  ]) {
    const { status, printed } = check(login, REFUSED_BY_APP);
    expect(printed).toContain(`did not deny a page of the web app (HTTP ${login.status})`);
    expect(printed).not.toContain('Anmelden');
    expect(status, login.headers).toBe(1);
  }
});

test("fails when the phone's route does not answer with the app's own refusal", () => {
  for (const phone of [
    DENIED,
    { status: '200', body: '{"code":"forbidden"}' },
    { status: '403', body: '{"code":"unavailable"}' },
  ]) {
    const { status, printed } = check(DENIED, phone);
    expect(printed).toContain(`did not answer with the app's own refusal (HTTP ${phone.status})`);
    expect(status, phone.body).toBe(1);
  }
});

test('an answer that is missing or cut off fails without claiming what it would have said', () => {
  for (const lost of [
    { status: '000', exit: 28 },
    { ...DENIED, exit: 18 },
  ]) {
    const { status, printed } = check(lost, REFUSED_BY_APP);
    expect(printed).toContain('whether staging is closed is unknown');
    expect(printed).not.toContain('did not deny');
    expect(status, lost.status).toBe(1);
  }
  const { status, printed } = check(DENIED, { ...REFUSED_BY_APP, exit: 18 });
  expect(printed).toContain('whether the staging app reaches staging is unknown');
  expect(status).toBe(1);
});

test('BREAK_CHECK proves that an open page fails the step', () => {
  const { status, printed } = check(DENIED, REFUSED_BY_APP, 'staging-door');
  expect(printed).toContain('Manual proof run');
  expect(printed).toContain('did not deny a page of the web app');
  expect(printed).toContain('Change nothing in Vercel');
  expect(printed).not.toContain('Remove the address');
  expect(status).toBe(1);
});
