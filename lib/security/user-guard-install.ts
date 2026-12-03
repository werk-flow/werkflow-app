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

/** The entries without one this installer wrote before. */
function withoutOurs(entries: readonly HookEntry[]): HookEntry[] {
  return entries.flatMap((entry) => {
    const hooks = entry.hooks.filter((hook) => !hook.command?.includes(MARKER));
    return hooks.length === 0 ? [] : [{ ...entry, hooks }];
  });
}

/** Parses a user-level settings file; an empty or missing file is an empty object. */
function parsed(text: string | undefined): z.infer<typeof settingsFile> {
  return settingsFile.parse(text?.trim() ? JSON.parse(text) : {});
}

/** Whether Claude Code's user settings turn every hook off, so the guard would never run. */
export function claudeHooksDisabled(text: string | undefined): boolean {
  return parsed(text).disableAllHooks === true;
}

/** Claude Code's user settings with the guard on every tool that reads or lists a file, and the deny rules. */
export function withClaudeGuard(text: string | undefined, hookPath: string): string {
  const settings = parsed(text);
  const deny = settings.permissions?.deny ?? [];
  const entry: HookEntry = {
    matcher: 'Bash|Read|Grep|Glob',
    // Claude Code blocks the call when the hook itself fails or times out.
    hooks: [{ type: 'command', command: guardCommand(hookPath), timeout: 30, onFailure: 'block' }],
  };
  return `${JSON.stringify(
    {
      ...settings,
      permissions: {
        ...settings.permissions,
        deny: [...deny, ...USER_DENY_RULES.filter((rule) => !deny.includes(rule))],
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
