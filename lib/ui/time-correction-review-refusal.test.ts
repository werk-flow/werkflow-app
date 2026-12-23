import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// docs/features/time-tracking.md, "Time that still runs": the approver reads why the approval was
// refused, alone and in a batch, and that a refused batch changed nothing.
async function shownFor(error: string): Promise<unknown> {
  const child = Bun.spawn(
    [
      process.execPath,
      resolve(import.meta.dir, '../testing/fixtures/time-correction-review-refusal.ts'),
      error,
    ],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, stderr).toBe(0);
  return JSON.parse(stdout);
}

test('an approval that would end running time says so to the approver', async () => {
  const reason = 'Du kannst diese Änderung erst vornehmen, wenn die Buchung beendet ist.';
  const nothingChanged = 'Es wurde nichts geändert.';
  expect(await shownFor('correction_ends_running_time')).toEqual([reason, `${reason} ${nothingChanged}`]);
  const notSaved = 'Die Entscheidung konnte nicht gespeichert werden.';
  expect(await shownFor('correction_timeline_conflict')).toEqual([notSaved, `${notSaved} ${nothingChanged}`]);
  // The server may have saved the decisions before the connection broke.
  const unexpected = 'Ein unerwarteter Fehler ist aufgetreten.';
  expect(await shownFor('unexpected_error')).toEqual([unexpected, unexpected]);
});
