// The check of the built app's store (e2e/run.ts) fails on every store that is not encrypted.
import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { driverErrors } from '../../e2e/devices';
import { STORED_CUSTOMER } from '../../e2e/stand-in';
import { becomeRoot, storedFileProblems } from '../../e2e/stored-file';

/** The files of a plain database that holds the customer. The connection stays open, as the app's does. */
function plainFiles(journal: 'DELETE' | 'WAL') {
  const folder = mkdtempSync(join(tmpdir(), 'werkflow-store-'));
  const database = new Database(join(folder, 'werkflow.db'));
  database.run(`PRAGMA journal_mode = ${journal}`);
  database.run('CREATE TABLE day_snapshots (snapshot TEXT)');
  if (journal === 'WAL') database.run('PRAGMA wal_checkpoint(TRUNCATE)');
  database.query('INSERT INTO day_snapshots VALUES (?)').run(STORED_CUSTOMER);
  const files = Object.fromEntries(
    readdirSync(folder).map((name) => [name, new Uint8Array(readFileSync(join(folder, name)))]),
  );
  database.close();
  rmSync(folder, { recursive: true });
  return files;
}

test('an unencrypted database fails, also when its rows lie only in the write-ahead log', () => {
  expect(storedFileProblems(plainFiles('DELETE'))).toEqual([
    'werkflow.db is a plain SQLite file',
    "werkflow.db shows a customer's name",
  ]);
  const { 'werkflow.db': main = new Uint8Array(), 'werkflow.db-wal': log = new Uint8Array() } =
    plainFiles('WAL');
  expect(Buffer.from(main).includes(STORED_CUSTOMER)).toBe(false);
  expect(storedFileProblems({ 'werkflow.db': randomBytes(4096), 'werkflow.db-wal': log })).toContain(
    "werkflow.db-wal shows a customer's name",
  );
});

test('a store that is missing or empty proves nothing, and an encrypted one passes', () => {
  const missing = ['werkflow.db is missing or empty'];
  expect(storedFileProblems({})).toEqual(missing);
  expect(storedFileProblems({ 'werkflow.db': new Uint8Array() })).toEqual(missing);
  expect(storedFileProblems({ 'werkflow.db-wal': randomBytes(4096) })).toEqual(missing);
  expect(storedFileProblems({ 'werkflow.db': randomBytes(4096) })).toEqual([]);
});

test('the file is read only once the restarted phone answers as root, not while its old connection still stands', async () => {
  const answers = ['2000', new Error('adb: device offline'), new Error('adb: device not found'), '0'];
  const asked: string[] = [];
  await becomeRoot('emulator', (...args) => {
    asked.push(args.slice(2).join(' '));
    if (args.includes('root')) return 'restarting adbd as root';
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer ?? '';
  });
  expect(answers).toEqual([]);
  expect(asked).toEqual(['root', ...Array<string>(4).fill('shell id -u')]);
});

test('a driver that ended by itself is named, and a run without one names nothing', () => {
  const log = [
    '    t =    63.49s Getting device orientation',
    '<unknown>:0: error: -[driver.driver testHttpServer] : Failed to get screenshot: Timed out while requesting screenshot.',
    '    t =   140.49s Tear Down',
  ].join('\n');
  expect(driverErrors([log])).toEqual(['Failed to get screenshot: Timed out while requesting screenshot.']);
  expect(driverErrors(['    t =    63.49s Tapping 201.0, 448.0'])).toEqual([]);
});
