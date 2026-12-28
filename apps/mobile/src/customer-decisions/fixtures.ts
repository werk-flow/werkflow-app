import { expect } from 'bun:test';
import { app } from '../visit-outcome/fixtures';
import { JOB } from '../photos/fixtures';

export const PNG = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
);
export const SIGNER = { name: ' Test ', relationship: ' Mieterin ', role: ' Kontakt ' };
export const ANSWER = { decision: 'customer_reserved', signer: SIGNER, reason: ' Testgrund ' } as const;
export const WORDING = 'Wortlaut in der Vorschau.';

export async function previewing(photo = false) {
  const running = app();
  await running.signIn('anna');
  running.phone.server.away = true;
  const { reports } = running;
  const open = reports.start({ jobLabel: 'Auftrag', jobId: JOB, startedAt: null });
  if (!open) throw new Error('No report');
  open.form.visibility = 'customer_facing';
  open.form.texts = { title: ' Test ', performedWork: ' Reparatur ' };
  if (photo) expect((await reports.addPhotos(open, [running.cached()])).problem).toBeNull();
  else expect(await reports.write(open)).toBe(true);
  const decisions = reports.decisions;
  const preview = await decisions.preview(open, WORDING);
  if (!preview) throw new Error('No preview');
  const capture = preview.capture(ANSWER, PNG);
  if (!capture) throw new Error('No capture');
  return { ...running, decisions, open, id: open.reportId, preview, capture };
}
