// Rule test: the user-wide install puts the read guard on every Claude Code tool that reads or
// lists a file and on every Codex shell call, keeps every other setting, and a second install
// changes nothing. A guard that fails or is missing refuses the call.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { claudeHooksDisabled, guardCommand, withClaudeGuard, withCodexGuard } from './user-guard-install';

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
