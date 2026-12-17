// What the fingerprint check and the workflow that labels its result both know
// (docs/technical/architecture.md, "Native changes"). The labelling side runs without an install,
// so this module imports nothing.

export const PLATFORMS = ['android', 'ios'] as const;
export type Platform = (typeof PLATFORMS)[number];
/** Whether a platform's fingerprint differs between a pull request and its base. */
export type NativeChange = Readonly<Record<Platform, boolean>>;

/** The label of a pull request that changes a fingerprint. */
export const NATIVE_CHANGE = 'Native Change';
/** The label of a pull request that may change one, while no valid result for its head says so. */
export const NATIVE_CHANGE_UNKNOWN = 'Native Change: unknown';

const NATIVE_INPUT =
  /^(apps\/mobile\/.+|patches\/.+|bun\.lock|bunfig\.toml|package\.json|\.github\/workflows\/native-fingerprint\.yml|scripts\/ci\/native-fingerprint\.ts|lib\/mobile\/native-change\.ts)$/;

/**
 * Whether a change of this file, named from the repository's root, can change a fingerprint. A file
 * Expo hashes that is missing here fails the check (scripts/ci/native-fingerprint.ts).
 */
export const isNativeInput = (file: string): boolean => NATIVE_INPUT.test(file);

/** The artifact's name, which is also its file's, because it is uploaded without an archive. */
export const RESULT_FILE = 'native-change.json';
/** The most bytes an artifact may hold before anyone reads it. The longest result has 29. */
export const RESULT_MAX_BYTES = 64;

/**
 * The result in an artifact, or undefined for anything else. Code of the pull request wrote it, so
 * it is one of exactly four texts and can name no pull request, commit or label.
 */
export function parseResult(text: string): NativeChange | undefined {
  const result = /^\{"android":(true|false),"ios":(true|false)\}\n?$/.exec(text);
  return result ? { android: result[1] === 'true', ios: result[2] === 'true' } : undefined;
}
