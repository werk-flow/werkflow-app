import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { isUuid } from '@werkflow/contracts/uuid';
import { androidUpdate, multipartUpdate } from '../e2e/updates/protocol';
import { clockEvidence } from '../e2e/updates/taps';

const at = '2026-12-23T09:00:00.000Z';

function exportedUpdate() {
  const folder = mkdtempSync(join(tmpdir(), 'phone-update-'));
  try {
    const android = { bundle: 'entry.hbc', assets: [{ path: 'image', ext: 'png' }] };
    writeFileSync(join(folder, 'metadata.json'), JSON.stringify({ fileMetadata: { android } }));
    writeFileSync(join(folder, 'entry.hbc'), 'abc');
    writeFileSync(join(folder, 'image'), '123');
    return androidUpdate(folder, 'apk-fingerprint', at);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

test('Expo v1 names the APK runtime and the unpadded base64url SHA-256 of every served file', () => {
  const { manifest, files } = exportedUpdate();
  expect(isUuid(manifest.id)).toBe(true);
  expect(manifest).toMatchObject({
    runtimeVersion: 'apk-fingerprint',
    createdAt: at,
    metadata: {},
    launchAsset: { hash: 'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0' },
    assets: [
      {
        fileExtension: '.png',
        contentType: 'image/png',
        hash: 'pmWkWSBCL51Bfkhn79xPuKBKHz__H6B-mY6G9_eieuM',
      },
    ],
  });
  const served = [manifest.launchAsset, ...manifest.assets].map(({ url, key }) => {
    expect(url).toBe(`http://localhost:4698/assets/${key}`);
    return files.get(new URL(url).pathname)?.bytes.toString();
  });
  expect(served).toEqual(['abc', '123']);
});

test('the unsigned multipart response carries a manifest or a timed rollback directive', () => {
  const { manifest } = exportedUpdate();
  for (const [part, name, value] of [
    [{ manifest }, 'manifest', manifest],
    [{ rollbackAt: at }, 'directive', { type: 'rollBackToEmbedded', parameters: { commitTime: at } }],
  ] as const) {
    const { headers, body } = multipartUpdate(part);
    const { 'content-type': type, ...common } = headers;
    expect(type).toMatch(/^multipart\/mixed; boundary=.+/);
    expect(common).toEqual({
      'expo-protocol-version': '1',
      'expo-sfv-version': '0',
      'cache-control': 'private, max-age=0',
    });
    const boundary = type.split('boundary=')[1];
    expect(body.split('\r\n')).toEqual([
      `--${boundary}`,
      `Content-Disposition: form-data; name="${name}"`,
      'Content-Type: application/json',
      '',
      JSON.stringify(value),
      `--${boundary}--`,
      '',
    ]);
  }
});

const unallocated = { allocationKind: 'unallocated', jobId: null } as const;
const selections: TimeActivitySelection[] = [
  { kind: 'travel', ...unallocated, travelRoute: 'unspecified', travelRole: 'unspecified' },
  { kind: 'work', ...unallocated },
  { kind: 'break', allocationKind: 'none' },
];
const owner = { actorUserId: crypto.randomUUID(), organizationId: crypto.randomUUID() };
const taps = selections.map((selection, index) => ({
  ...owner,
  operationId: crypto.randomUUID(),
  action: index === 0 ? 'start' : 'switch',
  selection,
  capturedAt: at,
}));
const report = { build: '1', bundle: 'embedded', embedded: true, emergency: false, next: 'none', taps };
function batch(events: typeof taps) {
  return events.map(({ action, selection, ...event }) => ({
    ...event,
    kind: 'time.transition',
    sentAt: at,
    payload: { action, expectedSessionId: null, expectedVersion: null, acknowledgeLong: false, selection },
  }));
}

const job: TimeActivitySelection = { kind: 'work', allocationKind: 'job', jobId: crypto.randomUUID() };
const changeWork = (change: Partial<(typeof taps)[number]>) =>
  taps.map((tap) => (tap.selection.kind === 'work' ? { ...tap, ...change } : tap));
for (const [reason, changed] of [
  ['another actor', changeWork({ actorUserId: crypto.randomUUID() })],
  ['another organization', changeWork({ organizationId: crypto.randomUUID() })],
  ['a new job allocation', changeWork({ selection: job })],
  ['reversed order', taps.toReversed()],
] as const) {
  test(`restart and delivery both reject ${reason}`, () => {
    const clock = clockEvidence();
    clock.observe(report);
    expect(() => clock.observe({ ...report, build: '2', taps: changed })).toThrow(
      'lost or changed unsent taps',
    );
    clock.reconnect();
    clock.receive({ operations: batch(changed) });
    expect(() => clock.verify(3)).toThrow('once each in order');
  });
}

test('loss and replay fail even if the recorded count looks right', () => {
  const operations = batch(taps);
  const clock = clockEvidence();
  clock.observe(report);
  expect(() => clock.observe({ ...report, build: '2', taps: [] })).toThrow('lost or changed unsent taps');
  clock.reconnect();
  clock.receive({ operations });
  clock.verify(3);
  clock.receive({ operations: operations.slice(0, 1) });
  expect(() => clock.verify(3)).toThrow('once each in order');
});
