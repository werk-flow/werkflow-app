import { expect } from 'bun:test';
import { WORK_ARTIFACT_CUSTOMER_DECISION_KIND } from '@werkflow/contracts/customer-decision';
import {
  DOCUMENT_REGISTER_KIND,
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import { jobPhotoUploadTicketRequestSchema } from '@werkflow/contracts/uploads';
import { createStandInReports } from '../../e2e/stand-in-reports';
import { newMaterialPhone } from '../material/fixtures';
import { anna, JOB, quiet } from '../photos/fixtures';
import { app } from '../visit-outcome/fixtures';

export const PNG = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
);
export const SIGNER = { name: ' Test ', relationship: ' Mieterin ', role: ' Kontakt ' };
export const ANSWER = { decision: 'customer_reserved', signer: SIGNER, reason: ' Testgrund ' } as const;
export const WORDING = 'Wortlaut in der Vorschau.';

export async function previewing(photo = false, running = app()) {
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

type Step =
  | 'current'
  | 'discard'
  | 'photo ticket'
  | 'photo PUT'
  | 'photo register'
  | 'draft'
  | 'ticket'
  | 'PUT'
  | 'state'
  | 'register'
  | 'decision';
type Envelope = ReturnType<typeof fieldSyncEnvelopeSchema.parse>;
type Request = { step: Step; operation?: Envelope; init?: RequestInit | undefined };

/** Use the device flows' stand-in across restarts. Only transport and disk failures are scripted. */
function deliveryPhone() {
  const base = newMaterialPhone();
  const wire: {
    requests: Request[];
    changeRevision: boolean | 'void';
    intercept?: (request: Request, deliver: () => Response) => Promise<Response> | Response | undefined;
  } = { requests: [], changeRevision: false };
  const office = createStandInReports(
    'https://storage.example.test',
    anna,
    (job) => job === JOB,
    new Map(),
    () => wire.changeRevision,
  );
  const pictures = new Set<string>();
  function ask(request: Request, deliver: () => Response) {
    wire.requests.push(request);
    return wire.intercept?.(request, deliver) ?? deliver();
  }
  async function send(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (base.server.away) throw new Error('offline');
    const address = new URL(String(input));
    const documentId = address.pathname.split('/').at(-1) ?? '';
    if (init?.method === 'PUT') {
      const bytes = init.body instanceof ArrayBuffer ? new Uint8Array(init.body) : new Uint8Array();
      return ask(
        { step: 'PUT', init },
        () => new Response(null, { status: office.store(documentId, bytes) ? 200 : 403 }),
      );
    }
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    if (address.pathname.includes('/artifacts/'))
      return ask({ step: 'current', init }, () => {
        const result = office.current(address.pathname.split('/').at(-3) ?? '', documentId);
        return Response.json(result, {
          status: 'code' in result ? (result.code === 'forbidden' ? 403 : 409) : 200,
        });
      });
    if (documentId === 'discard-signature')
      return ask({ step: 'discard', init }, () => {
        const result = office.discardSignature(body);
        return Response.json(result, {
          status: result.code === 'forbidden' ? 403 : result.outcome === 'conflict' ? 409 : 200,
        });
      });
    if (documentId === 'uploads') {
      const ticket = jobPhotoUploadTicketRequestSchema.parse(body);
      if (!ticket.signature) pictures.add(ticket.documentId);
      return ask({ step: ticket.signature ? 'ticket' : 'photo ticket', init }, () => {
        const response = office.ticket(body);
        return Response.json(response, { status: response && 'code' in response ? 409 : 200 });
      });
    }
    if (address.pathname.includes('/uploads/'))
      return ask({ step: 'state', init }, () => Response.json(office.stateOf(documentId)));
    if (documentId !== 'operations' || !office.takes(body)) return base.send(input, init);
    const operation = fieldSyncEnvelopeSchema.parse(fieldSyncBatchSchema.parse(body).operations[0]);
    const step =
      operation.kind === WORK_ARTIFACT_DRAFT_KIND
        ? 'draft'
        : operation.kind === WORK_ARTIFACT_CUSTOMER_DECISION_KIND
          ? 'decision'
          : operation.kind === DOCUMENT_REGISTER_KIND && pictures.has(operation.operationId)
            ? 'photo register'
            : 'register';
    return ask({ step, operation, init }, () => Response.json(office.take(body)));
  }

  base.files.upload = async (name) => {
    const response = await ask(
      { step: 'photo PUT' },
      () => new Response(null, { status: office.store(name, Uint8Array.of(255, 216, 255)) ? 200 : 403 }),
    );
    return response.status;
  };
  const phone = { ...base, send: Object.assign(send, { preconnect: () => undefined }) };
  return { phone, office, wire, steps: () => wire.requests.map(({ step }) => step) };
}

export async function waitingDecision(photo = false, ink = true) {
  const standIn = deliveryPhone();
  const first = await previewing(photo, app(standIn.phone));
  const capture = ink
    ? first.capture
    : first.preview.capture({ ...ANSWER, decision: 'customer_refused' }, null);
  if (!capture || (await capture.save()) !== 'on_device') throw new Error('No saved decision');
  await quiet();
  first.phone.server.away = false;
  return { ...first, ...standIn, capture };
}
