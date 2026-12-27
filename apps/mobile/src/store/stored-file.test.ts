// The check of the built app's store (e2e/run.ts) fails on every store that is not encrypted.
import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

async function callsUntilRoot(answers: (string | Error)[]): Promise<string[]> {
  const asked: string[] = [];
  await becomeRoot('emulator', (_timeout, ...args) => {
    asked.push(args.slice(2).join(' '));
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer ?? '';
  });
  expect(answers).toEqual([]);
  return asked;
}

test('an offline emulator must answer a shell before adb root and return as root before the file is read', async () => {
  const asked = await callsUntilRoot([
    new Error('adb: device offline'),
    '2000',
    'restarting adbd as root',
    new Error('adb: device offline'),
    new Error('adb: device not found'),
    '0',
  ]);
  expect(asked).toEqual(['shell id -u', 'shell id -u', 'root', ...Array<string>(3).fill('shell id -u')]);
});

test('an adb root that fails, or an old connection that still answers after it, is asked again', async () => {
  const asked = await callsUntilRoot([
    '2000',
    new Error('adb: closed'),
    '2000',
    'restarting adbd as root',
    '0',
  ]);
  expect(asked).toEqual(['shell id -u', 'root', 'shell id -u', 'root', 'shell id -u']);
});

test('a phone that is root already is not restarted', async () => {
  expect(await callsUntilRoot(['0'])).toEqual(['shell id -u']);
});

test('an emulator that stays offline fails with the last shell error at the deadline', async () => {
  let elapsed = 0;
  const limits: number[] = [];
  const offline = (timeout: number) => {
    limits.push(timeout);
    elapsed += 15_000;
    throw new Error(`offline at ${elapsed}`);
  };
  await expect(becomeRoot('emulator', offline, () => elapsed)).rejects.toThrow('offline at 30000');
  expect(limits).toEqual([30_000, 15_000]);
});

test('the first shell, adb root and the restarted shell share one deadline, even for a late success', async () => {
  let elapsed = 0;
  const limits: number[] = [];
  const slow = (timeout: number) => {
    limits.push(timeout);
    elapsed += 10_000;
    return elapsed === 30_000 ? '0' : '2000';
  };
  await expect(becomeRoot('emulator', slow, () => elapsed)).rejects.toThrow('did not come back as root');
  expect(limits).toEqual([30_000, 20_000, 10_000]);
});
