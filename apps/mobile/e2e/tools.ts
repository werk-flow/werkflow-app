import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync,
  constants,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The tools a device job needs beyond the runner's own Android SDK, JDK and Xcode, each pinned by
// version and SHA-256: a file that differs never runs. Google's repository lists the same archives
// by SHA-1. Raise a pin with the new archive's `sha256sum`.
// Usage: bun apps/mobile/e2e/tools.ts <emulator|maestro>
export const MAESTRO_VERSION = '2.14.0';
const PINNED = {
  maestro: {
    url: `https://github.com/mobile-dev-inc/Maestro/releases/download/cli-${MAESTRO_VERSION}/maestro.zip`,
    sha256: '8ec4d45b57d8fe1cabac5063fba93fe8badd1b0768a01918be2c192b28b96500',
  },
  emulator: {
    url: 'https://dl.google.com/android/repository/emulator-linux_x64-16970787.zip',
    sha256: 'a4405349d8a9c52136ab7861e5331dc40e85574bd91cb8889a298a2ff4c52e26',
  },
  // Android 16 (API 36), the app's target SDK.
  systemImage: {
    url: 'https://dl.google.com/android/repository/sys-img/google_apis/x86_64-36_r07.zip',
    sha256: 'b1bb0769d0bed7698e61f203d7dc9bf6e7c37cd01a39d0d8788a11186bc78160',
  },
} as const;
type Tool = keyof typeof PINNED;

/** The folder one pinned tool unpacks into. Its name holds the checksum, so another pin never finds it. */
const toolFolder = (tool: Tool): string =>
  join(homedir(), '.cache/werkflow-mobile-tools', `${tool}-${PINNED[tool].sha256.slice(0, 16)}`);

export const MAESTRO = join(toolFolder('maestro'), 'maestro/bin/maestro');
export const EMULATOR = join(toolFolder('emulator'), 'emulator/emulator');
export const SYSTEM_IMAGE = join(toolFolder('systemImage'), 'x86_64');

function sh(command: string, args: readonly string[]): void {
  const ran = spawnSync(command, args, { stdio: 'inherit' });
  if (ran.status !== 0)
    throw new Error(`${command} ended with ${ran.error?.message ?? ran.signal ?? ran.status}.`);
}

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** Downloads, verifies and unpacks a pinned tool, unless this machine holds it. */
async function ensureTool(tool: Tool): Promise<void> {
  const folder = toolFolder(tool);
  if (existsSync(folder)) return;
  const parent = join(folder, '..');
  mkdirSync(parent, { recursive: true });
  const work = mkdtempSync(join(parent, `${tool}-`));
  const archive = join(work, 'archive.zip');
  sh('curl', ['--fail', '--silent', '--show-error', '--location', '--output', archive, PINNED[tool].url]);
  const found = await sha256(archive);
  if (found !== PINNED[tool].sha256)
    throw new Error(`${PINNED[tool].url} has SHA-256 ${found}, not the pinned ${PINNED[tool].sha256}.`);
  sh('unzip', ['-q', archive, '-d', join(work, 'unpacked')]);
  renameSync(join(work, 'unpacked'), folder);
  rmSync(work, { recursive: true });
}

/** Why this machine cannot run the pinned Android emulator, or undefined. */
function emulatorProblem(): string | undefined {
  if (process.platform !== 'linux' || process.arch !== 'x64')
    return `The pinned emulator is for Linux on x64, not ${process.platform} on ${process.arch}`;
  if (!existsSync('/dev/kvm')) return 'This machine has no /dev/kvm, so no emulator can run here';
  try {
    accessSync('/dev/kvm', constants.R_OK | constants.W_OK);
    return undefined;
  } catch {
    // -- The caller fails the step with this reason.
    return 'This user may not open /dev/kvm';
  }
}

if (import.meta.main) {
  const tool = process.argv[2];
  if (tool !== 'emulator' && tool !== 'maestro')
    throw new Error('Usage: bun apps/mobile/e2e/tools.ts <emulator|maestro>');
  if (tool === 'emulator') {
    const problem = emulatorProblem();
    if (problem) throw new Error(`${problem}. Run the Android device job on GitHub's ubuntu runner.`);
    await ensureTool('systemImage');
  }
  await ensureTool(tool);
}
