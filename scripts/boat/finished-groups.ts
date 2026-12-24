// Runs in the checkout of a Boat machine whose run the workstation gave up
// (lib/testing/boat/finished-groups.ts): packs the groups that finished, given the list of evidence
// folders the run started with and the archive to write, without its .tgz. Exit 1 means no group finished.
import { readFileSync } from 'node:fs';

import { packFinishedGroups } from '../../lib/testing/boat/finished-groups';

const [before = '', archive = ''] = process.argv.slice(2);
const finished = packFinishedGroups(
  process.cwd(),
  readFileSync(before, 'utf8').split('\n').filter(Boolean),
  archive,
);
const code = finished ? 0 : 1;
// The last line tells the run that the command ended, even while Boat still reports it running.
console.log(`[boat] ${finished} finished groups come back.\n[boat] done, exit ${code}`);
process.exitCode = code;
