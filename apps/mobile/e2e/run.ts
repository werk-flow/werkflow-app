import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { APP_VARIANTS } from '../src/variant.ts';
import {
  addPicture,
  androidDevice,
  androidSdk,
  buttonBar,
  deviceStates,
  driverErrors,
  iosSimulator,
  output,
  setButtonBar,
  waitForIos,
} from './devices.ts';
import {
  ALLOWED_ANDROID_PERMISSIONS,
  ALLOWED_IOS_USAGE_DESCRIPTIONS,
  androidPermissions,
  iosUsageDescriptions,
  permissionProblems,
} from './permissions.ts';
import { backupProblems, extractionRulesFile } from './backup-rules.ts';
import { ELSEWHERE_PORT, STAND_IN_PORT } from './stand-in.ts';
import { androidStoredFiles, iosStoredFiles, storedFileProblems } from './stored-file.ts';
import { MAESTRO } from './tools.ts';

// A device job's body (docs/technical/architecture.md, "Run the app on a device"): builds the app
// once as a Release build with its JavaScript inside, checks its permissions and backup rules, installs it, runs the
// Maestro flows against the stand-in server of this machine and proves that what the app stored is
// encrypted. No step signs with a secret or uses an account.
// Usage: bun apps/mobile/e2e/run.ts <android|ios> [--no-build] [<flow file>]
// --no-build runs the flows on the build of an earlier call. One flow alone leaves the stored file unread.
const [platform, ...rest] = process.argv.slice(2);
const build = !rest.includes('--no-build');
const [flow, ...extra] = rest.filter((argument) => argument !== '--no-build');
if ((platform !== 'android' && platform !== 'ios') || extra.length || flow?.startsWith('-')) {
  console.error('Usage: bun apps/mobile/e2e/run.ts <android|ios> [--no-build] [<flow file>]');
  process.exit(2);
}
if (platform === 'ios' && process.platform !== 'darwin')
  throw new Error('An iOS build needs macOS with Xcode, so this machine cannot run it.');

// Its own app, which knows only the stand-in server: no flow reaches staging or PROD.
const variant = 'test';
const { applicationId } = APP_VARIANTS[variant];
const app = resolve(import.meta.dir, '..');
const logs = resolve(app, '../../.agent-logs/mobile', platform);
mkdirSync(logs, { recursive: true });

/**
 * Runs a command in `cwd` with its output in a log of its own, whose end a failure shows. Output that
 * matches `stopAt` ends the command at once.
 */
async function logged(
  name: string,
  command: string,
  args: readonly string[],
  { cwd = app, stopAt }: { cwd?: string; stopAt?: RegExp } = {},
): Promise<void> {
  const log = join(logs, `${name}.log`);
  const started = Date.now();
  console.info(`[mobile] ${name}: ${command} ${args.join(' ')}`);
  const file = openSync(log, 'w');
  const child = spawn(command, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      APP_VARIANT: variant,
      CI: '1',
      EXPO_NO_TELEMETRY: '1',
      LANG: 'en_US.UTF-8',
      MAESTRO_CLI_NO_ANALYTICS: '1',
    },
  });
  let said = '';
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk: Buffer) => {
      writeSync(file, chunk);
      if (!stopAt) return;
      said += chunk.toString();
      if (stopAt.test(said)) child.kill();
    });
  // `close` comes after the last output. A command that does not start fails here.
  await once(child, 'close').finally(() => closeSync(file));
  if (child.exitCode !== 0) {
    console.error(readFileSync(log, 'utf8').split('\n').slice(-120).join('\n'));
    throw new Error(`${name} ended with ${child.signalCode ?? child.exitCode}. Its log: ${log}`);
  }
  console.info(`[mobile] ${name}: passed in ${Math.round((Date.now() - started) / 1000)} s`);
}

/**
 * The stand-in server beside the flows, in a process of its own, so no work of this one holds an answer back. It says
 * itself that it is ready, because the ports also answer when another checkout's server holds them.
 */
async function startStandIn() {
  const log = join(logs, 'stand-in.log');
  const file = openSync(log, 'w');
  const server = spawn(process.execPath, [join(import.meta.dir, 'stand-in.ts')], {
    stdio: ['ignore', file, file, 'ipc'],
  });
  await new Promise<void>((ready, failed) => {
    server.once('message', () => ready());
    server.once('error', failed);
    server.once('exit', () => failed(new Error(`The stand-in server did not start. Its output: ${log}`)));
  });
  return server;
}

// The name in steps/keyboard-ready.yaml, and Maestro's line for the end of a flow.
const KEYBOARD_CHECK = 'Keyboard ready';
const KEYBOARD_PASSED = `[Passed] ${KEYBOARD_CHECK} `;
const KEYBOARD_FAILED = /^\[Failed\] Keyboard ready /m;

const prebuild = (): Promise<void> =>
  logged('prebuild', resolve(app, '../../node_modules/.bin/expo'), [
    'prebuild',
    '--clean',
    '--no-install',
    '--platform',
    platform,
  ]);

const APK = join(app, 'android/app/build/outputs/apk/release/app-release.apk');
async function buildAndroid(): Promise<void> {
  await prebuild();
  // The emulator's architecture only. The template signs with its own public debug key.
  await logged(
    'build',
    './gradlew',
    [
      'assembleRelease',
      '--no-daemon',
      '--build-cache',
      '--console=plain',
      '-PreactNativeArchitectures=x86_64',
    ],
    { cwd: join(app, 'android') },
  );
}
/** What `aapt2 dump` says about the built app. */
function aapt2Dump(what: string, ...more: string[]): string {
  const tools = join(androidSdk(), 'build-tools');
  const newest = readdirSync(tools).toSorted((left, right) =>
    right.localeCompare(left, 'en', { numeric: true }),
  )[0];
  if (!newest) throw new Error(`${tools} holds no build tools.`);
  return output(join(tools, newest, 'aapt2'), ['dump', what, APK, ...more]);
}
const androidAppPermissions = (): string[] => androidPermissions(aapt2Dump('permissions'));
/** Why a backup or another phone could get the app's files, read from the built app. */
function androidBackupProblems(): string[] {
  const manifest = aapt2Dump('xmltree', '--file', 'AndroidManifest.xml');
  const file = extractionRulesFile(manifest, aapt2Dump('resources'));
  return backupProblems(manifest, file ? aapt2Dump('xmltree', '--file', file) : '');
}

const IOS = join(app, 'ios');
const IOS_PRODUCTS = join(IOS, 'build/Build/Products/Release-iphonesimulator');
const XCODE_CACHE = join(homedir(), 'Library/Caches/werkflow-xcode');
const named = (folder: string, suffix: string): string => {
  const name = readdirSync(folder).find((entry) => entry.endsWith(suffix));
  if (!name) throw new Error(`${folder} holds no ${suffix}.`);
  return name;
};
async function buildIos(): Promise<void> {
  await prebuild();
  await logged('pods', 'pod', ['install'], { cwd: IOS });
  const workspace = named(IOS, '.xcworkspace');
  await logged(
    'build',
    'xcodebuild',
    [
      ...['-workspace', workspace, '-scheme', workspace.replace('.xcworkspace', '')],
      ...['-configuration', 'Release', '-sdk', 'iphonesimulator'],
      ...['-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', 'build'],
      // Signed with no account (`-`): iOS gives an app without any signature no place in the Keychain.
      ...['ARCHS=arm64', 'CODE_SIGN_IDENTITY=-', 'COMPILER_INDEX_STORE_ENABLE=NO'],
      // Xcode's compilation cache, which the next build on the same toolchain reads.
      ...['COMPILATION_CACHE_ENABLE_CACHING=YES', `COMPILATION_CACHE_CAS_PATH=${XCODE_CACHE}`, 'build'],
    ],
    { cwd: IOS },
  );
}
const iosApp = (): string => join(IOS_PRODUCTS, named(IOS_PRODUCTS, '.app'));
const iosAppPermissions = (): string[] =>
  iosUsageDescriptions(
    JSON.parse(output('plutil', ['-convert', 'json', '-o', '-', join(iosApp(), 'Info.plist')])),
  );

/** Runs one step of the cleanup. Its failure fails the run too, and never takes the place of the error that ended it. */
async function cleanUp(what: string, step: () => void | Promise<void>): Promise<void> {
  try {
    await step();
  } catch (error) {
    console.error(`[mobile] the cleanup of ${what} failed as well:`, error);
    process.exitCode = 1;
  }
}

let device = platform === 'ios' ? iosSimulator() : undefined;
let ownBar: ReturnType<typeof buttonBar> | undefined;
let standIn: Awaited<ReturnType<typeof startStandIn>> | undefined;
try {
  if (build) await (platform === 'android' ? buildAndroid : buildIos)();

  const problems =
    platform === 'android'
      ? permissionProblems(androidAppPermissions(), ALLOWED_ANDROID_PERMISSIONS)
      : permissionProblems(iosAppPermissions(), ALLOWED_IOS_USAGE_DESCRIPTIONS);
  for (const problem of problems)
    console.error(`::error title=Permissions::${problem} (apps/mobile/e2e/permissions.ts).`);
  const backup = platform === 'android' ? androidBackupProblems() : [];
  for (const problem of backup)
    console.error(`::error title=Backup::${problem} (apps/mobile/e2e/backup-rules.ts).`);
  // The flows still run, so one job reports all.
  if (problems.length + backup.length) process.exitCode = 1;

  if (device) waitForIos(device.id);
  device ??= await androidDevice(logs);
  console.info(`[mobile] device: ${device.id}`);
  if (platform === 'android')
    await logged('install', join(androidSdk(), 'platform-tools/adb'), [
      '-s',
      device.id,
      'install',
      '-r',
      APK,
    ]);
  else await logged('install', 'xcrun', ['simctl', 'install', device.id, iosApp()]);
  const { id } = device;
  // The phone's own localhost leads to this machine: on iOS by itself, on Android through adb.
  if (platform === 'android') {
    for (const port of [STAND_IN_PORT, ELSEWHERE_PORT])
      output(join(androidSdk(), 'platform-tools/adb'), ['-s', id, 'reverse', `tcp:${port}`, `tcp:${port}`]);
    addPicture(id, join(import.meta.dir, 'media/heating.jpg'));
  }
  standIn = await startStandIn();
  device.checkOffline?.();
  /**
   * Runs flow files in their order and shows what Maestro says. On a device this job started, the first
   * call checks the keyboard before its flows: Maestro takes over a minute to start, so the check has no
   * call of its own. Maestro would go on after a failed check, so the job ends it there.
   */
  let checkKeyboard = device.own;
  const maestro = async (
    name: string,
    files: readonly string[],
    values: readonly string[] = [],
  ): Promise<void> => {
    const results = join(logs, name);
    rmSync(results, { recursive: true, force: true });
    const checks = checkKeyboard;
    checkKeyboard = false;
    const says = (): string => readFileSync(join(logs, `${name}.log`), 'utf8');
    try {
      await logged(
        name,
        MAESTRO,
        [
          ...['--device', id, 'test', '--test-output-dir', results],
          ...[`APP_ID=${applicationId}`, ...values].flatMap((value) => ['-e', value]),
          ...(checks ? [join(import.meta.dir, 'steps/keyboard-ready.yaml')] : []),
          ...files,
        ],
        checks ? { stopAt: KEYBOARD_FAILED } : {},
      );
    } catch (error) {
      if (!checks || says().includes(KEYBOARD_PASSED)) throw error;
      const driver = driverErrors(
        // Maestro may have ended before it wrote anything.
        (existsSync(results) ? readdirSync(results, { encoding: 'utf8', recursive: true }) : [])
          .filter((file) => file.endsWith('device-xctest.log'))
          .map((file) => readFileSync(join(results, file), 'utf8')),
      );
      throw new Error(
        `The new device is not ready, so no flow ran. ${
          driver.length
            ? `Maestro's driver on the iPhone failed: ${driver.join(' ')}`
            : 'Its keyboard did not deliver what was typed, or the app did not start. The log above names the step.'
        }`,
        { cause: error },
      );
    }
    console.info(says());
    if (!checks) return;
    const typed = readdirSync(results, { encoding: 'utf8', recursive: true })
      .filter((file) => file.includes(KEYBOARD_CHECK) && file.endsWith('maestro.log'))
      .flatMap((file) => readFileSync(join(results, file), 'utf8').match(/Inputting text: /g) ?? []);
    console.info(`[mobile] keyboard: ready after typing ${typed.length} time(s)`);
  };
  const folder = join(import.meta.dir, 'flows');
  // The last flow leaves its day on the phone, and the file proof below reads it.
  const last = 'today-offline.yaml';
  const flows = [...readdirSync(folder).filter((name) => name !== last), last].map((name) =>
    join(folder, name),
  );
  const runFlows = (name: string): Promise<void> =>
    maestro(name, flow ? flow.split(',').map((file) => resolve(file)) : flows);
  const failed: string[] = [];
  const kept = (error: unknown): void => void failed.push(String(error));
  // Proof only: `none` takes the pictures alone.
  if (flow === 'none') ownBar = platform === 'android' ? buttonBar(id) : ownBar;
  else if (platform === 'android') {
    // Android phones show three buttons or one gesture line at the edge where the app's bar stands.
    ownBar = buttonBar(id);
    for (const bar of ['three-buttons'] as const) {
      await setButtonBar(id, bar);
      await runFlows(`flows-${bar}`).catch(kept);
    }
  }
  // Proof only: every screen of the field work in both themes, at 100 % and 200 % text. A step that fails
  // costs its own pictures only, and the run still ends red.
  const pictures = async (): Promise<void> => {
    const steps = join(import.meta.dir, 'steps');
    const tell = (...args: string[]): Promise<void> =>
      platform === 'android'
        ? logged('look', join(androidSdk(), 'platform-tools/adb'), ['-s', id, 'shell', ...args])
        : logged('look', 'xcrun', ['simctl', 'ui', id, ...args]);
    const look = async (theme: string, text: string): Promise<void> => {
      if (platform === 'android') {
        await tell('cmd', 'uimode', 'night', theme === 'dark' ? 'yes' : 'no');
        await tell('settings', 'put', 'system', 'font_scale', text === '200' ? '2.0' : '1.0');
      } else {
        await tell('appearance', theme);
        await tell('content_size', text === '200' ? 'accessibility-large' : 'large');
      }
    };
    const part = (step: string, name = step, values: string[] = []): Promise<void> =>
      maestro(name, [join(steps, `${step}.yaml`)], values).catch(
        (error: unknown) => void failed.push(`${name}: ${String(error)}`),
      );
    if (platform === 'android') {
      // The look at the stored files made adb root, and its restart forgot where the phone's localhost leads.
      for (const port of [STAND_IN_PORT, ELSEWHERE_PORT])
        output(join(androidSdk(), 'platform-tools/adb'), ['-s', id, 'reverse', `tcp:${port}`, `tcp:${port}`]);
      await setButtonBar(id, 'three-buttons');
    }
    // Run 51773356937 gave Android's pictures at 200 %, except one, and none of the iPhone's.
    const all = ['light-100', 'dark-100', 'light-200', 'dark-200'];
    const large = ['light-200', 'dark-200'];
    const light = ['light-100', 'light-200'];
    const iphone = platform === 'ios';
    const groups: [start: string[], parts: string[], looks: string[]][] = [
      [[], ['pictures-start'], light],
      [['pictures-draft', 'pictures-report-refused'], ['pictures-sent-again'], iphone ? all : ['light-200']],
      [['pictures-booking-refused'], ['pictures-titles', 'pictures-offline'], light],
      ...(iphone
        ? ([
            [[], ['pictures'], ['light-200']],
            [[], ['pictures', 'pictures-offline'], ['dark-200']],
            [['pictures-draft'], ['pictures-heute'], large],
          ] satisfies [string[], string[], string[]][])
        : []),
    ];
    for (const [start, parts, looks] of groups) {
      await look('light', '100');
      for (const step of start) await part(step, `${step}-for-${parts[0]}`);
      for (const which of looks) {
        const [theme = '', text = ''] = which.split('-');
        await look(theme, text);
        const values = [
          `LOOK=${platform}-${which}`,
          `LONG=${text === '200' ? 12 : 6}`,
          `SHORT=${text === '200' ? 4 : 2}`,
        ];
        for (const step of parts) await part(step, `${step}-${which}`, values);
      }
    }
    await look('light', '100');
  };
  if (!flow) {
    const files = await (platform === 'android' ? androidStoredFiles : iosStoredFiles)(id, applicationId);
    for (const [name, { length }] of Object.entries(files)) console.info(`[mobile] ${name}: ${length} bytes`);
    const plain = storedFileProblems(files);
    if (plain.length) throw new Error(`The stored day is not proven encrypted: ${plain.join(', ')}.`);
    console.info('[mobile] the stored day is encrypted');
  }
  await pictures();
  // After the pictures, so a question of the phone that a flow leaves open covers none of them.
  if (platform === 'ios') await runFlows('flows').catch(kept);
  if (failed.length) throw new Error(failed.join('\n'));
} catch (error) {
  // Before the cleanup, which changes the device. The error itself names the command that failed.
  if (platform === 'android' && device) console.error(`[mobile] at the failure: ${deviceStates()}`);
  throw error;
} finally {
  standIn?.kill();
  // A device of this run is gone after it, so only yours gets its own bar back.
  const { own, id, stop } = device ?? {};
  const bar = ownBar;
  if (id && !own && bar) await cleanUp('the button bar', () => setButtonBar(id, bar));
  if (stop) await cleanUp('the device', stop);
}
