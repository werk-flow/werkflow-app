import { expect, test } from 'bun:test';
import { boatClient } from './boat-api';
import { type BoatBudget } from './boat-budget';
import { runScript } from './boat-machine';

const withinBudget: BoatBudget = () => ({ within: true, line: '$1.00 of the $20.00 Boat budget is spent.' });

// Two runs on 2026-12-18 packed their results and printed their last line, yet Boat reported the
// command running until someone interrupted the run 9 and 50 minutes later.
test('a script that printed its whole done line ends the wait, though Boat keeps reporting it running', async () => {
  // Boat may hand the line over in two reads; only the whole line counts.
  const chunks = ['[boat] 15 result files come back.\n[boat] done, exit 9', '0\n'];
  let reads = 0;
  const stopped: string[] = [];
  const client = boatClient('boat_secret', withinBudget, async (url, init) => {
    if (url.endsWith('/commands')) return Response.json({ processId: 7 });
    if (init?.method === 'DELETE') {
      stopped.push(new URL(url).pathname);
      return Response.json({});
    }
    reads++;
    if (reads > 100) throw new Error('the run still waits on Boat');
    return Response.json({
      status: 'running',
      running: true,
      exitCode: null,
      stdout: chunks[reads - 1] ?? '',
      stderr: '',
      stdoutNextOffset: Buffer.byteLength(chunks.slice(0, reads).join('')),
    });
  });
  const lines: string[] = [];
  const result = await runScript(
    { id: 'bx_test', client, log: (line) => lines.push(line), pollMs: 1 },
    'bash ~/remote-verify.sh',
    { stdout: () => undefined, stderr: () => undefined },
  );
  expect(result).toEqual({ exitCode: 90, oomKilled: false });
  expect(stopped).toEqual(['/api/v1/sandboxes/bx_test/commands/7']);
  expect(lines.join('\n')).toContain('Boat still reports it running');
});
