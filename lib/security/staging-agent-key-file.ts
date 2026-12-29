import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseEnvironmentFile } from '../env-file';

// The one owner of the keys agents hold for staging, the Stripe sandbox and
// Browserbase (docs/technical/machine-setup.md, "Agent keys"). Each machine keeps
// its copy of each key in one file. Only the processes that use the keys read it,
// through `readStagingAgentKeys`; the hook .claude/hooks/refuse-boat-key-reads.ts
// refuses an agent's read of it. Nothing here prints, logs or returns a value in
// a message.

/** The key file, relative to the home folder. */
export const STAGING_AGENT_KEY_FILE = '.config/werkflow/staging-agents.env';

/** Each key's name and the shape its value has. A live Stripe key never has the sandbox shape. */
const KEY_SHAPES = {
  SUPABASE_DEV_ACCESS_TOKEN: /^sbp_[A-Za-z0-9_]{20,}$/,
  SUPABASE_DEV_SECRET_KEY: /^sb_secret_[A-Za-z0-9_-]{20,}$/,
  STRIPE_SANDBOX_KEY: /^rk_test_[A-Za-z0-9]{20,}$/,
  VERCEL_STAGING_BYPASS_SECRET: /^[A-Za-z0-9]{32}$/,
  BROWSERBASE_API_KEY: /^bb_live_[A-Za-z0-9_-]{20,}$/,
} as const;

export type StagingAgentKeyName = keyof typeof KEY_SHAPES;

export const STAGING_AGENT_KEY_NAMES: readonly StagingAgentKeyName[] = [
  'SUPABASE_DEV_ACCESS_TOKEN',
  'SUPABASE_DEV_SECRET_KEY',
  'STRIPE_SANDBOX_KEY',
  'VERCEL_STAGING_BYPASS_SECRET',
  'BROWSERBASE_API_KEY',
];

/** What a check found: never a value. */
export type Verdict = 'ok' | 'failed' | 'missing';

/** Whether a value has its key's shape: `missing` when empty or absent. */
export function keyShapeVerdict(name: StagingAgentKeyName, value: string | undefined): Verdict {
  if (!value) return 'missing';
  return KEY_SHAPES[name].test(value) ? 'ok' : 'failed';
}

/** What the key file holds: each key with its shape verdict, and the values only of keys in shape. */
export type StagingAgentKeys =
  | { file: 'missing' }
  | {
      file: 'present';
      verdicts: Readonly<Record<StagingAgentKeyName, Verdict>>;
      values: ReadonlyMap<StagingAgentKeyName, string>;
    };

/** Parses the key file's text; a value out of shape is left out, so no caller sends it anywhere. */
function stagingAgentKeysFrom(text: string): StagingAgentKeys {
  const assignments = parseEnvironmentFile(text);
  const values = new Map<StagingAgentKeyName, string>();
  const verdict = (name: StagingAgentKeyName): Verdict => {
    const value = assignments[name];
    const found = keyShapeVerdict(name, value);
    if (found === 'ok' && value) values.set(name, value);
    return found;
  };
  return {
    file: 'present',
    verdicts: {
      SUPABASE_DEV_ACCESS_TOKEN: verdict('SUPABASE_DEV_ACCESS_TOKEN'),
      SUPABASE_DEV_SECRET_KEY: verdict('SUPABASE_DEV_SECRET_KEY'),
      STRIPE_SANDBOX_KEY: verdict('STRIPE_SANDBOX_KEY'),
      VERCEL_STAGING_BYPASS_SECRET: verdict('VERCEL_STAGING_BYPASS_SECRET'),
      BROWSERBASE_API_KEY: verdict('BROWSERBASE_API_KEY'),
    },
    values,
  };
}

/**
 * Reads the machine's key file for the process that uses the keys. It never prints a value, and
 * refuses a path that is no regular file, which could block or fail the read.
 */
export function readStagingAgentKeys(home = homedir()): StagingAgentKeys {
  const path = join(home, STAGING_AGENT_KEY_FILE);
  const unreadable = new Error(
    `The agent key file ~/${STAGING_AGENT_KEY_FILE} cannot be read as a regular file.`,
  );
  try {
    const stat = statSync(path, { throwIfNoEntry: false });
    if (!stat) return { file: 'missing' };
    if (stat.isFile()) return stagingAgentKeysFrom(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { file: 'missing' };
    throw unreadable;
  }
  throw unreadable;
}

export function isStagingAgentKeyName(name: string): name is StagingAgentKeyName {
  return Object.hasOwn(KEY_SHAPES, name);
}
