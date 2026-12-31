// The run that `bun run compare:screen` starts (scripts/compare-screen.ts): a focused audit iteration with
// `--compare <screen>`. The option travels to a Boat machine with the other runner arguments.

/** Where a comparison writes its table and pictures. The designs are private: no CI artifact takes the folder. */
export const COMPARISON_FOLDER = '.agent-logs/screen-comparison';

/** Holds the screen of `--compare`; the runner sets or deletes it, so a variable of the shell never counts. */
export const COMPARED_SCREEN_ENV = 'WERKFLOW_COMPARED_SCREEN';

/**
 * The screen this run compares, or null. For that screen alone the run captures every width of the design
 * and records drift instead of failing on it: the command prints it with every other difference and fails.
 * A verification group and a diagnostic always assert.
 */
export function comparedScreen(environment: Readonly<Record<string, string | undefined>>): string | null {
  return environment.WERKFLOW_TEST_LANE === 'iteration' && environment.WERKFLOW_TEST_SUITE === 'audit'
    ? (environment[COMPARED_SCREEN_ENV] ?? null)
    : null;
}

/** The command a comparison records in its manifest; the prefix is what marks the run as a comparison. */
export const screenComparisonCommand = (screen: string, command: string): string =>
  `${COMPARED_SCREEN_ENV}=${screen} ${command}`;

/**
 * A comparison passes with drift on the screen, so it certifies nothing and is no attempt of the repeat rule:
 * neither a failure nor a pass of the focused iteration it resembles.
 */
export const isScreenComparisonRun = (run: { lane: string; command: string }): boolean =>
  run.lane === 'iteration' && run.command.startsWith(`${COMPARED_SCREEN_ENV}=`);
