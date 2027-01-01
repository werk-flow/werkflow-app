// The fingerprint check runs a pull request's code with a read-only token, and the workflow that
// labels its result holds the one write permission and never touches that code.
// check:changed scans .github/workflows/native-*.yml
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseResult, RESULT_FILE, RESULT_MAX_BYTES } from '../mobile/native-change';
import { z } from '../zod';
import { readWorkflow } from './ci-workflow';
import { temporaryDirectory } from './temporary-directory';

const check = readWorkflow('native-fingerprint.yml');
const label = readWorkflow('native-change-label.yml');

test('the check starts on every head of a pull request and may only read', () => {
  expect(check.at('on')).toEqual({ pull_request: { types: ['opened', 'synchronize', 'reopened'] } });
  expect(check.at('permissions')).toEqual({});
  expect(check.at('jobs', 'scope', 'permissions')).toEqual({ contents: 'read', 'pull-requests': 'read' });
  expect(check.at('jobs', 'fingerprint', 'permissions')).toEqual({ contents: 'read' });
  expect(check.at('jobs', 'result', 'permissions')).toEqual({});
});

test("the jobs that run the pull request's code keep no token in their checkout", () => {
  for (const job of ['scope', 'fingerprint']) {
    expect(check.at('jobs', job, 'steps', 0, 'uses')).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
    expect(check.at('jobs', job, 'steps', 0, 'with', 'persist-credentials')).toBe(false);
  }
  // A checkout that is cut off cannot remove its own.
  expect(check.at('jobs', 'scope', 'steps', 1)).toEqual({
    if: "steps.checkout.outcome != 'success'",
    run: 'rm -f "$RUNNER_TEMP"/git-credentials-*.config',
  });
});

test('the label workflow follows the check and holds one write permission', () => {
  expect(label.at('on')).toEqual({
    workflow_run: { workflows: [check.text('name')], types: ['completed'] },
  });
  expect(label.at('permissions')).toEqual({});
  expect(label.at('jobs', 'label', 'permissions')).toEqual({
    actions: 'read',
    contents: 'read',
    'pull-requests': 'write',
  });
});

test('the label workflow checks out main, installs nothing and hands no event field to a step', () => {
  expect(label.at('jobs', 'label', 'steps')).toHaveLength(3);
  const step = (index: number, ...path: string[]) => label.at('jobs', 'label', 'steps', index, ...path);
  expect(step(0, 'uses')).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
  expect(step(0, 'with', 'ref')).toBe('main');
  expect(step(0, 'with', 'persist-credentials')).toBe(false);
  expect(step(1, 'uses')).toMatch(/^oven-sh\/setup-bun@[0-9a-f]{40}$/);
  expect(step(1, 'with', 'no-cache')).toBe(true);
  expect(step(2, 'run')).toBe('bun scripts/ci/native-change.ts label');
  expect(step(2, 'env')).toEqual({ GH_TOKEN: '${{ github.token }}' });
});

test("one label job at a time writes a branch's labels, and none is cut off", () => {
  expect(label.at('concurrency')).toEqual({
    group:
      'native-change-label-${{ github.event.workflow_run.head_repository.full_name }}:${{ github.event.workflow_run.head_branch }}',
    'cancel-in-progress': false,
  });
});

async function extraSources() {
  const config: unknown = await import('../../apps/mobile/fingerprint.config.js');
  return z
    .object({
      default: z.object({
        extraSources: z.array(
          z.union([
            z.object({ type: z.literal('dir'), filePath: z.string() }),
            z.object({ type: z.literal('contents'), id: z.string(), contents: z.string() }),
          ]),
        ),
      }),
    })
    .parse(config).default.extraSources;
}

test('a patch of a package that builds the app counts, though its version stays', async () => {
  const sources = await extraSources();
  const app = join(import.meta.dir, '../../apps/mobile');
  const hashed = sources.flatMap((source): unknown[] =>
    source.type === 'dir'
      ? [JSON.parse(readFileSync(join(app, source.filePath, 'package.json'), 'utf8'))]
      : [],
  );
  for (const name of ['react-native', '@react-native/gradle-plugin', '@expo/prebuild-config', 'xcode'])
    expect(hashed).toContainEqual(expect.objectContaining({ name }));
});

test('the result step writes a result the label workflow accepts, and fails without both fingerprints', () => {
  const folder = temporaryDirectory('native-fingerprint-');
  const write = (OWED: string, RESULT: string, ANDROID = '', IOS = '') =>
    check.runStep('result', 'Write the result', { cwd: folder, env: { OWED, RESULT, ANDROID, IOS } });
  expect(write('false', 'skipped').passed).toBe(true);
  // The last one is a scope job that failed.
  for (const failed of [write('true', 'failure', 'true'), write('true', 'cancelled'), write('', 'skipped')]) {
    expect(failed.passed).toBe(false);
    expect(failed.output).toContain('a native change is possible');
  }
  expect(existsSync(join(folder, RESULT_FILE))).toBe(false);
  expect(write('true', 'success', 'false', 'true').passed).toBe(true);
  const text = readFileSync(join(folder, RESULT_FILE), 'utf8');
  expect(parseResult(text)).toEqual({ android: false, ios: true });
  expect('{"android":false,"ios":false}\n'.length).toBeLessThanOrEqual(RESULT_MAX_BYTES);
});

test('a rerun replaces its own artifact, so one result is left', () => {
  expect(check.at('jobs', 'result', 'steps', 1, 'with')).toMatchObject({
    name: RESULT_FILE,
    path: RESULT_FILE,
    archive: false,
    overwrite: true,
  });
});

test('a rollback cannot run the pre-report photo sender against held report photos', async () => {
  expect(await extraSources()).toContainEqual({ type: 'contents', id: 'reportPhotoStore', contents: '1' });
});

test('a rollback cannot send material that a lost membership stopped, or keep what an accepted take holds', async () => {
  expect(await extraSources()).toContainEqual({
    type: 'contents',
    id: 'materialBookingStore',
    contents: '2',
  });
});

test('a rollback cannot take over a queue with visit outcomes', async () => {
  expect(await extraSources()).toContainEqual({ type: 'contents', id: 'visitOutcomeStore', contents: '1' });
});

test('a rollback cannot edit frozen reports, bypass decisions or mistake a decision refusal for lost membership', async () => {
  expect(await extraSources()).toContainEqual({
    type: 'contents',
    id: 'customerDecisionStore',
    contents: '2',
  });
});

test('a rollback cannot open an ended session by overlooking its mark', async () => {
  expect(await extraSources()).toContainEqual({ type: 'contents', id: 'sessionEndMark', contents: '1' });
});

test('a rollback cannot send a time whose stop waits beside the database', async () => {
  expect(await extraSources()).toContainEqual({ type: 'contents', id: 'timeStopStore', contents: '1' });
});
