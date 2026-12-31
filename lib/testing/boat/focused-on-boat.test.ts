// Rule test: a focused run goes to Boat when it needs the app built at this tree's migrations: a
// capture or a reference update always, any other focused run only under migration drift. It stays
// local only when asked or when its world or target lives here, and never turns an unavailable Boat
// into a silent local build: it names the reason and the deliberate local command. The references
// an update rewrote are placed only after a passed update run, except one changed here meanwhile.
import { expect, spyOn, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { focusedOnBoat, placeReferenceUpdates } from './focused-on-boat';
import { REFERENCE_UPDATES, REPLACED_REFERENCES, referenceHashes, updateFolder } from './reference-updates';
import { temporaryDirectory } from '../temporary-directory';

const UPDATE = { WERKFLOW_UPDATE_VISUAL_REFERENCES: '1' };
const absent = () => ({ kind: 'absent' as const });

test('a capture or update always asks Boat; without a usable key it reports Boat unavailable', async () => {
  const neverRead = () => {
    throw new Error('the drift is read only for an ordinary focused run');
  };
  const capture = await focusedOnBoat(
    ['iteration', 'audit', '--grep', '@ACCEPT x'],
    '/nowhere',
    {},
    absent,
    neverRead,
  );
  expect(typeof capture === 'object' && capture.unavailable).toContain('no Boat key');
  const update = await focusedOnBoat(
    ['iteration', 'audit', '--grep', '@AUDIT-VISUAL rendered references'],
    '/nowhere',
    UPDATE,
    () => ({ kind: 'unusable', reason: 'it expired.' }),
    neverRead,
  );
  expect(update).toEqual({ unavailable: 'it expired.' });
});

test("an ordinary focused run and a replay start no machine while the stack has this tree's migrations", async () => {
  const readKey = () => {
    throw new Error('the key is read only when the run goes to Boat');
  };
  const noDrift = () => ({ stackOnly: [], treeOnly: [], changed: [], unverified: [], unknownVersions: [] });
  for (const argv of [
    ['iteration', 'golden', '--grep', 'P1-07'],
    ['diagnostic', 'golden', '--fresh-for', 'run-1'],
  ])
    expect(await focusedOnBoat(argv, '/nowhere', {}, readKey, noDrift)).toBeUndefined();
});

test('only a passed update run places its references, and a reference changed here meanwhile fails the command', () => {
  const SNAPSHOTS = 'tests/audit/visual/references.spec.ts-snapshots';
  const write = (root: string, path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  // `remote` is the update run's exit on Boat, `code` what the run answered on the workstation.
  const NAME = '0b5e2b1c-6c1f-4f7e-9d3a-2f8c1e7a9b40';
  // `unmarked` returns a failed run's references in the plain update folder, as a run that wrote it itself would.
  type Run = { remote: number; code: number; editHere?: boolean; unmarked?: boolean };
  const run = ({ remote, code, editHere = false, unmarked = false }: Run) => {
    const repository = temporaryDirectory('reference-place-');
    write(repository, `${SNAPSHOTS}/a.png`, 'old');
    write(repository, `${SNAPSHOTS}/b.png`, 'old');
    write(repository, `${REFERENCE_UPDATES}/earlier/${SNAPSHOTS}/a.png`, 'earlier');
    const before = { folders: new Set(['earlier']), references: referenceHashes(repository), update: NAME };
    const update = updateFolder(NAME, unmarked ? '0' : String(remote));
    write(repository, `${update}/${SNAPSHOTS}/a.png`, 'boat');
    write(repository, `${update}/${SNAPSHOTS}/b.png`, 'boat');
    if (editHere) write(repository, `${SNAPSHOTS}/b.png`, 'local edit');
    const error = spyOn(console, 'error').mockImplementation(() => undefined);
    const info = spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const exit = placeReferenceUpdates(repository, before, { code, remote });
      const read = (name: string) => readFileSync(join(repository, SNAPSHOTS, name), 'utf8');
      return { exit, a: read('a.png'), b: read('b.png'), repository };
    } finally {
      error.mockRestore();
      info.mockRestore();
    }
  };
  const passed = run({ remote: 0, code: 0 });
  expect(passed).toMatchObject({ exit: 0, a: 'boat', b: 'boat' });
  // The versions the update replaced stay as recovery data.
  expect(readFileSync(join(passed.repository, REPLACED_REFERENCES, NAME, SNAPSHOTS, 'a.png'), 'utf8')).toBe(
    'old',
  );
  // A refusal on the workstation after a passed run (changed inputs) keeps its exit and places.
  expect(run({ remote: 0, code: 1 })).toMatchObject({ exit: 1, a: 'boat', b: 'boat' });
  // A failed update run places nothing and fails.
  expect(run({ remote: 1, code: 1 })).toMatchObject({ exit: 1, a: 'old', b: 'old' });
  // The run's exit decides, not the folder's name: a failed run's unmarked folder stays evidence.
  expect(run({ remote: 1, code: 1, unmarked: true })).toMatchObject({ exit: 1, a: 'old', b: 'old' });
  expect(run({ remote: 0, code: 0, editHere: true })).toMatchObject({ exit: 1, a: 'boat', b: 'local edit' });
});
