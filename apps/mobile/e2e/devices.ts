import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { z } from '@werkflow/contracts/zod';
import { EMULATOR, SYSTEM_IMAGE } from './tools.ts';

/** The trimmed output of a command; a failure throws with its errors. */
export function output(command: string, args: readonly string[], timeout = 0): string {
  const ran = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    killSignal: 'SIGKILL',
  });
  if (ran.status !== 0)
    throw new Error(
      `${command} ${args.join(' ')} ended with ${ran.error?.message ?? ran.status}: ${ran.stderr}`,
    );
  return ran.stdout.trim();
}

/**
 * A device the flows run on. `own` says that this run started it: `stop` ends such a one, and leaves
 * yours alone. `checkOffline` throws when the emulator this run took offline still has a network.
 */
type Device = { id: string; own: boolean; stop: () => void; checkOffline?: () => void };

/** The Android SDK, which holds adb and aapt2. */
export function androidSdk(): string {
  const sdk = process.env.ANDROID_HOME;
  if (!sdk) throw new Error('ANDROID_HOME names no Android SDK.');
  return sdk;
}

export const adbWithTimeout = (timeout: number, ...args: string[]): string =>
  output(join(androidSdk(), 'platform-tools/adb'), args, timeout);

export const adb = (...args: string[]): string => adbWithTimeout(0, ...args);

/**
 * Puts a picture into an Android phone's library and returns once the library lists it. The phone's picker
 * reads its list a single time as it opens, and Maestro's `addMedia` returns before the picture is in it.
 */
export function addPicture(id: string, file: string): void {
  const stored = `/storage/emulated/0/Pictures/${basename(file)}`;
  adb('-s', id, 'push', file, stored);
  const content = (...args: string[]): string => adb('-s', id, 'shell', 'content', ...args);
  content('call', '--uri', 'content://media', '--method', 'scan_file', '--arg', stored);
  const listed = content('query', '--uri', 'content://media/external/images/media', '--projection', '_data');
  if (!listed.includes(stored)) throw new Error(`The phone's library does not list ${stored}: ${listed}`);
}

/** What adb says of every device, such as `emulator-5584 offline`, or why it says nothing. It never throws. */
export function deviceStates(): string {
  try {
    return adb('devices').split('\n').slice(1).join(', ').replaceAll('\t', ' ') || 'adb sees no device';
  } catch (error) {
    return String(error);
  }
}

/** Why Maestro's driver on an iPhone ended by itself, from its logs: then no step of a flow says it. */
export const driverErrors = (logs: readonly string[]): string[] =>
  logs.flatMap((log) => log.match(/^.*: error: .*? : .+$/gm) ?? []);

/**
 * When the iPhone simulator lost a tap, from its log. Each tap brings a touch device of its own. Sometimes that
 * device goes while the finger is still down, so iOS cancels the touch and the button does nothing.
 */
export const lostTaps = (log: string): string[] =>
  [...log.matchAll(/digitizer did disappear:.*contacts: \[pathIndex: /g)].map(({ index }) => {
    const line = log.lastIndexOf('\n', index) + 1;
    return log.slice(line, line + '2026-12-26 08:56:51'.length);
  });

/** The ids `adb devices` lists as ready. */
const attachedDevices = (): string[] =>
  [...adb('devices').matchAll(/^(\S+)\tdevice$/gm)].flatMap((match) => match[1] ?? []);

/** What stands at Android's lower edge, by the value of its `navigation_mode` setting. */
const BUTTON_BARS: Record<string, ButtonBar | undefined> = { 0: 'three-buttons', 2: 'gestures' };
type ButtonBar = 'three-buttons' | 'gestures';
const shownBar = (id: string): ButtonBar | undefined =>
  BUTTON_BARS[adb('-s', id, 'shell', 'settings', 'get', 'secure', 'navigation_mode')];

/** The bar the phone shows. One that `setButtonBar` could not bring back is refused. */
export function buttonBar(id: string): ButtonBar {
  const bar = shownBar(id);
  if (!bar)
    throw new Error('This phone shows neither three buttons nor the gesture line. Set one of them first.');
  return bar;
}

/** Switches Android's button bar and waits until the new one stands. The job's own timeout ends a switch that never does. */
export async function setButtonBar(id: string, bar: ButtonBar): Promise<void> {
  const overlay = `com.android.internal.systemui.navbar.${bar === 'gestures' ? 'gestural' : 'threebutton'}`;
  adb('-s', id, 'shell', 'cmd', 'overlay', 'enable-exclusive', '--category', overlay);
  while (shownBar(id) !== bar) await Bun.sleep(200);
}

const AVD = 'werkflow-e2e';
/** The emulator's hardware: a mid-size phone. */
const AVD_CONFIG = {
  AvdId: AVD,
  'abi.type': 'x86_64',
  'disk.dataPartition.size': '4G',
  'hw.cpu.arch': 'x86_64',
  'hw.cpu.ncore': '4',
  'hw.keyboard': 'yes',
  // With physical Back and Home keys, API 36 draws white buttons even on a light navigation bar.
  'hw.mainKeys': 'no',
  'hw.lcd.density': '420',
  'hw.lcd.height': '2400',
  'hw.lcd.width': '1080',
  'hw.ramSize': '4096',
  'image.sysdir.1': SYSTEM_IMAGE,
  'tag.id': 'google_apis',
} as const;

/**
 * The port of the emulator a run starts, which gives its id. An emulator without a set port takes the
 * first free one from 5554 up, so this last one of the range never meets the one a person starts.
 */
const PORT = '5584';

/** The attached device or emulator, or a fresh pinned emulator, once Android has started on it. */
export async function androidDevice(logs: string): Promise<Device> {
  const [attached] = attachedDevices();
  if (attached) return { id: attached, own: false, stop: () => undefined };
  if (!existsSync(EMULATOR) || !existsSync(SYSTEM_IMAGE))
    throw new Error(
      'No Android device is attached and the pinned emulator is missing. Start an emulator, or run `bun apps/mobile/e2e/tools.ts emulator` on Linux with /dev/kvm.',
    );
  const avds = join(homedir(), '.android/avd');
  const folder = join(avds, `${AVD}.avd`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(avds, `${AVD}.ini`), `avd.ini.encoding=UTF-8\npath=${folder}\ntarget=android-36\n`);
  writeFileSync(
    join(folder, 'config.ini'),
    Object.entries(AVD_CONFIG)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
  );
  const log = join(logs, 'emulator.log');
  const file = openSync(log, 'w');
  const emulator = spawn(
    EMULATOR,
    [
      '-avd',
      AVD,
      '-sysdir',
      SYSTEM_IMAGE,
      '-wipe-data',
      '-no-window',
      '-no-audio',
      '-no-boot-anim',
      '-no-snapshot',
      '-no-metrics',
      '-gpu',
      'swiftshader',
      '-port',
      PORT,
    ],
    { stdio: ['ignore', file, file] },
  );
  const id = `emulator-${PORT}`;
  const started = (): boolean =>
    attachedDevices().includes(id) &&
    spawnSync(
      join(androidSdk(), 'platform-tools/adb'),
      ['-s', id, 'shell', 'getprop', 'sys.boot_completed'],
      {
        encoding: 'utf8',
      },
    ).stdout.trim() === '1';
  // The job's own timeout ends a start that never completes.
  while (!started()) {
    if (emulator.exitCode !== null || emulator.signalCode !== null)
      throw new Error(`The emulator ended before Android started:\n${readFileSync(log, 'utf8')}`);
    await Bun.sleep(1_000);
  }
  // Android still works off its first start, which can hold a tap past the default 400 ms. That is a
  // long press: a tab then shows its tooltip and does not open. 1500 is Android's own "Long" setting.
  adb('-s', id, 'shell', 'settings', 'put', 'secure', 'long_press_timeout', '1500');
  // With a network, a new Android loads Google's updates beside the first flow, its keyboard's too. The
  // app needs none: `adb reverse` leads its localhost to the stand-in server.
  adb('-s', id, 'shell', 'cmd', 'connectivity', 'airplane-mode', 'enable');
  const checkOffline = (): void => {
    const [network = 'no answer'] =
      /^\s*Active default network: .*$/m.exec(adb('-s', id, 'shell', 'dumpsys', 'connectivity')) ?? [];
    if (!network.endsWith(': none'))
      throw new Error(`The emulator is still online, so Google's updates can disturb the flows: ${network}`);
  };
  return { id, own: true, stop: () => emulator.kill(), checkOffline };
}

const simulatorsSchema = z.object({
  devices: z.record(z.string(), z.array(z.object({ udid: z.string(), name: z.string(), state: z.string() }))),
});

/**
 * The booted iPhone simulator, or the first iPhone of the newest iOS this Xcode has, starting. A new
 * simulator's first start takes minutes, so the build runs beside it; `waitForIos` waits for its end.
 */
export function iosSimulator(): Device {
  const { devices } = simulatorsSchema.parse(
    JSON.parse(output('xcrun', ['simctl', 'list', 'devices', 'available', '--json'])),
  );
  const phones = Object.entries(devices)
    .filter(([runtime]) => runtime.includes('.iOS-'))
    .toSorted(([left], [right]) => right.localeCompare(left, 'en', { numeric: true }))
    .flatMap(([, list]) => list.filter((device) => device.name.startsWith('iPhone')));
  const booted = phones.find((device) => device.state === 'Booted');
  if (booted) return { id: booted.udid, own: false, stop: () => undefined };
  const [phone] = phones;
  if (!phone) throw new Error('This Xcode has no iPhone simulator.');
  output('xcrun', ['simctl', 'boot', phone.udid]);
  return { id: phone.udid, own: true, stop: () => void output('xcrun', ['simctl', 'shutdown', phone.udid]) };
}

/**
 * Returns once iOS has started on the simulator. A new one covers its first keyboard with a tip about
 * typing by sliding, which swallows what a flow types, so the tip counts as seen.
 */
export function waitForIos(id: string): void {
  output('xcrun', ['simctl', 'bootstatus', id]);
  const tip = ['com.apple.keyboard.preferences', 'DidShowContinuousPathIntroduction', '-bool', 'true'];
  output('xcrun', ['simctl', 'spawn', id, 'defaults', 'write', ...tip]);
}

/**
 * Starts the simulator again, which keeps the installed app. A flow that broke off can leave a question of
 * iOS on the screen, such as whether to open a link. It covers the app in every later flow.
 */
export function restartIos(id: string): void {
  output('xcrun', ['simctl', 'shutdown', id]);
  output('xcrun', ['simctl', 'boot', id]);
  waitForIos(id);
}
