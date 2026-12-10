import { posix } from 'node:path';

import { z } from '@/lib/zod';

// The repository's read guard (.claude/hooks/refuse-boat-key-reads.ts) acts only in sessions opened
// in werkflow-app. On a machine that holds a customer's raw documents, the owner installs the same
// guard user-wide, so a Claude Code or Codex session opened in any repository refuses them too
// (docs/technical/security.md, "Profile a customer export"). These functions add the guard to
// the two user-level files and leave every other setting as it was.

/** Where the installed hook entries come from, so a second install replaces them instead of adding more. */
const MARKER = 'werkflow-user-read-guard';

/**
 * The shell command both tools run. A guard that fails, is missing or runs past its deadline refuses
 * the call with a reason on stderr (killed two seconds after it ignores the stop signal), before
 * either tool's own 30-second hook timeout lets the call through. Exported for its tests.
 *
 * @internal
 */
export function guardCommand(hookPath: string, deadlineSeconds = 15): string {
  const quoted = `'${hookPath.replaceAll("'", `'\\''`)}'`;
  return (
    `: ${MARKER}; timeout -k 2 ${deadlineSeconds} bun ${quoted}; code=$?; [ "$code" -eq 0 ] || [ "$code" -eq 2 ] || ` +
    `echo "Refused: the user-wide read guard failed or timed out (exit $code), so it cannot rule out a read of a guarded file." >&2; ` +
    `[ "$code" -eq 0 ] && exit 0; exit 2`
  );
}

/** The rules Claude's own file tools follow without the hook. */
const USER_DENY_RULES = ['Read(~/willert/**)', 'Edit(~/willert/**)'] as const;

/** The guard as a Windows session reaches it in WSL: the distribution, the home folder in it, and Linux paths. */
export type WslGuard = {
  distro: string;
  user: string;
  home: string;
  timeout: string;
  bun: string;
  hook: string;
};

/** A word both Git Bash and PowerShell pass on unchanged: no space, quote, `$`, `;` or other syntax. */
const PLAIN_PATH = /^\/[\w./-]+$/;
const PLAIN_NAME = /^[\w.-]+$/;

/** The script next to the guard that runs it for Windows and answers each failure inside WSL with a deny. */
const WINDOWS_RUNNER = 'refuse-boat-key-reads-from-windows.sh';

/**
 * The command a Claude session on Windows runs: wsl.exe starts the guard in WSL through
 * {@link WINDOWS_RUNNER}, so a refusal, and a guard that fails, is missing or runs past its
 * deadline, is a deny answer on stdout whatever shell ran it and whatever the client's version.
 * `onFailure: 'block'` covers a wsl.exe that cannot start the script at all. Each Linux path starts
 * with `//`: Git Bash turns a word that starts with one `/` into a Windows path, and drops one of two.
 */
export function windowsGuardCommand(guard: WslGuard, deadlineSeconds = 15): string {
  const paths = [guard.timeout, guard.bun, guard.hook];
  const names = [guard.distro, guard.user];
  const plain = names.every((name) => PLAIN_NAME.test(name)) && paths.every((path) => PLAIN_PATH.test(path));
  if (!plain)
    throw new Error(
      `A path or name holds a character the Windows hook cannot pass on: ${[...names, ...paths].join(', ')}.`,
    );
  const [timeout, bun, hook] = paths.map((path) => `/${path}`);
  const runner = `/${posix.join(posix.dirname(guard.hook), WINDOWS_RUNNER)}`;
  // `-u` runs the guard as the user who installed it, so it guards that user's home.
  return `wsl.exe -d ${guard.distro} -u ${guard.user} -e //bin/sh ${runner} ${timeout} ${deadlineSeconds} ${bun} ${hook}`;
}

/**
 * The Windows user folder from the output of `cmd.exe /u /c echo %USERPROFILE%`. `/u` makes cmd write
 * UTF-16LE; without it, cmd writes the console's code page, which spells a folder such as
 * `C:\Users\Jörg` with other letters. Undefined when Windows names no folder on a drive.
 */
export function windowsProfileFolder(output: Uint8Array): string | undefined {
  const text = new TextDecoder('utf-16le').decode(output).trim();
  // A `%` may be part of a folder name; an unset variable echoes as `%USERPROFILE%`, on no drive.
  return /^[a-z]:\\[^\r\n]*$/i.test(text) ? text : undefined;
}

/** The rules Claude's file tools on Windows follow without the hook: the folder through either WSL share. */
function windowsDenyRules({ distro, home }: WslGuard): string[] {
  return ['wsl$', 'wsl.localhost'].flatMap((share) =>
    ['Read', 'Edit'].map((tool) => `${tool}(//${share}/${distro}${home}/willert/**)`),
  );
}

const hookEntry = z.looseObject({
  matcher: z.string().optional(),
  hooks: z.array(z.looseObject({ type: z.string(), command: z.string().optional() })),
});
type HookEntry = z.infer<typeof hookEntry>;

const settingsFile = z.looseObject({
  disableAllHooks: z.boolean().optional(),
  permissions: z.looseObject({ deny: z.array(z.string()).optional() }).optional(),
  hooks: z.looseObject({ PreToolUse: z.array(hookEntry).optional() }).optional(),
});

/**
 * Whether a hook command is the Windows guard command this installer writes, for any checkout:
 * through the runner script next to the guard, or the guard alone as an earlier install wrote it.
 */
function windowsGuardEntry(command: string | undefined): boolean {
  return (
    /^wsl\.exe -d \S+ -u \S+ -e \/\/bin\/sh (\S+\/\.claude\/hooks)\/refuse-boat-key-reads-from-windows\.sh \S+ \d+ \S+ \1\/refuse-boat-key-reads\.ts$/.test(
      command ?? '',
    ) ||
    /^wsl\.exe -d \S+ (?:-u \S+ )?-e \S+ -k 2 \d+ \S+ \S+\/\.claude\/hooks\/refuse-boat-key-reads\.ts --json$/.test(
      command ?? '',
    )
  );
}

/** The entries without one this installer wrote before: the Windows command names the guard instead of the marker. */
function withoutOurs(entries: readonly HookEntry[]): HookEntry[] {
  return entries.flatMap((entry) => {
    const hooks = entry.hooks.filter(
      (hook) => !hook.command?.includes(MARKER) && !windowsGuardEntry(hook.command),
    );
    return hooks.length === 0 ? [] : [{ ...entry, hooks }];
  });
}

/**
 * Parses a user-level settings file; an empty or missing file is an empty object. Its keys keep
 * the file's order, so a second install writes the same text.
 */
function parsed(text: string | undefined): z.infer<typeof settingsFile> {
  // A file Windows tools wrote may start with a byte order mark.
  const json = text?.replace(/^\uFEFF/, '').trim();
  const raw: unknown = json ? JSON.parse(json) : {};
  return { ...z.record(z.string(), z.unknown()).parse(raw), ...settingsFile.parse(raw) };
}

/** Whether Claude Code's user settings turn every hook off, so the guard would never run. */
export function claudeHooksDisabled(text: string | undefined): boolean {
  return parsed(text).disableAllHooks === true;
}

/** Claude Code's user settings with the guard on every tool that reads or lists a file, and the deny rules. */
export function withClaudeGuard(text: string | undefined, hookPath: string): string {
  return withClaudeEntry(text, 'Bash|Read|Grep|Glob', guardCommand(hookPath), 30, USER_DENY_RULES);
}

/**
 * Claude Code's user settings on Windows with the guard in WSL on every tool that reads or lists a
 * file, PowerShell included, and the deny rules for the folder's share paths. wsl.exe may first
 * start WSL, so its timeout is longer.
 */
export function withWindowsClaudeGuard(text: string | undefined, guard: WslGuard): string {
  return withClaudeEntry(
    text,
    'Bash|PowerShell|Read|Grep|Glob',
    windowsGuardCommand(guard),
    60,
    windowsDenyRules(guard),
  );
}

function withClaudeEntry(
  text: string | undefined,
  matcher: string,
  command: string,
  timeout: number,
  rules: readonly string[],
): string {
  const settings = parsed(text);
  const deny = settings.permissions?.deny ?? [];
  // Claude Code blocks the call when the hook itself fails or times out.
  const entry: HookEntry = { matcher, hooks: [{ type: 'command', command, timeout, onFailure: 'block' }] };
  return `${JSON.stringify(
    {
      ...settings,
      permissions: {
        ...settings.permissions,
        deny: [...deny, ...rules.filter((rule) => !deny.includes(rule))],
      },
      hooks: {
        ...settings.hooks,
        PreToolUse: [...withoutOurs(settings.hooks?.PreToolUse ?? []), entry],
      },
    },
    null,
    2,
  )}\n`;
}

/** Codex's user hooks with the guard on every shell call and image view, the ways Codex reads a file. */
export function withCodexGuard(text: string | undefined, hookPath: string): string {
  const settings = parsed(text);
  const entry: HookEntry = {
    matcher: '^(Bash|view_image)$',
    hooks: [{ type: 'command', command: guardCommand(hookPath), timeout: 30 }],
  };
  return `${JSON.stringify(
    {
      ...settings,
      hooks: {
        ...settings.hooks,
        PreToolUse: [...withoutOurs(settings.hooks?.PreToolUse ?? []), entry],
      },
    },
    null,
    2,
  )}\n`;
}
