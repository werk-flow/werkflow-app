// A git child of a Boat run reads the repository at its working folder, never one an inherited
// variable points at, such as a git hook's GIT_DIR.

/**
 * The variables that point git at another repository (`git rev-parse --local-env-vars`): a git
 * child runs without them, so it reads the repository at its working folder.
 */
const GIT_LOCATION = new Set([
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_CONFIG',
  'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_COUNT',
  'GIT_OBJECT_DIRECTORY',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_GRAFT_FILE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_REPLACE_REF_BASE',
  'GIT_PREFIX',
  'GIT_SHALLOW_FILE',
  'GIT_COMMON_DIR',
]);

/** The process environment without the variables in GIT_LOCATION, for a git child. */
export function gitEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of GIT_LOCATION) Reflect.deleteProperty(env, name);
  return env;
}
