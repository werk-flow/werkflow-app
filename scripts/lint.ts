import { resolve } from 'node:path';
import {
  BROAD_LINT_FILES,
  eslintTargets,
  LINT_YOUNG_GENERATION_MB,
  lintedFileCount,
  lintLanes,
  lintRuns,
  withHeavyNodeHeap,
} from '../lib/testing/runner/heavy-command';
import { runInHeavySlot } from '../lib/testing/runner/heavy-slot';
import { smallLintFitsNow } from '../lib/testing/runner/machine-room';

// `bun run lint [paths...]`: eslint with no warnings allowed. A lint of more
// than BROAD_LINT_FILES files, the whole repository by default, takes a heavy
// slot (lib/testing/runner/heavy-slot.ts). A lint of a few files runs at once, or takes a slot too where
// the machine has no room for it beside a heavy command (smallLintFits).
// The whole repository lints in parts, one eslint process each (lintRuns), two at a time in CI (lintLanes).
const args = process.argv.slice(2);
const { runs, heapMb } = lintRuns(args);
// ESLint inherits this process's environment: the same heap on every machine.
process.env.NODE_OPTIONS = withHeavyNodeHeap(process.env.NODE_OPTIONS, heapMb);
if (runs.length > 1) {
  process.env.NODE_OPTIONS += ` --max-semi-space-size=${LINT_YOUNG_GENERATION_MB}`;
  console.log(
    `[lint] ${runs.length} parts, ${heapMb} MiB heap each. A part out of heap is split in lib/testing/runner/heavy-command.ts.`,
  );
}
const eslint = resolve(import.meta.dir, '../node_modules/.bin/eslint');
const files = lintedFileCount(eslintTargets(args), process.cwd());
process.exit(
  await runInHeavySlot(
    runs.map((run) => [eslint, '--max-warnings', '0', ...run]),
    files > BROAD_LINT_FILES || !smallLintFitsNow(),
    lintLanes(process.env),
  ),
);
