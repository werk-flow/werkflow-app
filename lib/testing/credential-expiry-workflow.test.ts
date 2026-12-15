// check:changed scans .github/scripts/credential-expiry.* docs/technical/{environments,machine-setup}.md
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { readWorkflow } from './ci-workflow';
import { temporaryDirectory } from './temporary-directory';

const root = resolve(import.meta.dir, '../..');
const dates = '.github/scripts/credential-expiry.tsv';
const expiryStep = 'Recorded credential expiry dates';
const health = readWorkflow('health.yml');

function runExpiry(cwd: string, today: string) {
  const output = join(temporaryDirectory('expiry-output-'), 'outputs');
  writeFileSync(output, '');
  expect(health.step('repository', expiryStep).run).toBe('python3 .github/scripts/credential-expiry.py');
  const run = spawnSync('python3', [join(root, '.github/scripts/credential-expiry.py'), '--today', today], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_OUTPUT: output },
  });
  return { status: run.status, log: run.stdout + run.stderr, outputs: readFileSync(output, 'utf8') };
}

function writeFixture() {
  const folder = temporaryDirectory('credential-expiry-');
  mkdirSync(join(folder, '.github/scripts'), { recursive: true });
  mkdirSync(join(folder, 'docs/technical'), { recursive: true });
  writeFileSync(
    join(folder, dates),
    'Credential\tEnvironment\tExpires\nDEV_TOKEN\tdev\t2027-01-30\nPROD_TOKEN\tprod\t2027-02-01\n',
  );
  writeFileSync(
    join(folder, 'docs/technical/environments.md'),
    `| \`DEV_TOKEN\` | [Tracked date](../../${dates}) | Rotate in DEV. Update its \`credential-expiry.tsv\` date. |
| \`PROD_TOKEN\` | [Tracked date](../../${dates}) | Rotate with \`producer \\| consumer\`. Update its \`credential-expiry.tsv\` date. |
`,
  );
  writeFileSync(join(folder, 'docs/technical/machine-setup.md'), '');
  return folder;
}

test('expiry warnings start at 30 days and carry the affected environment and rotation steps', () => {
  const folder = writeFixture();
  const quiet = runExpiry(folder, '2026-12-30');
  expect(quiet.status, quiet.log).toBe(0);
  expect(quiet.outputs).toBe('');
  expect(quiet.log).toBe('');

  const dev = runExpiry(folder, '2026-12-31');
  expect(dev.status, dev.log).toBe(0);
  expect(dev.outputs).toContain('environment=dev');
  expect(dev.outputs).toContain(
    '`DEV_TOKEN` (dev). Expires on 2027-01-30. Rotate: Rotate in DEV. Update its `credential-expiry.tsv` date.',
  );
  expect(dev.outputs).not.toContain('PROD_TOKEN');

  const prod = runExpiry(folder, '2027-01-02');
  expect(prod.status, prod.log).toBe(0);
  expect(prod.outputs).toContain('environment=prod');
  expect(prod.outputs).toContain(
    '`PROD_TOKEN` (prod). Expires on 2027-02-01. Rotate: Rotate with `producer | consumer`.',
  );
});

test('the expiry date still warns and the day after fails with rotation steps', () => {
  const folder = writeFixture();
  const lastDay = runExpiry(folder, '2027-01-30');
  expect(lastDay.status, lastDay.log).toBe(0);
  const expired = runExpiry(folder, '2027-01-31');
  expect(expired.status, expired.log).toBe(1);
  expect(expired.outputs).toContain('`DEV_TOKEN` (dev). Expired on 2027-01-30. Rotate: Rotate in DEV.');
});

test('every tracked expiry matches exactly one rotation entry in the credential tables', () => {
  // The script reads these three columns by name.
  const header = readFileSync(join(root, '.github/scripts/credential-expiry.tsv'), 'utf8').split('\n')[0];
  expect(header).toBe('Credential\tEnvironment\tExpires');
  const catalog = runExpiry(root, '1970-01-01');
  expect(catalog.status, catalog.log).toBe(0);
  const folder = writeFixture();
  writeFileSync(join(folder, 'docs/technical/environments.md'), '');
  const missingRow = runExpiry(folder, '1970-01-01');
  expect(missingRow.status).toBe(1);
  expect(missingRow.log).toContain('Credential dates and linked rotation rows must match');
});

test('a rotation step that does not say to update the recorded date fails', () => {
  const folder = writeFixture();
  const environments = join(folder, 'docs/technical/environments.md');
  writeFileSync(
    environments,
    readFileSync(environments, 'utf8').replace(' Update its `credential-expiry.tsv` date.', ''),
  );
  const silent = runExpiry(folder, '1970-01-01');
  expect(silent.status).toBe(1);
  expect(silent.log).toContain('the rotation step of DEV_TOKEN must say to update its');
});
