// Redraws the visual references after a merge of main, in one command (lib/testing/visual-redraw.ts;
// docs/technical/standards-audit.md, "Redraw after merging main"):
//   bun scripts/redraw-references.ts
// Exit 0: every changed reference is main's, written and listed. Exit 2: some are this branch's to
// inspect. Exit 1: an unexplained difference or a failed run, and no reference changed.
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { VISUAL_REFERENCE_UPDATE_ENV } from '../lib/testing/runner/visual-reference-updates';
import { redrawFolder, redrawReferences, redrawReport } from '../lib/testing/visual-redraw';

const repository = resolve(import.meta.dir, '..');
const run = new Date().toISOString().replace(/[:.]/g, '-');
console.log(`If this run is interrupted, the references from before it are in ${redrawFolder(run)}/before.`);
const result = await redrawReferences({
  repository,
  main: 'origin/main',
  run,
  render: () =>
    Bun.spawn(['bun', 'run', 'test:audit:focused', '--grep', '@AUDIT-VISUAL rendered references'], {
      cwd: repository,
      env: { ...process.env, [VISUAL_REFERENCE_UPDATE_ENV]: '1' },
      stdio: ['inherit', 'inherit', 'inherit'],
    }).exited,
});
const report = redrawReport(result);
writeFileSync(join(repository, result.folder, 'report.md'), report);
console.log(`${report}\nReport: ${join(result.folder, 'report.md')}`);
process.exitCode = result.unexplained.length ? 1 : result.inspect.length ? 2 : 0;
