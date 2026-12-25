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

test('an approval that the timeline check refuses names its reason to the approver', async () => {
  const nothingChanged = 'Es wurde nichts geändert.';
  const reasons = {
    correction_ends_running_time: 'Du kannst diese Änderung erst vornehmen, wenn die Buchung beendet ist.',
    correction_timeline_conflict:
      'Die Änderung überschneidet sich mit einer anderen Buchung oder unterbricht eine bestehende Arbeitszeit. Bitte prüfe die Zeiten erneut.',
    correction_crosses_midnight:
      'Eine Zeit über Mitternacht braucht Beginn und Ende in derselben Korrektur. Bitte korrigiere die ganze Arbeitszeit von Beginn bis Ende.',
    correction_timeline_unavailable:
      'Die vorhandenen Zeiten konnten nicht vollständig geprüft werden. Bitte versuche es erneut.',
    // A code without a sentence of its own.
    request_not_found: 'Die Entscheidung konnte nicht gespeichert werden.',
  };
  const shown = await Promise.all(
    Object.keys(reasons).map(async (code) => [code, await shownFor(code)] as const),
  );
  expect(Object.fromEntries(shown)).toEqual(
    Object.fromEntries(
      Object.entries(reasons).map(([code, reason]) => [code, [reason, `${reason} ${nothingChanged}`]]),
    ),
  );
  // The server may have saved the decisions before the connection broke.
  const unexpected = 'Ein unerwarteter Fehler ist aufgetreten.';
  expect(await shownFor('unexpected_error')).toEqual([unexpected, unexpected]);
});
