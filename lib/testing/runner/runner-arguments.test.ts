// check:changed scans scripts/run-playwright.ts scripts/boat/build-snapshot.ts
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import { parseRunnerArguments } from './runner-arguments';
import {
  backendOriginFromUrl,
  validateDiagnosticProvenance,
  validateExecutedSelection,
} from '../evidence/test-evidence';

describe('runner argument and evidence boundaries', () => {
  test('distinguishes missing and invalid URLs without accepting either as provenance', () => {
    for (const value of [undefined, '', '  ']) expect(backendOriginFromUrl(value)).toBe('missing');
    for (const value of ['not-a-url', 'invalid://missing', 'file:///private'])
      expect(backendOriginFromUrl(value)).toBe('invalid');
    expect(backendOriginFromUrl(' https://example.test/path ')).toBe('https://example.test');
  });
  for (const argument of [
    'p1-16.spec.ts',
    '--shard=1/2',
    '--grep-invert=x',
    '--retries=2',
    '--workers=4',
    '--fully-parallel',
    '--config=other.ts',
    '--output=temp',
    '--reporter=list',
    '--project=smoke',
    '--repeat-each=2',
    '--list',
    '--rerun-grant=retired',
  ]) {
    test(`rejects runner bypass ${argument}`, () => {
      expect(() => parseRunnerArguments('group', [argument])).toThrow('Unsupported runner argument');
    });
  }
  test('accepts only an explicit focused selection and rejects ambiguous repeated flags', () => {
    expect(parseRunnerArguments('iteration', ['--grep', '@P1-16', '--target=local'])).toEqual({
      '--grep': '@P1-16',
      '--target': 'local',
    });
    expect(() => parseRunnerArguments('iteration', ['--grep=x', '--grep=y'])).toThrow('cannot be repeated');
    expect(() => parseRunnerArguments('group', ['--group=golden:gg-00', '--grep=x'])).toThrow(
      'Group acceptance requires --group',
    );
  });
  test('takes the compared screen as an argument of its own, which no group has', () => {
    const args = ['--grep', '@ACCEPT shk-betrieb (?:admin-kunden)', '--compare', 'admin-kunden'];
    expect(parseRunnerArguments('iteration', args)['--compare']).toBe('admin-kunden');
    expect(() => parseRunnerArguments('group', ['--group=audit:x', '--compare=admin-kunden'])).toThrow(
      'Group acceptance requires --group',
    );
  });
  test.each([
    ['scripts/run-playwright.ts iteration audit --grep @ACCEPT --help', 'Unsupported runner argument --help'],
    ['scripts/boat/build-snapshot.ts --help', 'boat:snapshot takes no arguments'],
  ])('%s is refused before Boat is asked', (command, refusal) => {
    // The empty home holds no Boat key, so a run that got as far as Boat would name the missing key.
    const { status, stderr } = spawnSync(process.execPath, command.split(' '), {
      cwd: join(import.meta.dir, '../../..'),
      encoding: 'utf8',
      env: {
        NODE_ENV: process.env.NODE_ENV,
        PATH: process.env.PATH,
        HOME: temporaryDirectory('no-boat-key-'),
      },
    });
    expect(status).toBe(1);
    expect(stderr).toContain(refusal);
  });
  test('requires exact execution once per selected identity', () => {
    const outcome = { id: 'scenario-a', status: 'passed' as const, durationMilliseconds: 10 };
    expect(validateExecutedSelection({ selectedTestIds: [outcome.id], outcomes: [outcome] })).toEqual([]);
    expect(
      validateExecutedSelection({ selectedTestIds: ['scenario-a', 'scenario-b'], outcomes: [outcome] }),
    ).not.toEqual([]);
    expect(
      validateExecutedSelection({ selectedTestIds: [outcome.id], outcomes: [outcome, outcome] }),
    ).not.toEqual([]);
    expect(
      validateExecutedSelection({
        selectedTestIds: [outcome.id],
        outcomes: [{ ...outcome, status: 'skipped' }],
      }),
    ).not.toEqual([]);
    expect(
      validateExecutedSelection({
        selectedTestIds: [outcome.id],
        outcomes: [outcome],
        candidateBefore: 'before',
        candidateAfter: 'after',
      }),
    ).toContain(
      'Application, test or environment inputs changed during the browser run; this attempt cannot certify the candidate.',
    );
  });
  test('rejects retained backend, suite, bucket and endpoint mismatches before restore', () => {
    const source = {
      suite: 'golden' as const,
      target: 'local' as const,
      backendOrigin: 'http://172.20.1.1:54321',
      r2Bucket: 'local-bucket',
      storageEndpoint: 'http://172.20.1.1:54321/storage/v1/s3',
    };
    expect(validateDiagnosticProvenance(source, source)).toEqual([]);
    expect(
      validateDiagnosticProvenance(
        { ...source, backendOrigin: 'null' },
        { ...source, backendOrigin: 'null' },
      ),
    ).not.toEqual([]);
    expect(validateDiagnosticProvenance(undefined, source)).toHaveLength(1);
    for (const override of [
      { suite: 'audit' as const },
      { target: 'cloud' as const },
      { backendOrigin: 'http://172.22.1.1:54321' },
      { r2Bucket: 'other' },
      { storageEndpoint: null },
    ]) {
      expect(validateDiagnosticProvenance(source, { ...source, ...override })).toHaveLength(1);
    }
  });
});
