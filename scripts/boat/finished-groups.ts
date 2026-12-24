// Runs in the checkout of a Boat machine whose run the workstation gave up
// (lib/testing/boat/finished-groups.ts): packs the groups that finished, given the list of evidence
// folders the run started with and the archive to write, without its .tgz. Exit 1 means no group finished.
import { readFileSync } from 'node:fs';

import { packFinishedGroups } from '../../lib/testing/boat/finished-groups';

const [before = '', archive = ''] = process.argv.slice(2);
process.exitCode = 1;
try {
  const finished = packFinishedGroups(
    process.cwd(),
    readFileSync(before, 'utf8').split('\n').filter(Boolean),
    archive,
  );
  console.log(`[boat] ${finished} finished groups come back.`);
  if (finished) process.exitCode = 0;
} finally {
  // The last line, after a failure too: it ends the run's wait even while Boat reports the command running.
  console.log(`[boat] done, exit ${process.exitCode}`);
}
