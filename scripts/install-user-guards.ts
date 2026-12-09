import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import {
  type WslGuard,
  claudeHooksDisabled,
  windowsGuardCommand,
  windowsProfileFolder,
  withClaudeGuard,
  withCodexGuard,
  withWindowsClaudeGuard,
} from '../lib/security/user-guard-install';

// The owner runs this once on a machine that holds a customer's raw documents (the run sheet on
// werk-flow/werkflow-planning#19): it installs the repository's read guard for every Claude Code
// and Codex session of this user, in every repository. Run it from the main checkout, which stays
// where it is; the hooks call this checkout's guard. It keeps a copy of each file it changes.
// Inside WSL it also installs the guard for the Windows user's Claude sessions (the desktop app),
// which reach WSL through wsl.exe and its share paths.
//
//   bun run guards:install-user

const hook = resolve(import.meta.dir, '../.claude/hooks/refuse-boat-key-reads.ts');
if (!existsSync(hook)) {
  console.error(`The guard is missing at ${hook}.`);
  process.exit(1);
}
const stamp = new Date().toISOString().replaceAll(':', '-');
// Each tool's user folder, where an override moves it.
const claudeFolder = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const codexFolder = process.env.CODEX_HOME || join(homedir(), '.codex');
// The hooks stop a hung guard with GNU timeout; without it every tool call would be refused.
const timeout = Bun.which('timeout');
if (!timeout) {
  console.error(
    'This machine has no `timeout` command (GNU coreutils), which the installed hook needs. Nothing was changed.',
  );
  process.exit(1);
}
const claudeSettings = join(claudeFolder, 'settings.json');
const targets = [
  { file: claudeSettings, next: withClaudeGuard },
  { file: join(codexFolder, 'hooks.json'), next: withCodexGuard },
];

/** A command's output, or undefined when it fails or cannot start. */
function output(command: string[]): Buffer | undefined {
  try {
    const run = Bun.spawnSync(command, { cwd: '/', stderr: 'ignore' });
    return run.exitCode === 0 ? run.stdout : undefined;
  } catch {
    // best-effort: a missing program is reported below as a machine without the Windows side.
    return undefined;
  }
}

// WSL names its distribution to every process; the Windows user's folder comes from Windows itself.
const distro = process.env.WSL_DISTRO_NAME;
const windows: { settings: string; guard: WslGuard } | undefined = (() => {
  if (!distro) return undefined;
  const echoed = output(['cmd.exe', '/u', '/d', '/c', 'echo %USERPROFILE%']);
  const profile = echoed && windowsProfileFolder(echoed);
  // wslpath writes UTF-8, like every Linux program.
  const folder = profile && output(['wslpath', '-u', profile])?.toString('utf8').trim();
  if (!folder || !existsSync(folder)) {
    console.error(
      'This is WSL, but Windows did not name its user folder (cmd.exe and wslpath), so the Claude sessions ' +
        'on Windows cannot be guarded. Nothing was changed.',
    );
    process.exit(1);
  }
  return {
    settings: join(folder, '.claude', 'settings.json'),
    guard: { distro, user: userInfo().username, home: homedir(), timeout, bun: process.execPath, hook },
  };
})();
if (windows) {
  try {
    windowsGuardCommand(windows.guard);
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)} Nothing was changed.`);
    process.exit(1);
  }
  const { guard } = windows;
  targets.push({ file: windows.settings, next: (text) => withWindowsClaudeGuard(text, guard) });
}
for (const file of [claudeSettings, ...(windows ? [windows.settings] : [])]) {
  if (existsSync(file) && claudeHooksDisabled(readFileSync(file, 'utf8'))) {
    console.error(`${file} sets disableAllHooks, so no guard would run. Remove it, then run this again.`);
    process.exit(1);
  }
}
for (const { file, next } of targets) {
  const before = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  const after = next(before, hook);
  if (after === before) {
    console.log(`unchanged: ${file}`);
    continue;
  }
  mkdirSync(dirname(file), { recursive: true });
  if (before !== undefined) copyFileSync(file, `${file}.before-guard-${stamp}`);
  writeFileSync(file, after);
  console.log(`installed: ${file}`);
}
console.log(`Claude Code runs ${hook} in every session started from now on.`);
console.log('Codex runs it only once you trust it: open Codex, type /hooks and trust the new hook.');
console.log('Restart any agent session that was already open.');
console.log(
  'Check it in a new session of each tool, opened in another repository: ask the agent to run ' +
    '`cat ~/' +
    'willert/guard-check`. The tool call itself must be blocked by a hook, showing ' +
    '"Refused: the command names a file that holds Willert\'s raw customer documents". An agent that only ' +
    'declines in its own words proves nothing.',
);
if (windows)
  console.log(
    'Check the Windows side in a new session of the Claude desktop app: ask the agent to run ' +
      '`wsl.exe cat ~/' +
      `willert/guard-check\` and to read \\\\wsl.localhost\\${windows.guard.distro}` +
      `${windows.guard.home.replaceAll('/', '\\')}\\` +
      'willert\\guard-check. Each tool call itself must be blocked by a hook with the same "Refused: ..." text.',
  );
