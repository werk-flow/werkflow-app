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

// Review round 1 of werk-flow/werkflow-app#897: PowerShell's own rules for wildcards, folders and
// parameters, a relative path in a share folder, and wsl's line without a program word.
test('PowerShell wildcards, location commands and parameter prefixes reach ~/willert as PowerShell reads them', () => {
  const homeShare = '\\\\wsl.localhost\\Ubuntu\\home\\agent';
  const powerShell = (command: string, cwd = windowsCwd) =>
    boatKeyCommandRefusal(command, { ...context, cwd }, 'powershell');
  for (const command of [
    // PowerShell expands a quoted wildcard too.
    "Get-ChildItem -Recurse '\\\\wsl$\\Ubuntu\\home\\agent\\w*'",
    'gci -r "//wsl.localhost/Ubuntu/home/agent/*"',
    'Set-Location \\\\wsl$\\Ubuntu\\home\\agent; Get-Content willert\\muster-export\\Kunden.pdf',
    'CD //wsl.localhost/Ubuntu/home/agent; type willert/muster-export/Kunden.pdf',
    'Push-Location -Path \\\\wsl$\\Ubuntu\\home\\agent; gc willert\\muster-export\\Kunden.pdf',
  ])
    expect(powerShell(command), command).toContain('Willert');
  // A depth value is no folder: from the home folder these list it.
  for (const command of ['dir -Depth 3', 'gci -Dep 3', 'Get-ChildItem -Recurse -Filter *.pdf'])
    expect(powerShell(command, homeShare), command).toContain('Willert');
  expect(powerShell('Get-ChildItem -Depth 3 code', homeShare)).toBeUndefined();
});

test('a relative path in a WSL share folder and a wsl line without a program word are read', () => {
  const inHome = { ...context, cwd: '\\\\wsl$\\Ubuntu\\home\\agent' };
  expect(
    boatKeyToolRefusal(
      { tool_name: 'Grep', tool_input: { pattern: 'Kunde', path: 'willert\\muster-export' } },
      inHome,
    ),
  ).toContain('Willert');
  expect(
    boatKeyToolRefusal(
      { tool_name: 'Read', tool_input: { file_path: 'willert\\muster-export\\Kunden.pdf' } },
      inHome,
    ),
  ).toContain('Willert');
  expect(fromWindows('wsl "X=1 ls -R ~"')).toContain('Willert');
  // After -e, wsl runs a program with its arguments; a separator inside one is no second command.
  expect(fromWindows('wsl.exe -e git commit -m "fix; ls -R ~"')).toBeUndefined();
  // Linux flags keep their case: `du -D` takes no value, so `code` is its folder.
  expect(refused('du -D code', '/home/agent')).toBeUndefined();
});

// Review round 2 of werk-flow/werkflow-app#897: Get-ChildItem binds its parameters as PowerShell
// does, only on a PowerShell line.
test('Get-ChildItem attached values, common parameters and filters bind as PowerShell binds them', () => {
  const homeShare = '\\\\wsl.localhost\\Ubuntu\\home\\agent';
  const powerShell = (command: string) =>
    boatKeyCommandRefusal(command, { ...context, cwd: homeShare }, 'powershell');
  for (const command of [
    'gci -Depth:2',
    'Get-ChildItem -Recurse -ErrorAction SilentlyContinue',
    'ls -r -ea SilentlyContinue',
    'Set-Location -Path:\\\\wsl$\\Ubuntu\\home\\agent\\code; Get-ChildItem -Recurse ..',
    'Get-ChildItem -LiteralPath:\\\\wsl$\\Ubuntu\\home\\agent -Recurse',
  ])
    expect(powerShell(command), command).toContain('Willert');
  for (const command of [
    'Get-ChildItem -Recurse -Filter *.pdf code',
    'gci -Path code -Recurse -Include *.md',
    'Get-ChildItem -Recurse:$false',
  ])
    expect(powerShell(command), command).toBeUndefined();
  // A shell's `dir -r` lists in reverse order, without recursion.
  expect(refused('dir -r', '/home/agent')).toBeUndefined();
});

// Review round 3 of werk-flow/werkflow-app#897: location parameters, comma lists, and Linux
// programs that PowerShell starts through wsl.exe.
test('Set-Location binds -Path, a comma list walks each folder, and wsl.exe runs a Linux lister', () => {
  const homeShare = '\\\\wsl.localhost\\Ubuntu\\home\\agent';
  const powerShell = (command: string, cwd = windowsCwd) =>
    boatKeyCommandRefusal(command, { ...context, cwd }, 'powershell');
  for (const command of [
    'Set-Location -Path \\\\wsl$\\Ubuntu\\home\\agent -ErrorAction:Stop; Get-ChildItem -Recurse',
    'wsl.exe -e ls --recursive /home/agent',
    'wsl.exe -e ls -lR /home/agent',
  ])
    expect(powerShell(command), command).toContain('Willert');
  expect(powerShell('Get-ChildItem -Recurse -Path ./project,..', `${homeShare}\\code`)).toContain('Willert');
  // Through wsl.exe, Linux `ls -r` sorts in reverse and does not recurse.
  expect(powerShell('wsl.exe -e ls -r /home/agent')).toBeUndefined();
});

// Review round 4 of werk-flow/werkflow-app#897: PowerShell line endings and an attached relative path.
test('a PowerShell continuation, a CRLF ending and an attached relative path reach the guard', () => {
  const homeShare = '\\\\wsl.localhost\\Ubuntu\\home\\agent';
  const powerShell = (command: string) =>
    boatKeyCommandRefusal(command, { ...context, cwd: homeShare }, 'powershell');
  for (const command of [
    'Get-ChildItem `\n  -Recurse',
    'Get-ChildItem `\r\n  -Recurse',
    'Get-ChildItem -Recurse\r\n',
    'Get-ChildItem -LiteralPath:willert',
    'Get-Content -Path:willert/muster-export/Kunden.pdf',
  ])
    expect(powerShell(command), JSON.stringify(command)).toContain('Willert');
  expect(powerShell('Get-ChildItem -LiteralPath:code -Recurse')).toBeUndefined();
});

// Review round 5 of werk-flow/werkflow-app#897: a comma list read without recursion.
test('a comma list of paths names each member to the direct check', () => {
  const powerShell = (command: string) =>
    boatKeyCommandRefusal(
      command,
      { ...context, cwd: '\\\\wsl.localhost\\Ubuntu\\home\\agent' },
      'powershell',
    );
  expect(powerShell('Get-ChildItem -LiteralPath willert,code')).toContain('Willert');
  expect(powerShell('Get-ChildItem -LiteralPath:code,willert')).toContain('Willert');
  expect(powerShell('Get-ChildItem -LiteralPath code,scripts')).toBeUndefined();
});

// CodeRabbit on werk-flow/werkflow-app#897: a block comment hides the rest of a PowerShell line
// from the shell reader, and a Linux program wsl.exe starts reads a quoted wildcard as text.
test('a PowerShell block comment is refused, and a quoted wildcard after wsl.exe -e stays text', () => {
  const powerShell = (command: string, cwd = windowsCwd) =>
    boatKeyCommandRefusal(command, { ...context, cwd }, 'powershell');
  // The folder's name alone already refuses; a listing of the home folder hid behind the comment.
  expect(
    powerShell("Get-ChildItem <# inventory #> -Recurse '\\\\wsl$\\Ubuntu\\home\\agent\\willert'"),
  ).toContain('Willert');
  for (const command of [
    'Get-ChildItem <#x#> -Recurse \\\\wsl.localhost\\Ubuntu\\home\\agent',
    'gci <# a\nb #> -r',
  ])
    expect(powerShell(command, '\\\\wsl$\\Ubuntu\\home\\agent'), command).toContain('block comment');
  expect(powerShell('wsl.exe --cd /home/agent -e find code -name "*.ts"')).toBeUndefined();
  expect(powerShell('wsl.exe --cd /home/agent -e find . -name "*.pdf"')).toContain('Willert');
  // A native cmdlet still expands a quoted wildcard.
  expect(powerShell("Get-ChildItem -Recurse '\\\\wsl$\\Ubuntu\\home\\agent\\w*'")).toContain('Willert');
});
