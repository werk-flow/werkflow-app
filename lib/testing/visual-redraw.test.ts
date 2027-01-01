// Rule test: after a merge of main, a visual reference changes by itself only where main's accepted
// change explains the whole new picture. This branch's own picture waits for a person, and an
// unexplained picture or a failed run leaves every reference as it was.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { changedSinceHead } from './boat/verify-on-boat';
import { readPng, writePng } from './playwright-png';
import { temporaryDirectory } from './temporary-directory';
import { REFERENCE_FOLDER, redrawReferences, redrawReport, type Redraw } from './visual-redraw';

type Picture = Readonly<Record<number, 'black' | 'red'>>;
/** What each reference shows: its ten blocks from left to right, and its lines. `null` deletes it. */
type References = Readonly<Record<string, { blocks: Picture; text: string } | null>>;

const COLORS = { black: [0, 0, 0], red: [255, 0, 0] } as const;

function image(blocks: Picture): Buffer {
  const data = new Uint8Array(40 * 4 * 4).fill(255);
  for (const [block, color] of Object.entries(blocks))
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) data.set(COLORS[color], (y * 40 + Number(block) * 4 + x) * 4);
  return writePng({ width: 40, height: 4, data });
}

function put(repository: string, references: References): void {
  for (const [name, reference] of Object.entries(references)) {
    const path = join(repository, REFERENCE_FOLDER, `${name}-linux`);
    if (reference) {
      writeFileSync(`${path}.png`, image(reference.blocks));
      writeFileSync(`${path}.txt`, reference.text);
    } else for (const type of ['png', 'txt']) rmSync(`${path}.${type}`);
  }
}

const START = {
  kunde: { blocks: {}, text: 'Kunde\nAlt\nOrt\nTelefon\nEnde\n' },
  shell: { blocks: {}, text: 'Start\nAufgaben\n' },
  inventar: { blocks: {}, text: 'Inventar\n' },
} as const;

/** A branch and a main that each changed references, with main merged and any conflict left open. */
function merged({ ours, theirs, style = 'merge' }: { ours: References; theirs: References; style?: string }) {
  const repository = temporaryDirectory('visual-redraw-');
  const git = (...args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@werkflow.local', ...args], {
      cwd: repository,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  mkdirSync(join(repository, REFERENCE_FOLDER), { recursive: true });
  writeFileSync(join(repository, '.gitignore'), '.agent-logs\n');
  const commit = (references: References, message: string): void => {
    put(repository, references);
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'merge.conflictStyle', style);
  commit(START, 'Start');
  git('switch', '-q', '-c', 'branch');
  commit(ours, 'Change on this branch');
  git('switch', '-q', 'main');
  commit(theirs, 'Move an entry (#7)');
  git('switch', '-q', 'branch');
  try {
    git('merge', '-q', '--no-edit', 'main');
  } catch {
    // -- Both changed one file: the merge stays open, as on a real checkout. `conflicts` proves it.
  }
  const files = (): Record<string, string> =>
    Object.fromEntries(
      readdirSync(join(repository, REFERENCE_FOLDER)).map((file) => [
        file,
        readFileSync(join(repository, REFERENCE_FOLDER, file)).toString('base64'),
      ]),
    );
  const conflicts = (): string => git('ls-files', '-u');
  const text = (path: string): string => readFileSync(join(repository, path), 'utf8');
  /** The update run: it rewrites each reference the merged tree draws otherwise, while `meanwhile` happens. */
  const redraw = (drawn: References, code = 0, meanwhile = (): void => {}): Promise<Redraw> =>
    redrawReferences({
      repository,
      main: 'main',
      run: 'run',
      render: async () => {
        meanwhile();
        for (const [name, reference] of Object.entries(drawn)) {
          if (!reference) continue;
          const path = join(repository, REFERENCE_FOLDER, `${name}-linux`);
          const pixels = Buffer.from(readPng(readFileSync(`${path}.png`)).data);
          const same =
            pixels.equals(readPng(image(reference.blocks)).data) &&
            readFileSync(`${path}.txt`, 'utf8') === reference.text;
          if (!same) put(repository, { [name]: reference });
        }
        return code;
      },
    });
  return { repository, git, conflicts, files, text, redraw };
}

const PAGE = { blocks: { 1: 'black' }, text: 'Kunde\nNeu\nOrt\nTelefon\nEnde\n' } as const;
const SHELL = { blocks: { 8: 'black' }, text: 'Start\nAufgaben\nAufträge\n' } as const;
/** Main's change of the block and the line that `PAGE` changes too. */
const RIVAL = { blocks: { 1: 'red' }, text: 'Kunde\nAnders\nOrt\nTelefon\nEnde\n' } as const;

test('a change of main alone is carried over with the commit that explains it', async () => {
  const world = merged({ ours: { kunde: PAGE }, theirs: { shell: SHELL } });
  const before = world.files();
  const result = await world.redraw({ ...START, kunde: PAGE, shell: SHELL });
  expect(result).toMatchObject({ inspect: [], unexplained: [] });
  expect(result.main).toMatchObject([{ name: 'shell', over: 'main' }]);
  expect(result.main[0]?.commits.join()).toMatch(/^[0-9a-f]+ Move an entry \(#7\)$/);
  expect(world.files()).toEqual(before);
  expect(redrawReport(result)).toContain('Move an entry (#7)');
});

test('changes of main and this branch in different places of one reference join, and the conflict closes', async () => {
  const theirs = { blocks: { 8: 'red' }, text: 'Kunde\nAlt\nOrt\nTelefon\nE-Mail\n' } as const;
  const world = merged({ ours: { kunde: PAGE }, theirs: { kunde: theirs } });
  expect(world.conflicts()).not.toBe('');
  const both = { blocks: { 1: 'black', 8: 'red' }, text: 'Kunde\nNeu\nOrt\nTelefon\nE-Mail\n' } as const;
  const result = await world.redraw({ ...START, kunde: both });
  expect(result).toMatchObject({ inspect: [], unexplained: [], main: [{ name: 'kunde', over: 'both' }] });
  expect(world.text(`${REFERENCE_FOLDER}/kunde-linux.txt`)).toBe(both.text);
  expect(world.conflicts()).toBe('');
});

test('a picture this branch and main both changed in one place waits for a person', async () => {
  const world = merged({ ours: { kunde: PAGE }, theirs: { kunde: RIVAL, shell: SHELL } });
  const [before, conflicts] = [world.files(), world.conflicts()];
  expect(conflicts).not.toBe('');
  const drawn = { blocks: { 2: 'red' }, text: 'Kunde\nBeides\nOrt\nTelefon\nEnde\n' } as const;
  const result = await world.redraw({ ...START, kunde: drawn, shell: SHELL });
  expect(result).toMatchObject({ inspect: ['kunde'], unexplained: [], main: [{ name: 'shell' }] });
  // The conflict stays open and untouched; the new render waits beside the checkout.
  expect(world.files()).toEqual(before);
  expect(world.conflicts()).toBe(conflicts);
  expect(world.text(`${result.folder}/rendered/kunde-linux.txt`)).toBe(drawn.text);
});

test('a text git already merged beside its picture in conflict stays staged as it was', async () => {
  const theirs = { blocks: { 1: 'red' }, text: 'Kunde\nAlt\nOrt\nTelefon\nE-Mail\n' } as const;
  const world = merged({ ours: { kunde: PAGE }, theirs: { kunde: theirs } });
  const [before, staged] = [world.files(), world.git('ls-files', '-s')];
  const drawn = { blocks: { 1: 'red' }, text: 'Kunde\nNeu\nOrt\nTelefon\nE-Mail\n' } as const;
  expect(await world.redraw({ ...START, kunde: drawn })).toMatchObject({ inspect: ['kunde'] });
  expect(world.files()).toEqual(before);
  expect(world.git('ls-files', '-s')).toBe(staged);
});

test('this branch’s own picture that the merge moved again waits for a person', async () => {
  const world = merged({ ours: { kunde: PAGE }, theirs: { shell: SHELL } });
  const before = world.files();
  const moved = { ...PAGE, blocks: { 3: 'black' } } as const;
  const result = await world.redraw({ ...START, kunde: moved, shell: SHELL });
  expect(result).toMatchObject({ inspect: ['kunde'], unexplained: [] });
  expect(world.files()).toEqual(before);
});

test('a new picture that neither side explains stops the redraw', async () => {
  const world = merged({ ours: { kunde: PAGE }, theirs: { kunde: RIVAL, shell: SHELL } });
  const [before, conflicts] = [world.files(), world.conflicts()];
  const inventar = { blocks: { 5: 'red' }, text: 'Inventar\n' } as const;
  const result = await world.redraw({ ...START, kunde: PAGE, shell: SHELL, inventar });
  expect(result.unexplained).toEqual(['inventar']);
  expect(world.files()).toEqual(before);
  expect(world.conflicts()).toBe(conflicts);
  expect(redrawReport(result)).toContain('Stopped');
});

test('a failed run leaves every reference and every conflict as it was', async () => {
  const world = merged({ ours: { kunde: PAGE }, theirs: { kunde: RIVAL, shell: SHELL } });
  const [before, conflicts] = [world.files(), world.conflicts()];
  await expect(world.redraw({ kunde: SHELL, inventar: SHELL }, 1)).rejects.toThrow('exit code 1');
  expect(world.files()).toEqual(before);
  expect(world.conflicts()).toBe(conflicts);
});

test('a reference edited since the merge and a checkout without a merge are refused', async () => {
  const world = merged({ ours: { kunde: PAGE }, theirs: { shell: SHELL } });
  put(world.repository, { inventar: SHELL });
  await expect(world.redraw(START)).rejects.toThrow('Commit or restore the references you changed');
  world.git('commit', '-q', '-a', '-m', 'Later');
  await expect(world.redraw(START)).rejects.toThrow('Merge main first');
});

test('a reference edited or deleted after the merge is refused, staged or committed with it', async () => {
  const own = { blocks: { 6: 'red' }, text: 'Inventar\n' } as const;
  for (const [amend, inventar] of [
    [false, own],
    [true, own],
    [false, null],
    [true, null],
  ] as const) {
    const world = merged({ ours: { kunde: PAGE }, theirs: { shell: SHELL } });
    put(world.repository, { inventar });
    world.git('add', '-A');
    if (amend) world.git('commit', '-q', '--amend', '--no-edit');
    const before = world.files();
    await expect(world.redraw({ ...START, kunde: PAGE, shell: SHELL, inventar })).rejects.toThrow(
      /Neither side of the merge.*inventar-linux\.png/,
    );
    expect(world.files()).toEqual(before);
  }
});

test('the render meets the open conflicts, and Boat lists the checkout’s changes as a clean one does', async () => {
  const world = merged({ ours: { kunde: PAGE }, theirs: { kunde: RIVAL, shell: SHELL } });
  const index = world.git('ls-files', '-s');
  let during = '';
  let changed: string[] = [];
  await world.redraw({ ...START, kunde: RIVAL, shell: SHELL }, 0, () => {
    during = world.git('ls-files', '-s');
    changed = changedSinceHead(world.repository);
  });
  expect(during).toBe(index);
  // Beside its conflict, `kunde` stands in this branch's version, so only main's shell differs from HEAD.
  expect(changed).toEqual(['png', 'txt'].map((type) => `${REFERENCE_FOLDER}/shell-linux.${type}`));
});

test('an edit made during a render survives, whether the run fails or passes', async () => {
  const edit = { blocks: { 7: 'red' }, text: 'Inventar von Hand\n' } as const;
  for (const code of [0, 1]) {
    const world = merged({ ours: { inventar: SHELL }, theirs: { shell: SHELL } });
    const outcome = world.redraw({}, code, () => put(world.repository, { inventar: edit }));
    if (code) await expect(outcome).rejects.toThrow('.agent-logs/visual-redraw/run/rendered');
    else expect((await outcome).inspect).toEqual(['inventar']);
    expect(world.text('.agent-logs/visual-redraw/run/rendered/inventar-linux.txt')).toBe(edit.text);
    expect(world.text(`${REFERENCE_FOLDER}/inventar-linux.txt`)).toBe(SHELL.text);
  }
});

test('a reference one side deleted and the other changed waits for a person with its conflict open', async () => {
  // Only the picture changed, so git deletes the text alone and leaves half a pair.
  const picture = { ...START.kunde, blocks: { 1: 'red' } } as const;
  for (const sides of [
    { ours: { kunde: null }, theirs: { kunde: picture } },
    { ours: { kunde: picture }, theirs: { kunde: null } },
  ]) {
    const world = merged(sides);
    const [before, index] = [world.files(), world.git('ls-files', '-s')];
    const result = await world.redraw({ shell: START.shell, inventar: START.inventar });
    expect(result).toMatchObject({ main: [], inspect: ['kunde'], deleted: ['kunde'], unexplained: [] });
    expect(redrawReport(result)).toContain('kunde: one side deleted it, the other changed it');
    expect(world.files()).toEqual(before);
    expect(world.git('ls-files', '-s')).toBe(index);
  }
});

test('a reference main deleted goes with the commit that explains it', async () => {
  const world = merged({ ours: { kunde: PAGE }, theirs: { inventar: null } });
  const result = await world.redraw({ kunde: PAGE, shell: START.shell });
  expect(result).toMatchObject({ main: [{ name: 'inventar', over: 'main' }], inspect: [], unexplained: [] });
  expect(Object.keys(world.files()).join()).not.toContain('inventar');
});

test('a conflict somebody already edited by hand is refused, and the edit stays', async () => {
  // Each side changed another block, so the redraw could join the two and write over the edit.
  const world = merged({
    ours: { kunde: { blocks: { 1: 'black' }, text: 'Kunde\nHier\n' } },
    theirs: { kunde: { blocks: { 2: 'black' }, text: 'Kunde\nDort\n' } },
  });
  const path = join(world.repository, REFERENCE_FOLDER, 'kunde-linux');
  const untouched = world.files();
  for (const [type, edit] of [
    ['png', image({ 3: 'red' })],
    ['txt', Buffer.from('Kunde\nVon Hand\n')],
    ['txt', Buffer.from(world.text(`${REFERENCE_FOLDER}/kunde-linux.txt`).replace('Hier', 'Von Hand'))],
  ] as const) {
    const [conflict, index] = [readFileSync(`${path}.${type}`), world.git('ls-files', '-s')];
    writeFileSync(`${path}.${type}`, edit);
    await expect(world.redraw(START)).rejects.toThrow(`kunde-linux.${type}`);
    expect(readFileSync(`${path}.${type}`).equals(edit)).toBe(true);
    expect(world.git('ls-files', '-s')).toBe(index);
    writeFileSync(`${path}.${type}`, conflict);
  }
  // git's own conflict, untouched, is no edit.
  expect(world.files()).toEqual(untouched);
  expect(await world.redraw(START)).toMatchObject({ inspect: ['kunde'] });
});

test('a conflict put back as the message says is git’s own in every style, and a side taken by hand is not', async () => {
  for (const style of ['merge', 'diff3', 'zdiff3']) {
    const world = merged({
      ours: { kunde: PAGE },
      theirs: { kunde: RIVAL },
      style,
    });
    const reference = (type: string): string => `${REFERENCE_FOLDER}/kunde-linux.${type}`;
    for (const type of ['png', 'txt']) {
      // Git keeps the conflict open; the picture it leaves is this branch's, so only main's shows a choice.
      world.git('checkout', '--theirs', '--', reference(type));
      expect(world.conflicts()).toContain(reference(type));
      await expect(world.redraw(START)).rejects.toThrow(`already edited: kunde-linux.${type}`);
      world.git('checkout', '--merge', '--', reference(type));
    }
    world.git('checkout', '--ours', '--', reference('txt'));
    await expect(world.redraw(START)).rejects.toThrow('already edited: kunde-linux.txt');
    world.git('checkout', '--merge', '--', reference('txt'));
    expect(await world.redraw(START)).toMatchObject({ inspect: ['kunde'] });
  }
});

test('references staged during a run stop the redraw before it stages its own', async () => {
  const theirs = { blocks: { 8: 'red' }, text: START.kunde.text } as const;
  const world = merged({
    ours: { kunde: { ...START.kunde, blocks: { 1: 'black' } } },
    theirs: { kunde: theirs },
  });
  const both = { ...START.kunde, blocks: { 1: 'black', 8: 'red' } } as const;
  const outcome = world.redraw({ ...START, kunde: both }, 0, () => world.git('add', '-A'));
  await expect(outcome).rejects.toThrow('index');
  const kept = readFileSync(join(world.repository, REFERENCE_FOLDER, 'kunde-linux.png'));
  expect(kept.equals(image({ 1: 'black' }))).toBe(true);
});
