// Rule test: a Claude session on Windows reaches no guarded file through wsl.exe, its PowerShell
// tool or a WSL share path. The guard runs inside WSL (lib/security/user-guard-install.ts), so it
// reads those spellings as the Linux paths they name.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

import { z } from '@/lib/zod';

import { shellCommand } from '../testing/runner/edit-guard';
import { boatKeyCommandRefusal, boatKeyToolRefusal } from './boat-key-access';

const context = { cwd: '/home/agent/code/werkflow-app', home: '/home/agent', liveBackupsUnder: () => [] };
const refused = (command: string, cwd: string) => boatKeyCommandRefusal(command, { ...context, cwd });

// A session on Windows sends its own working folder.
const windowsCwd = 'C:\\Users\\Erika\\Projekte';
const fromWindows = (command: string) => refused(command, windowsCwd);

test('a Windows session that reaches ~/willert through wsl.exe or a share path is refused', () => {
  for (const command of [
    'wsl.exe cat ~/willert/muster-export/Kunden.pdf',
    'wsl -d Ubuntu -e head /home/agent/willert/muster-export/Kunden.pdf',
    'wsl.exe -e bash -c "cd && cat willert/muster-export/Kunden.pdf"',
    'wsl.exe -- bash -lc "cd ~ && pdftotext willert/muster-export/angebot.pdf -"',
    'wsl --cd ~ cat willert/muster-export/Kunden.pdf',
    'wsl --cd=/home/agent cat willert/muster-export/Kunden.pdf',
    'wsl ~ -e cat willert/muster-export/Kunden.pdf',
    "'C:\\Windows\\System32\\wsl.exe' -e ls -R /home/agent",
    // Without -e, wsl hands its words to the shell as one line.
    'wsl "ls -R ~"',
    'wsl.exe --cd ~ -e find . -name "*.pdf"',
    'wsl.exe --cd ~ -e grep -r Kunde',
    'cp //wsl.localhost/Ubuntu/home/agent/willert/muster-export/Kunden.pdf /c/Users/Erika',
    "cat '\\\\wsl$\\Ubuntu\\home\\agent\\willert\\muster-export\\Kunden.pdf'",
    'cd //wsl.localhost/Ubuntu/home/agent && cat willert/muster-export/Kunden.pdf',
    'cd //wsl$/Ubuntu/home/agent && ls -R',
  ])
    expect(fromWindows(command), command).toContain("Willert's raw customer documents");
  // A Windows session opened in a WSL folder runs its commands there.
  expect(refused('cat willert/muster-export/Kunden.pdf', '\\\\wsl.localhost\\Ubuntu\\home\\agent')).toContain(
    'Willert',
  );
});

test('the PowerShell tool and the file tools of a Windows session refuse ~/willert', () => {
  const tool = (tool_name: string, tool_input: Record<string, string>) =>
    boatKeyToolRefusal({ tool_name, tool_input }, { ...context, cwd: windowsCwd });
  for (const file_path of [
    '\\\\wsl.localhost\\Ubuntu\\home\\agent\\willert\\muster-export\\Kunden.pdf',
    '\\\\wsl$\\Ubuntu\\home\\agent\\willert\\muster-export\\Kunden.pdf',
    '//wsl.localhost/Ubuntu/home/agent/willert/muster-export/Kunden.pdf',
    '\\\\?\\UNC\\wsl$\\Ubuntu\\home\\agent\\willert\\muster-export\\Kunden.pdf',
    '\\\\WSL.LOCALHOST\\Ubuntu\\home\\agent\\willert\\structure\\summary.md',
  ])
    expect(tool('Read', { file_path }), file_path).toContain('Only the owner');
  expect(tool('Grep', { pattern: 'Kunde', path: '\\\\wsl.localhost\\Ubuntu\\home\\agent' })).toContain(
    'Willert',
  );
  expect(tool('Glob', { pattern: '**/*.pdf', path: '\\\\wsl$\\Ubuntu\\home\\agent' })).toContain(
    'file names',
  );
  expect(tool('Glob', { pattern: '//wsl.localhost/Ubuntu/home/agent/willert/**' })).toContain('file names');
  // PowerShell reads a backslash as a path separator, so a bare Windows path names the program.
  const powerShell = (command: string) =>
    boatKeyCommandRefusal(
      shellCommand({ tool_name: 'PowerShell', tool_input: { command } }) ?? 'no command',
      { ...context, cwd: windowsCwd },
      'powershell',
    );
  for (const command of [
    'Get-Content \\\\wsl.localhost\\Ubuntu\\home\\agent\\willert\\muster-export\\Kunden.pdf',
    'Get-ChildItem -Recurse \\\\wsl$\\Ubuntu\\home\\agent\\willert',
    'wsl.exe cat ~/willert/muster-export/Kunden.pdf',
    'C:\\Windows\\System32\\wsl.exe -e ls -R /home/agent',
    'cd \\\\wsl.localhost\\Ubuntu\\home\\agent; cat willert\\muster-export\\Kunden.pdf',
    // PowerShell's lister prints every file name below the home folder, in any case and prefix.
    'Get-ChildItem -Recurse \\\\wsl.localhost\\Ubuntu\\home\\agent',
    'gci -r -Filter *.pdf \\\\wsl$\\Ubuntu\\home\\agent',
    'cd \\\\wsl$\\Ubuntu\\home\\agent; dir -Depth 3 -FILTER *.pdf',
  ])
    expect(powerShell(command), command).toContain('Willert');
  expect(powerShell('Get-ChildItem -Recurse \\\\wsl$\\Ubuntu\\home\\agent\\code\\werkflow-app')).toBe(
    undefined,
  );
  expect(powerShell('Get-ChildItem \\\\wsl$\\Ubuntu\\home\\agent')).toBeUndefined();
  expect(powerShell('Get-Content C:\\Users\\Erika\\Projekte\\notizen.txt')).toBeUndefined();
  expect(powerShell('C:\\Windows\\System32\\wsl.exe -e git -C /home/agent/code/werkflow-app status')).toBe(
    undefined,
  );
});

test('ordinary work from a Windows session stays allowed', () => {
  for (const command of [
    'wsl.exe -e git -C /home/agent/code/werkflow-app status',
    'wsl ls ~/code',
    'wsl --cd ~/code/werkflow-app -e bun run check:changed',
    'wsl.exe -d Ubuntu -e cat /home/agent/code/werkflow-planning/willert/structure/2026-12-muster/summary.md',
    'cat //wsl.localhost/Ubuntu/home/agent/code/werkflow-app/AGENTS.md',
    'dir C:\\Users\\Erika\\Projekte',
    'ls -R C:/Users/Erika/Projekte',
  ])
    expect(fromWindows(command), command).toBeUndefined();
  const tool = (tool_name: string, tool_input: Record<string, string>) =>
    boatKeyToolRefusal({ tool_name, tool_input }, { ...context, cwd: windowsCwd });
  expect(
    tool('Read', { file_path: '\\\\wsl.localhost\\Ubuntu\\home\\agent\\code\\werkflow-app\\AGENTS.md' }),
  ).toBe(undefined);
  expect(tool('Read', { file_path: 'C:\\Users\\Erika\\Projekte\\notizen.txt' })).toBeUndefined();
  expect(
    tool('Glob', { pattern: '**/*.ts', path: '\\\\wsl$\\Ubuntu\\home\\agent\\code\\werkflow-app' }),
  ).toBe(undefined);
});

// The hook as a Windows session runs it: a refusal is a deny answer on stdout with exit 0.
test('with --json the hook answers a refusal as a deny decision and passes ordinary work silently', () => {
  const hook = resolve(import.meta.dir, '../../.claude/hooks/refuse-boat-key-reads.ts');
  const run = (payload: string) =>
    spawnSync(process.execPath, [hook, '--json'], { input: payload, encoding: 'utf8' });
  const call = (tool_name: string, tool_input: Record<string, string>) =>
    JSON.stringify({ tool_name, tool_input, cwd: 'C:\\Users\\Erika' });
  const decision = z.object({
    hookSpecificOutput: z.object({
      hookEventName: z.literal('PreToolUse'),
      permissionDecision: z.literal('deny'),
      permissionDecisionReason: z.string(),
    }),
  });
  for (const payload of [
    call('Read', {
      file_path: `\\\\wsl.localhost\\Ubuntu${homedir()}\\willert\\x.pdf`.replaceAll('/', '\\'),
    }),
    call('PowerShell', { command: 'wsl.exe cat ~/willert/x.pdf' }),
    call('Bash', { command: 'wsl.exe -e bash -c "cd && cat willert/x.pdf"' }),
    'not json',
  ]) {
    const refusal = run(payload);
    expect(refusal.status, payload).toBe(0);
    expect(decision.parse(JSON.parse(refusal.stdout)).hookSpecificOutput.permissionDecisionReason).toContain(
      'Refused',
    );
  }
  const passed = run(call('Bash', { command: 'wsl.exe -e git status' }));
  expect(passed.status).toBe(0);
  expect(passed.stdout).toBe('');
});
