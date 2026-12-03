// Rule test: the user-wide install puts the read guard on every Claude Code tool that reads or
// lists a file and on every Codex shell call, keeps every other setting, and a second install
// changes nothing. A guard that fails or is missing refuses the call.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { guardCommand, withClaudeGuard, withCodexGuard } from './user-guard-install';

const written = z.object({
  model: z.string().optional(),
  permissions: z.object({ deny: z.array(z.string()), allow: z.array(z.string()).optional() }).optional(),
  hooks: z.object({
    PreToolUse: z.array(z.object({ matcher: z.string(), hooks: z.array(z.object({ command: z.string() })) })),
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
  expect(withClaudeGuard(once, hook)).toBe(once);
});

test('Codex: the guard runs before every shell call, and a second install replaces it', () => {
  const once = withCodexGuard(undefined, hook);
  const moved = withCodexGuard(once, '/elsewhere/refuse-boat-key-reads.ts');
  const entries = read(moved).hooks.PreToolUse;
  expect(entries).toHaveLength(1);
  expect(entries[0]?.matcher).toBe('^Bash$');
  expect(entries[0]?.hooks[0]?.command).toContain('/elsewhere/');
  expect(withCodexGuard(once, hook)).toBe(once);
});

test('the installed command passes a call the guard passes and refuses one it refuses, or when it fails', () => {
  const folder = mkdtempSync(join(tmpdir(), 'user-guard-'));
  try {
    const guard = join(folder, "it's guard.ts");
    const run = (source: string) => {
      writeFileSync(guard, source);
      return spawnSync('sh', ['-c', guardCommand(guard)], { input: '{}', encoding: 'utf8' }).status;
    };
    expect(run('process.exit(0);')).toBe(0);
    expect(run('process.exit(2);')).toBe(2);
    expect(run('throw new Error("broken");')).toBe(2);
    rmSync(guard);
    expect(spawnSync('sh', ['-c', guardCommand(guard)], { input: '{}' }).status).toBe(2);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
