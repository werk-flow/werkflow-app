// Rule test: the user-wide install puts the read guard on every Claude Code tool that reads or
// lists a file, on Windows too, and on every Codex shell call, keeps every other setting, and a
// second install changes nothing. A guard that fails or is missing refuses the call.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { z } from 'zod';

import {
  claudeHooksDisabled,
  guardCommand,
  windowsGuardCommand,
  windowsProfileFolder,
  withClaudeGuard,
  withCodexGuard,
  withWindowsClaudeGuard,
} from './user-guard-install';

const written = z.object({
  model: z.string().optional(),
  permissions: z.object({ deny: z.array(z.string()), allow: z.array(z.string()).optional() }).optional(),
  hooks: z.object({
    PreToolUse: z.array(
      z.object({
        matcher: z.string(),
        hooks: z.array(z.object({ command: z.string(), onFailure: z.string().optional() })),
      }),
    ),
  }),
});
const read = (text: string) => written.parse(JSON.parse(text));

const hook = '/home/agent/code/werkflow-app/.claude/hooks/refuse-boat-key-reads.ts';

test('Claude: the guard runs before Bash, Read, Grep and Glob, and the deny rules are added once', () => {
  const existing = JSON.stringify({
    model: 'opus',
    permissions: { deny: ['Read(~/secret)'], allow: ['Bash(ls)'] },
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'other-hook' }] }] },
  });
  const once = withClaudeGuard(existing, hook);
  const settings = read(once);
  expect(settings.model).toBe('opus');
  expect(settings.permissions?.allow).toEqual(['Bash(ls)']);
  expect(settings.permissions?.deny).toEqual(['Read(~/secret)', 'Read(~/willert/**)', 'Edit(~/willert/**)']);
  expect(settings.hooks.PreToolUse).toHaveLength(2);
  expect(settings.hooks.PreToolUse[0]?.hooks[0]?.command).toBe('other-hook');
  const ours = settings.hooks.PreToolUse[1];
  if (!ours) throw new Error('the guard entry is missing');
  for (const tool of ['Bash', 'Read', 'Grep', 'Glob'])
    expect(new RegExp(`^(?:${ours.matcher})$`).test(tool)).toBe(true);
  expect(ours.hooks[0]?.command).toBe(guardCommand(hook));
  expect(ours.hooks[0]?.onFailure).toBe('block');
  expect(withClaudeGuard(once, hook)).toBe(once);
});

test('Codex: the guard runs before every shell call and image view, and a second install replaces it', () => {
  const once = withCodexGuard(undefined, hook);
  const moved = withCodexGuard(once, '/elsewhere/refuse-boat-key-reads.ts');
  const entries = read(moved).hooks.PreToolUse;
  expect(entries).toHaveLength(1);
  expect(entries[0]?.matcher).toBe('^(Bash|view_image)$');
  expect(entries[0]?.hooks[0]?.command).toContain('/elsewhere/');
  expect(withCodexGuard(once, hook)).toBe(once);
});

const runGuard = (folder: string, source: string) => {
  const guard = join(folder, "it's guard.ts");
  writeFileSync(guard, source);
  const result = spawnSync('sh', ['-c', guardCommand(guard, 1)], { input: '{}', encoding: 'utf8' });
  return { status: result.status, reason: result.stderr.includes('Refused') };
};

// A hung guard is stopped after its deadline, and killed when it ignores the stop signal.
test('the installed command refuses when the guard hangs', () => {
  const folder = mkdtempSync(join(tmpdir(), 'user-guard-'));
  try {
    expect(runGuard(folder, 'setInterval(() => {}, 1000);')).toEqual({ status: 2, reason: true });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the installed command refuses when the guard hangs and ignores the stop signal', () => {
  const folder = mkdtempSync(join(tmpdir(), 'user-guard-'));
  try {
    expect(runGuard(folder, 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);')).toEqual({
      status: 2,
      reason: true,
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// Codex reads a refusal only with a reason on stderr.
test('the installed command passes a call the guard passes and refuses one it refuses, fails or lacks', () => {
  const folder = mkdtempSync(join(tmpdir(), 'user-guard-'));
  try {
    const guard = join(folder, "it's guard.ts");
    const run = (source: string) => {
      writeFileSync(guard, source);
      const result = spawnSync('sh', ['-c', guardCommand(guard, 1)], { input: '{}', encoding: 'utf8' });
      return { status: result.status, reason: result.stderr.includes('Refused') };
    };
    expect(run('process.exit(0);')).toEqual({ status: 0, reason: false });
    expect(run('console.error("Refused: guarded."); process.exit(2);')).toEqual({ status: 2, reason: true });
    expect(run('throw new Error("broken");')).toEqual({ status: 2, reason: true });
    rmSync(guard);
    const missing = spawnSync('sh', ['-c', guardCommand(guard)], { input: '{}', encoding: 'utf8' });
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain('Refused');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('settings that turn every Claude hook off are detected, so the install stops', () => {
  expect(claudeHooksDisabled(JSON.stringify({ disableAllHooks: true }))).toBe(true);
  expect(claudeHooksDisabled(JSON.stringify({ disableAllHooks: false }))).toBe(false);
  expect(claudeHooksDisabled(undefined)).toBe(false);
});

test('a second install keeps another hook that shares an entry with the guard', () => {
  const shared = JSON.stringify({
    hooks: {
      PreToolUse: [
        {
          matcher: '^Bash$',
          hooks: [
            { type: 'command', command: guardCommand('/old/refuse-boat-key-reads.ts') },
            { type: 'command', command: 'other-hook' },
          ],
        },
      ],
    },
  });
  const again = read(withCodexGuard(shared, hook)).hooks.PreToolUse;
  expect(again.flatMap((entry) => entry.hooks.map((each) => each.command))).toContain('other-hook');
  expect(
    again.flatMap((entry) => entry.hooks.filter((each) => each.command === guardCommand(hook))),
  ).toHaveLength(1);
});

// The Windows side: the desktop app's sessions run the guard inside WSL through wsl.exe.
const wslGuard = {
  distro: 'Ubuntu',
  user: 'agent',
  home: '/home/agent',
  timeout: '/usr/bin/timeout',
  bun: '/home/agent/.bun/bin/bun',
  hook,
};

test('Windows: the guard runs in WSL before Bash, PowerShell, Read, Grep and Glob, with share deny rules', () => {
  const existing = `\uFEFF${JSON.stringify({ model: 'opus', permissions: { deny: ['Read(C:/geheim/**)'] } })}`;
  const once = withWindowsClaudeGuard(existing, wslGuard);
  const settings = read(once);
  expect(settings.model).toBe('opus');
  expect(settings.permissions?.deny).toEqual([
    'Read(C:/geheim/**)',
    'Read(//wsl$/Ubuntu/home/agent/willert/**)',
    'Edit(//wsl$/Ubuntu/home/agent/willert/**)',
    'Read(//wsl.localhost/Ubuntu/home/agent/willert/**)',
    'Edit(//wsl.localhost/Ubuntu/home/agent/willert/**)',
  ]);
  const [ours] = settings.hooks.PreToolUse;
  if (!ours) throw new Error('the guard entry is missing');
  for (const tool of ['Bash', 'PowerShell', 'Read', 'Grep', 'Glob'])
    expect(new RegExp(`^(?:${ours.matcher})$`).test(tool)).toBe(true);
  expect(ours.hooks[0]?.command).toBe(
    'wsl.exe -d Ubuntu -u agent -e //bin/sh //home/agent/code/werkflow-app/.claude/hooks/refuse-boat-key-reads-from-windows.sh ' +
      '//usr/bin/timeout 15 //home/agent/.bun/bin/bun //home/agent/code/werkflow-app/.claude/hooks/refuse-boat-key-reads.ts',
  );
  expect(ours.hooks[0]?.onFailure).toBe('block');
  expect(withWindowsClaudeGuard(once, wslGuard)).toBe(once);
  // A checkout that moved replaces the entry instead of adding a second.
  const moved = read(
    withWindowsClaudeGuard(once, { ...wslGuard, hook: '/elsewhere/.claude/hooks/refuse-boat-key-reads.ts' }),
  );
  expect(moved.hooks.PreToolUse).toHaveLength(1);
  // The entry an earlier install wrote, which ran the guard without the runner script, is replaced too.
  const earlier = JSON.stringify({
    hooks: {
      PreToolUse: [
        {
          matcher: 'Bash|PowerShell|Read|Grep|Glob',
          hooks: [
            {
              type: 'command',
              command:
                'wsl.exe -d Ubuntu -u agent -e //usr/bin/timeout -k 2 15 //home/agent/.bun/bin/bun ' +
                '//home/agent/code/werkflow-app/.claude/hooks/refuse-boat-key-reads.ts --json',
            },
          ],
        },
      ],
    },
  });
  expect(read(withWindowsClaudeGuard(earlier, wslGuard)).hooks.PreToolUse).toEqual(settings.hooks.PreToolUse);
});

test('Windows: a path or name that Git Bash or PowerShell would read as syntax stops the install', () => {
  for (const guard of [
    { ...wslGuard, bun: '/home/agent/my tools/bun' },
    { ...wslGuard, hook: "/home/agent/it's/refuse-boat-key-reads.ts" },
    { ...wslGuard, timeout: '/usr/bin/$timeout' },
    { ...wslGuard, distro: 'Ubuntu; calc' },
    { ...wslGuard, user: 'agent $(id)' },
  ])
    expect(() => windowsGuardCommand(guard)).toThrow('cannot pass on');
});

// The part after `wsl.exe -d <distro> -u <user> -e` is what WSL runs; Linux reads each `//` path as `/`.
// A Claude Code version without `onFailure` lets a failing hook through, so a failure in WSL answers deny.
test('Windows: the command WSL runs answers a refusal, a broken guard and a missing Bun as a deny decision', () => {
  const real = {
    ...wslGuard,
    timeout: Bun.which('timeout') ?? '/usr/bin/timeout',
    bun: process.execPath,
    hook: resolve(import.meta.dir, '../../.claude/hooks/refuse-boat-key-reads.ts'),
  };
  const inWsl = (guard: typeof real, payload: string) => {
    const words = windowsGuardCommand(guard).split(' ');
    const [program, ...args] = words.slice(words.indexOf('-e') + 1);
    if (!program) throw new Error('the command runs nothing in WSL');
    return spawnSync(program, args, { input: payload, encoding: 'utf8' });
  };
  const call = (command: string) =>
    JSON.stringify({ tool_name: 'PowerShell', tool_input: { command }, cwd: 'C:\\Users\\Erika' });
  const decision = z.object({
    hookSpecificOutput: z.object({ permissionDecision: z.string(), permissionDecisionReason: z.string() }),
  });
  const denied = (run: { status: number | null; stdout: string }) => ({
    status: run.status,
    decision: decision.parse(JSON.parse(run.stdout)).hookSpecificOutput.permissionDecision,
  });
  expect(denied(inWsl(real, call('wsl.exe cat ~/willert/guard-check')))).toEqual({
    status: 0,
    decision: 'deny',
  });
  const passed = inWsl(real, call('Get-ChildItem C:\\Users\\Erika'));
  expect({ status: passed.status, stdout: passed.stdout }).toEqual({ status: 0, stdout: '' });
  // WSL runs the runner script next to the guard, which answers a Bun it cannot start itself.
  const runner = resolve(import.meta.dir, '../../.claude/hooks/refuse-boat-key-reads-from-windows.sh');
  expect(windowsGuardCommand(real)).toContain(` /${runner} `);
  const noBun = spawnSync('/bin/sh', [runner, real.timeout, '15', '/nowhere/bun', real.hook], {
    input: call('git status'),
    encoding: 'utf8',
  });
  expect(denied(noBun)).toEqual({ status: 0, decision: 'deny' });
  // A guard file that is missing or a Bun that fails: each is a failure the runner answers itself.
  for (const guard of [
    { ...real, hook: resolve(dirname(real.hook), 'missing-guard.ts') },
    { ...real, bun: Bun.which('false') ?? '/usr/bin/false' },
  ])
    expect(denied(inWsl(guard, call('git status'))), guard.bun).toEqual({ status: 0, decision: 'deny' });
});

test('an install keeps a custom hook that wraps the guard, on Windows and in WSL', () => {
  const wrapper = `my-wrapper ${hook}`;
  // A runner of the same name that is not next to the guard is the owner's own.
  const ownRunner =
    'wsl.exe -d Ubuntu -u agent -e //bin/sh //home/agent/bin/refuse-boat-key-reads-from-windows.sh ' +
    `//usr/bin/timeout 15 //home/agent/.bun/bin/bun /${hook}`;
  for (const custom of [wrapper, ownRunner]) {
    const existing = JSON.stringify({
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: custom }] }] },
    });
    for (const installed of [withWindowsClaudeGuard(existing, wslGuard), withClaudeGuard(existing, hook)])
      expect(
        read(installed).hooks.PreToolUse.flatMap((entry) => entry.hooks.map((each) => each.command)),
        custom,
      ).toContain(custom);
  }
});

// CodeRabbit on werk-flow/werkflow-app#897: cmd.exe writes the console's code page unless `/u` asks for
// UTF-16LE, which spells a folder with umlauts differently.
test('Windows: the user folder from cmd.exe /u keeps its letters, and no folder stops the install', () => {
  const echoed = (text: string) => new Uint8Array(Buffer.from(text, 'utf16le'));
  expect(windowsProfileFolder(echoed('C:\\Users\\Erika\r\n'))).toBe('C:\\Users\\Erika');
  expect(windowsProfileFolder(echoed('\uFEFFC:\\Users\\Jörg Müßig\r\n'))).toBe('C:\\Users\\Jörg Müßig');
  // The same folder in code page 850, as cmd.exe writes it without /u, is no folder.
  expect(windowsProfileFolder(new Uint8Array(Buffer.from('C:\\Users\\J\x94rg\r\n', 'latin1')))).toBe(
    undefined,
  );
  // `%` is a letter a folder name may hold.
  expect(windowsProfileFolder(echoed('C:\\Users\\Erika 100%\r\n'))).toBe('C:\\Users\\Erika 100%');
  for (const text of ['%USERPROFILE%\r\n', '', '\r\n'])
    expect(windowsProfileFolder(echoed(text)), JSON.stringify(text)).toBeUndefined();
});
