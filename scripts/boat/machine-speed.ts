// Runs on a Boat machine for scripts/boat/remote-verify.sh. `begin <file>` writes the machine's first
// reading. `end <file> <samples> <folders>` prints how fast the machine was since then and writes it
// as machine-speed.json into each new report folder (lib/testing/boat/machine-speed.ts), with the
// readings the workstation took before the checkout (WERKFLOW_BOAT_START_CHECKS).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { probe } from '../../lib/testing/boat/machine-probe';
import {
  machineReading,
  machineReadingSchema,
  machineSpeed,
  startChecksSchema,
} from '../../lib/testing/boat/machine-speed';

const [mode, file = '', samples = '', folders = ''] = process.argv.slice(2);
const read = (probeMs: number) =>
  machineReading(readFileSync('/proc/cpuinfo', 'utf8'), readFileSync('/proc/stat', 'utf8'), probeMs);
if (mode === 'begin') writeFileSync(file, JSON.stringify(read(probe())));
else {
  const before = machineReadingSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  // Each sample is a line of memory in MiB and the one-minute load.
  const loads = readFileSync(samples, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => Number(line.split(' ')[1]));
  const startChecks = startChecksSchema.parse(JSON.parse(process.env.WERKFLOW_BOAT_START_CHECKS ?? '[]'));
  const speed = { ...machineSpeed(before, read(0), loads), startChecks };
  console.log(
    `[boat] ${speed.model}, ${speed.cores} cores: speed check ${speed.probeMs} ms, busy ${speed.busyPercent}%, disk wait ${speed.diskWaitPercent}%, steal ${speed.stealPercent}%, mean load ${speed.meanLoad}`,
  );
  for (const folder of readFileSync(folders, 'utf8').split('\n'))
    if (folder.startsWith('.agent-logs/verification/'))
      writeFileSync(join(folder, 'machine-speed.json'), `${JSON.stringify(speed)}\n`);
}
