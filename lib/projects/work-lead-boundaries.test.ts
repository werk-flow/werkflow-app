import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { describeFailure } from '@werkflow/copy/action-messages';
import { WORK_LEAD_ERROR_MESSAGES } from './work-lead-types';

test('the lead refusal includes the last working day and tells the office to choose another person', () => {
  expect(describeFailure('work_lead_member_not_eligible', WORK_LEAD_ERROR_MESSAGES, 'Fehler.')).toBe(
    'Diese Person kann keine Projektleitung übernehmen: Der letzte Tag im Betrieb ist heute oder schon vorbei, oder der Zugang fehlt. Wähle eine andere Person.',
  );
});

test('only Admin and Büro name a „Projektleitung“, and a lead reads only the jobs they lead, without a price', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/work-lead-naming-boundaries.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
