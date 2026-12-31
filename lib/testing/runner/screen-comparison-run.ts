// The run that `bun run compare:screen` starts (scripts/compare-screen.ts): the focused audit iteration
// `--compare <screen>`, which takes exactly that screen's company captures and no other option.

/** Where a comparison writes its table and pictures. The designs are private: no CI artifact takes the folder. */
export const COMPARISON_FOLDER = '.agent-logs/screen-comparison';

const COMPARISON_COMMAND = 'bun run test:audit:focused --compare ';

/** The command a comparison records in its manifest. It alone marks the run: no variable and no grep does. */
export const screenComparisonCommand = (screen: string): string => `${COMPARISON_COMMAND}${screen}`;

/**
 * The screen a run compares, or null. Its captures take every width of the design and record drift instead
 * of failing on it: the command prints it with every other difference and fails. Such a run certifies
 * nothing and is no attempt of the repeat rule. A verification group and a diagnostic always assert.
 */
export const comparedScreen = (run: { lane: string; suite: string; command: string }): string | null =>
  run.lane === 'iteration' && run.suite === 'audit' && run.command.startsWith(COMPARISON_COMMAND)
    ? run.command.slice(COMPARISON_COMMAND.length)
    : null;

/** How the capture command of a run ended: its exit code, or null when a signal stopped it. */
export type CaptureEnd = { endedAt: string; exit: number | null };
