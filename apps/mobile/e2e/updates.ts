import { constants, copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { APP_VARIANTS } from '../src/variant';
import { adb, androidDevice, output, setButtonBar } from './devices';
import { STAND_IN_PORT } from './stand-in';
import { MAESTRO } from './tools';
import { updateServer } from './updates/server';

const app = resolve(import.meta.dir, '..');
// Metro sees this platform layout only in the disposable test checkout.
if (process.argv[2] === '--prepare') {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.APP_VARIANT !== 'test')
    throw new Error('Prepare the Android layout only in the test job.');
  copyFileSync(
    require.resolve('./updates/layout.tsx'),
    join(app, 'src/app/_layout.android.tsx'),
    constants.COPYFILE_EXCL,
  );
  process.exit(0);
}

const logs = resolve(app, '../../.agent-logs/mobile/updates');
const { applicationId } = APP_VARIANTS.test;
const newer = join(app, 'android/app/build/outputs/apk/release/app-release.apk');
const runtime = output('unzip', ['-p', newer, 'assets/fingerprint']);
if (!runtime) throw new Error('The APK contains no runtime fingerprint.');

mkdirSync(logs, { recursive: true });
const device = await androidDevice(logs);
if (!device.own) throw new Error('The update proof needs a fresh emulator.');
const { id } = device;
async function flow(name: string) {
  const file = join(import.meta.dir, 'updates', `${name}.yaml`);
  const outputDir = join(logs, name);
  const maestro = Bun.spawn(
    [MAESTRO, '--device', id, 'test', '--test-output-dir', outputDir, '-e', `APP_ID=${applicationId}`, file],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  if ((await maestro.exited) !== 0) throw new Error(`Maestro failed in ${name}.`);
}

try {
  const server = await updateServer(join(app, 'dist'), runtime);
  try {
    // As in the normal phone run, let Android finish going offline during installation.
    adb('-s', id, 'install', join(app, 'first.apk'));
    await setButtonBar(id, 'three-buttons');
    const port = `tcp:${STAND_IN_PORT}`;
    adb('-s', id, 'reverse', port, port);
    device.checkOffline?.();
    await flow('record');
    adb('-s', id, 'install', '-r', newer);
    server.upgrade();
    await flow('upgrade');
    await server.verify();
  } finally {
    server.close();
  }
} finally {
  device.stop();
}
