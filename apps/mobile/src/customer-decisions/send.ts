import { WORK_ARTIFACT_CUSTOMER_DECISION_KIND } from '@werkflow/contracts/customer-decision';
import { DOCUMENT_REGISTER_KIND } from '@werkflow/contracts/operations';
import { jobPhotoUploadTicketSchema, uploadStateSchema } from '@werkflow/contracts/uploads';
import { isForbidden, type Answer, type createFieldSyncClient } from '@/api/field-sync-client';
import { canCompare } from '@/customer-decisions/rules';
import type { Delivery, DeliveryStore } from '@/customer-decisions/delivery-store';
import type { OperationAnswer } from '@/operations/operation-store';
import { answerOf, postOperation } from '@/operations/operations';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';
import { NO_ACCESS } from '@/store/refusals';

type Client = Pick<ReturnType<typeof createFieldSyncClient>, 'request' | 'checkAccess' | 'putSignature'>;
const UPLOADS = '/api/field-sync/v1/uploads';

/** Uploads only after this revision's reservation. Never retain the address. */
async function sendDecision(client: Client, binding: Binding, owner: Owner, delivery: Delivery) {
  const { operationId, jobId, capturedAt, payload, png, advance, stop } = delivery;
  const { artifactId, revisionId, signature } = payload;
  const mayDispatch = delivery.maySend;
  async function refused(answer: OperationAnswer) {
    if (answer.means === 'refused') await stop(answer.code);
    else if (answer.code === 'upload_missing' && signature) await advance('uploading');
    else if (answer.code === 'unauthenticated' || answer.code === 'organization_mismatch')
      void client.checkAccess();
  }
  async function missed(answer: Exclude<Answer<unknown>, { kind: 'ok' }>) {
    if (answer.kind === 'refused' && !isForbidden(answer))
      await refused(answerOf(answer.verdict, answer.status));
  }

  if (signature && png instanceof Uint8Array && delivery.progress !== 'deciding') {
    const documentId = signature.documentId.toLowerCase();
    const guards = { onlyOpen: true, mayDispatch, onForbidden: () => stop(NO_ACCESS) };
    if (delivery.progress === 'uploading') {
      const state = await client.request(
        binding,
        { path: `${UPLOADS}/${documentId}`, ...guards },
        uploadStateSchema,
      );
      if (state.kind !== 'ok') return missed(state);
      if (state.value.documentId !== documentId) return;
      const { state: at } = state.value;
      await advance(at === 'registered' ? 'deciding' : at === 'uploaded' ? 'registering' : 'ticket');
    }
    if (delivery.progress === 'draft_accepted') await advance('ticket');
    if (delivery.progress === 'ticket') {
      const ticket = await client.request(
        binding,
        {
          path: UPLOADS,
          ...guards,
          method: 'POST',
          body: JSON.stringify({
            documentId,
            jobId,
            contentType: 'image/png',
            sizeBytes: png.byteLength,
            signature: { artifactId, revisionId },
          }),
        },
        jobPhotoUploadTicketSchema,
      );
      if (ticket.kind !== 'ok') return missed(ticket);
      if (ticket.value.documentId !== documentId || ticket.value.contentType !== 'image/png') return;
      await advance('uploading');
      if (!(await mayDispatch()) || !(await client.putSignature(binding, ticket.value.uploadUrl, png)))
        return;
      await advance('registering');
    }
    if (delivery.progress === 'registering') {
      const registered = await postOperation(
        client,
        binding,
        owner,
        {
          operationId: documentId,
          kind: DOCUMENT_REGISTER_KIND,
          capturedAt,
          payload: { documentId, jobId, uploaderId: owner.userId, fileName: 'Unterschrift.png' },
        },
        mayDispatch,
      );
      if (typeof registered === 'string') return;
      if (registered.means !== 'done') return refused(registered);
      await advance('deciding');
    }
  } else if (!signature && delivery.progress === 'draft_accepted') await advance('deciding');

  if (delivery.progress !== 'deciding') return;
  const answer = await postOperation(
    client,
    binding,
    owner,
    {
      operationId,
      kind: WORK_ARTIFACT_CUSTOMER_DECISION_KIND,
      capturedAt,
      payload,
    },
    mayDispatch,
  );
  if (typeof answer === 'string') return;
  // Only this operation's own receipt can end the wait and authorize disposal of its ink.
  if (answer.wholeRequest && canCompare(answer.code)) return;
  if (
    answer.means === 'refused' &&
    ((answer.outcome === 'conflict' &&
      (answer.code === 'office_changed' || answer.code === 'version_conflict')) ||
      (answer.outcome === 'rejected' && answer.code === 'idempotency_conflict'))
  )
    return stop(answer.code, true);
  if (answer.means !== 'done') return refused(answer);
  await advance('accepted');
}

/** One attempt for the saved operation, either after draft acceptance or on a later pass. */
export async function deliverDecision(
  store: DeliveryStore,
  session: AppSession,
  client: Client,
  binding: Binding,
  owner: Owner,
  operationId: string,
  refresh: () => Promise<void>,
) {
  const bound = session.bindQuestion();
  const current = () => session.isLive(binding) && bound() && session.visit() !== null;
  if (!current()) return;
  try {
    const delivery = await store.read(owner, operationId, current);
    if (delivery && current()) await sendDecision(client, binding, owner, delivery);
  } catch {
    // A broken row or a full disk leaves this decision for the next trigger. Other jobs still go.
  } finally {
    if (current()) await refresh();
  }
}
