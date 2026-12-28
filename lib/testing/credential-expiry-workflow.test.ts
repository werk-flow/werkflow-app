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
    `Credential\tEnvironment\tExpires\tName\tAccess\tRenew
DEV_TOKEN\tdev\t2027-01-30\tledger\tDatabase read-only\tUse staging.
PROD_TOKEN\tprod\t2027-02-01\tnot recorded\tExample team\tUse production.
Owner token review\tprod\t2027-02-01\t-\t-\tList the keys.
`,
  );
  writeFileSync(
    join(folder, 'docs/technical/environments.md'),
    `| \`DEV_TOKEN\` | [Tracked date](../../${dates}) | \`Renew\` there. |
| \`PROD_TOKEN\` | [Tracked date](../../${dates}) | \`Renew\` there. |
| Owner token review | [Tracked date](../../${dates}) | \`Renew\` there. |
`,
  );
  writeFileSync(join(folder, 'docs/technical/machine-setup.md'), '');
  return folder;
}

test('expiry warnings start at 30 days, with the first date in the title and the steps for each key', () => {
  const folder = writeFixture();
  const quiet = runExpiry(folder, '2026-12-30');
  expect(quiet.status, quiet.log).toBe(0);
  expect(quiet.outputs).toBe('');
  expect(quiet.log).toBe('');

  const dev = runExpiry(folder, '2026-12-31');
  expect(dev.status, dev.log).toBe(0);
  expect(dev.outputs).toContain('expiry_environment=dev\n');
  expect(dev.outputs).toContain('expiry_title=Owner action: keys expire on 2027-01-30\n');
  expect(dev.outputs).toContain(
    '- `DEV_TOKEN` (dev). Expires on 2027-01-30. Name: ledger. Access: Database read-only. Renew: Use staging.\n',
  );
  expect(dev.outputs).toContain(`record the new expiry date in \`${dates}\``);
  expect(dev.outputs).not.toContain('PROD_TOKEN');

  const both = runExpiry(folder, '2027-01-02');
  expect(both.status, both.log).toBe(0);
  expect(both.outputs).toContain('expiry_environment=prod\n');
  expect(both.outputs).toContain('expiry_title=Owner action: keys expire on 2027-01-30\n');
  expect(both.outputs).toContain(
    '- `PROD_TOKEN` (prod). Expires on 2027-02-01. Name: not recorded. Access: Example team. Copy the missing details from the old key at the vendor before creating the new one. Renew: Use production.\n',
  );
  expect(both.outputs).toContain(
    '- `Owner token review` (prod). Expires on 2027-02-01. Renew: List the keys.\n',
  );
});

test('missing access sends the owner to the old key even when the name is known', () => {
  const folder = writeFixture();
  const file = join(folder, dates);
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('Database read-only', 'Example team, projects not recorded'),
  );
  const dev = runExpiry(folder, '2026-12-31');
  expect(dev.status, dev.log).toBe(0);
  expect(dev.outputs).toContain(
    'Name: ledger. Access: Example team, projects not recorded. Copy the missing details from the old key at the vendor before creating the new one.',
  );
});

test('the expiry date still warns and the day after fails with the steps', () => {
  const folder = writeFixture();
  const lastDay = runExpiry(folder, '2027-01-30');
  expect(lastDay.status, lastDay.log).toBe(0);
  const expired = runExpiry(folder, '2027-01-31');
  expect(expired.status, expired.log).toBe(1);
  expect(expired.outputs).toContain('expiry_title=Owner action: keys expire on 2027-01-30\n');
  expect(expired.outputs).toContain(
    '- `DEV_TOKEN` (dev). Expired on 2027-01-30. Name: ledger. Access: Database read-only. Renew: Use staging.\n',
  );
});

test('every tracked expiry has its steps and matches exactly one row of the credential tables', () => {
  // The script reads these columns by name, and health-check.sh the first and third by place.
  const header = readFileSync(join(root, dates), 'utf8').split('\n')[0];
  expect(header).toBe('Credential\tEnvironment\tExpires\tName\tAccess\tRenew');
  const catalog = runExpiry(root, '1970-01-01');
  expect(catalog.status, catalog.log).toBe(0);

  const folder = writeFixture();
  const environments = join(folder, 'docs/technical/environments.md');
  const rows = readFileSync(environments, 'utf8');
  for (const wrong of ['', rows + rows]) {
    writeFileSync(environments, wrong);
    const unmatched = runExpiry(folder, '1970-01-01');
    expect(unmatched.status).toBe(1);
    expect(unmatched.log).toContain('Credential dates and the rows that link them must match');
  }
});

for (const [field, value] of Object.entries({
  Name: 'ledger',
  Access: 'Database read-only',
  Renew: 'Use staging.',
})) {
  test(`a tracked expiry without ${field} fails even before the warning window`, () => {
    const folder = writeFixture();
    const file = join(folder, dates);
    writeFileSync(file, readFileSync(file, 'utf8').replace(value, ''));
    const silent = runExpiry(folder, '1970-01-01');
    expect(silent.status).toBe(1);
    expect(silent.log).toContain(`DEV_TOKEN needs ${field}.`);
  });
}
