import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { claudeHooksDisabled, withClaudeGuard, withCodexGuard } from '../lib/security/user-guard-install';

// The owner runs this once on a machine that holds a customer's raw documents (the run sheet on
// werk-flow/werkflow-planning#19): it installs the repository's read guard for every Claude Code
// and Codex session of this user, in every repository. Run it from the main checkout, which stays
// where it is; the hooks call this checkout's guard. It keeps a copy of each file it changes.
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
const targets = [
  { file: join(claudeFolder, 'settings.json'), next: withClaudeGuard },
  { file: join(codexFolder, 'hooks.json'), next: withCodexGuard },
];
// The hooks stop a hung guard with GNU timeout; without it every tool call would be refused.
if (!Bun.which('timeout')) {
  console.error(
    'This machine has no `timeout` command (GNU coreutils), which the installed hook needs. Nothing was changed.',
  );
  process.exit(1);
}
const claudeSettings = targets[0]?.file;
if (
  claudeSettings &&
  existsSync(claudeSettings) &&
  claudeHooksDisabled(readFileSync(claudeSettings, 'utf8'))
) {
  console.error(
    `${claudeSettings} sets disableAllHooks, so no guard would run. Remove it, then run this again.`,
  );
  process.exit(1);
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
