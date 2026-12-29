import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { TestWorld } from '../world';
import { expectDefined } from '../../../../lib/testing/spec-support/expect-defined';
import { FURTHER_SLOTS, FURTHER_TOPIC } from '../../../../lib/photo-cases/customer-motifs';
import { seedStoredImageDocument } from './documents';
import { getRequestById } from './requests';
import { createAdminClient } from './shared';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The photos of an answer as sending leaves them: documents of the Anfrage. */
async function seedAnsweredPhotos(
  world: TestWorld,
  round: { id: string; caseId: string; requestId: string; answeredAt: string; photos: number },
): Promise<void> {
  const admin = createAdminClient();
  const { requestNumber } = await getRequestById(round.requestId);
  for (const [index, slot] of FURTHER_SLOTS.slice(0, round.photos).entries()) {
    const title = `Nachgereicht ${index + 1}`;
    const documentId = await seedStoredImageDocument({
      orgId: world.orgId,
      actorId: world.users.buero.id,
      displayName: `${title} zu ${requestNumber}.jpg`,
    });
    await admin
      .from('document_links')
      .insert({
        organization_id: world.orgId,
        created_by: world.users.buero.id,
        document_id: documentId,
        request_id: round.requestId,
      })
      .throwOnError();
    await admin
      .from('photo_case_files')
      .insert({
        id: randomUUID(),
        organization_id: world.orgId,
        case_id: round.caseId,
        round_id: round.id,
        topic: FURTHER_TOPIC,
        slot,
        title,
        size_bytes: 1000,
        document_id: documentId,
        created_at: round.answeredAt,
      })
      .throwOnError();
  }
}

/**
 * What the office asked the customer of a case for two days ago, the day after it was sent, and the address of its link. `answer` is what
 * the customer sent the day after; `withdrawn` a request the office took back.
 */
export async function seedFurtherRequest(
  world: TestWorld,
  caseId: string,
  input: { wanted: string; withdrawn?: boolean; answer?: { text: string; photos: number } },
): Promise<string> {
  const admin = createAdminClient();
  const asked = new Date(Date.now() - 2 * DAY_MS).toISOString();
  const later = new Date(Date.now() - DAY_MS).toISOString();
  const sent = new Date(Date.now() - 3 * DAY_MS).toISOString();
  await admin
    .from('photo_cases')
    .update({ link_opened_at: sent, received_at: sent })
    .eq('organization_id', world.orgId)
    .eq('id', caseId)
    .throwOnError();
  const { data } = await admin
    .from('photo_case_rounds')
    .insert({
      organization_id: world.orgId,
      case_id: caseId,
      attempt_key: randomUUID(),
      wanted: input.wanted,
      asked_by: world.users.buero.id,
      asked_at: asked,
      link_issued_at: asked,
      ...(input.withdrawn && { ended_at: later, withdrawn_at: later }),
      ...(input.answer && { opened_at: later, answered_at: later, answer: input.answer.text }),
    })
    .select('id, photo_cases(request_id)')
    .single()
    .throwOnError();
  if (input.answer)
    await seedAnsweredPhotos(world, {
      id: data.id,
      caseId,
      requestId: expectDefined(data.photo_cases.request_id, 'the Anfrage of the sent case'),
      answeredAt: later,
      photos: input.answer.photos,
    });
  const token = randomBytes(20).toString('hex');
  await admin
    .from('photo_case_tokens')
    .insert({
      organization_id: world.orgId,
      case_id: caseId,
      round_id: data.id,
      kind: 'link',
      token_hash: createHash('sha256').update(token).digest('hex'),
      expires_at: new Date(Date.now() + DAY_MS).toISOString(),
    })
    .throwOnError();
  return `/fotos#${token}`;
}
