// Runs on a Boat machine for scripts/boat/remote-verify.sh. `begin <file>` writes the machine's first
// reading. `end <file> <samples> <folders> <early readings> <their exit code> <their seconds> <setup steps>`
// prints how fast the machine was since then and writes it as machine-speed.json into each new report
// folder (lib/testing/boat/machine-speed.ts).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  earlyReadings,
  machineReading,
  machineReadingSchema,
  machineSpeed,
  probe,
  setupSeconds,
} from '../../lib/testing/boat/machine-speed';

const [
  mode,
  file = '',
  samples = '',
  folders = '',
  early = '',
  earlyCode = '',
  earlySeconds = '',
  steps = '',
] = process.argv.slice(2);
const textOf = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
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
  const speed = {
    ...machineSpeed(before, read(0), loads),
    early: earlyReadings(textOf(early), Number(earlyCode), Number(earlySeconds)),
    setupSeconds: setupSeconds(textOf(steps)),
  };
  console.log(
    `[boat] ${speed.model}, ${speed.cores} cores: speed check ${speed.probeMs} ms, busy ${speed.busyPercent}%, disk wait ${speed.diskWaitPercent}%, steal ${speed.stealPercent}%, mean load ${speed.meanLoad}`,
  );
  for (const folder of readFileSync(folders, 'utf8').split('\n'))
    if (folder.startsWith('.agent-logs/verification/'))
      writeFileSync(join(folder, 'machine-speed.json'), `${JSON.stringify(speed)}\n`);
}
