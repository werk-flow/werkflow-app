import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { TablesInsert } from '@werkflow/database-types';
import type { TestWorld } from '../world';
import { expectDefined } from '../../../../lib/testing/spec-support/expect-defined';
import { FURTHER_SLOTS, FURTHER_TOPIC, PHOTO_MOTIFS } from '../../../../lib/photo-cases/customer-motifs';
import type { PhotoReadability } from '../../../../lib/photo-cases/photo-check';
import { seedStoredImageDocument } from './documents';
import { getRequestById, seedRequest, type PersistedRequest } from './requests';
import { createAdminClient } from './shared';

const TIMES = ['link_opened_at', 'photos_at', 'checked_at', 'received_at'] as const;
/** Whose link is older than two days without a photo. */
export const REMINDED_CUSTOMER = 'Renate Söllner';
/** Invented customers in each stage: name, phone, days since the link, and how many later stages the case reached. */
const PHOTO_CASES = [
  ['Familie Oberländer', '0170 5550101', 0, 0],
  ['Hausverwaltung Rosengarten', null, 1, 0],
  [REMINDED_CUSTOMER, '0151 5550102', 3, 0],
  ['Café am Mühlbach', '0160 5550103', 1, 1],
  ['Thomas Wiegand', '0171 5550104', 2, 1],
  ['Praxis Dr. Ahlers', '0172 5550105', 1, 2],
  ['Familie Krämer-Stein', '0152 5550106', 2, 3],
  ['Autohaus Lindner', null, 4, 4],
  ['Gisela Pfannkuch', '0175 5550107', 5, 4],
] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A link of a case that opens it for a day. */
const linkRow = (organizationId: string, caseId: string, token: string, roundId: string | null = null) => ({
  organization_id: organizationId,
  case_id: caseId,
  round_id: roundId,
  kind: 'link',
  token_hash: createHash('sha256').update(token).digest('hex'),
  expires_at: new Date(Date.now() + DAY_MS).toISOString(),
});

/** Gives an organization the automations, as WerkFlow's own tools do. */
export async function releaseAutomations(organizationId: string): Promise<void> {
  await createAdminClient()
    .from('automation_releases')
    // The service role may add a release, never change one.
    .upsert({ organization_id: organizationId }, { ignoreDuplicates: true })
    .throwOnError();
}

/** The world's organization with the automations and customers in every stage of „Fotos vor der Fahrt“. */
export async function seedPhotoCases(world: TestWorld): Promise<void> {
  await releaseAutomations(world.orgId);
  const admin = createAdminClient();
  const { data: cases } = await admin
    .from('photo_cases')
    .insert(
      PHOTO_CASES.map(([customer_name, customer_phone, daysAgo, later]) => {
        const sent = new Date(Date.now() - daysAgo * DAY_MS).toISOString();
        return {
          organization_id: world.orgId,
          created_by: world.users.buero.id,
          attempt_key: randomUUID(),
          customer_name,
          customer_phone,
          created_at: sent,
          link_issued_at: sent,
          ...Object.fromEntries(TIMES.slice(0, later).map((time) => [time, sent])),
        };
      }),
    )
    .select('id')
    .throwOnError();
  await admin
    .from('photo_case_tokens')
    .insert(cases.map(({ id }) => linkRow(world.orgId, id, randomBytes(20).toString('hex'))))
    .throwOnError();
}

/** Dates the reminded customer's latest link three days back: a reminder issued a new one. */
export async function makeReminderDue(world: TestWorld): Promise<void> {
  await createAdminClient()
    .from('photo_cases')
    .update({ link_issued_at: new Date(Date.now() - 3 * DAY_MS).toISOString() })
    .eq('organization_id', world.orgId)
    .eq('customer_name', REMINDED_CUSTOMER)
    .throwOnError();
}

/** The address of a fresh link to a case of its own; `received` is one whose customer already sent everything. */
export async function seedPhotoLink(world: TestWorld, state: 'open' | 'received' = 'open'): Promise<string> {
  await releaseAutomations(world.orgId);
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { data } = await admin
    .from('photo_cases')
    .insert({
      organization_id: world.orgId,
      created_by: world.users.buero.id,
      attempt_key: randomUUID(),
      customer_name: 'Erika Beispiel',
      ...(state === 'received' ? { link_opened_at: now, received_at: now } : {}),
    })
    .select('id')
    .single()
    .throwOnError();
  const token = randomBytes(20).toString('hex');
  await admin
    .from('photo_case_tokens')
    .insert(linkRow(world.orgId, data.id, token))
    .throwOnError();
  return `/fotos#${token}`;
}

type SeededPhoto = {
  /** A motif of the topic „Heizung“. */
  slot: 'geraet' | 'typenschild' | 'anzeige';
  readability: PhotoReadability | null;
};

/** A photo as sending leaves it: a document of the Anfrage. */
async function seedSentPhoto(
  world: TestWorld,
  {
    requestId,
    ...photo
  }: Omit<TablesInsert<'photo_case_files'>, 'id' | 'organization_id' | 'size_bytes'> & { requestId: string },
): Promise<void> {
  const admin = createAdminClient();
  const { requestNumber } = await getRequestById(requestId);
  const documentId = await seedStoredImageDocument({
    orgId: world.orgId,
    actorId: world.users.buero.id,
    displayName: `${photo.title} zu ${requestNumber}.jpg`,
  });
  await admin
    .from('document_links')
    .insert({
      organization_id: world.orgId,
      created_by: world.users.buero.id,
      document_id: documentId,
      request_id: requestId,
    })
    .throwOnError();
  await admin
    .from('photo_case_files')
    .insert({
      ...photo,
      id: randomUUID(),
      organization_id: world.orgId,
      size_bytes: 1000,
      document_id: documentId,
    })
    .throwOnError();
}

/** A case whose customer sent everything, as `send_photo_case` leaves it: the photos are documents of its Anfrage. */
export async function seedSentPhotoCase(
  world: TestWorld,
  input: {
    customer: string;
    requestNumber: string;
    details?: string;
    photos: readonly SeededPhoto[];
    request?: Pick<Parameters<typeof seedRequest>[0], 'clientId' | 'outcome'>;
  },
): Promise<string> {
  await releaseAutomations(world.orgId);
  const admin = createAdminClient();
  const requestId = await seedRequest({
    orgId: world.orgId,
    actorId: world.users.buero.id,
    summary: 'Heizung',
    requestNumber: input.requestNumber,
    callerName: input.customer,
    callerPhone: '0170 5550109',
    callerAddress: 'Musterweg 5, 12345 Musterstadt',
    ...(input.details && { details: input.details }),
    ...input.request,
  });
  const now = new Date().toISOString();
  const { data } = await admin
    .from('photo_cases')
    .insert({
      organization_id: world.orgId,
      created_by: world.users.buero.id,
      attempt_key: randomUUID(),
      customer_name: input.customer,
      link_opened_at: now,
      received_at: now,
      request_id: requestId,
      topic: 'heizung',
    })
    .select('id')
    .single()
    .throwOnError();
  for (const { slot, readability } of input.photos)
    await seedSentPhoto(world, {
      case_id: data.id,
      requestId,
      topic: 'heizung',
      slot,
      title: expectDefined(
        PHOTO_MOTIFS.heizung.find((motif) => motif.slot === slot)?.title,
        'the motif of the photo',
      ),
      readability,
    });
  return data.id;
}

/**
 * What the office asked the customer of a sent case for two days ago, and the address of its link. `answer` is what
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
      ...(input.withdrawn && { ended_at: later }),
      ...(input.answer && { opened_at: later, answered_at: later, answer: input.answer.text }),
    })
    .select('id, photo_cases(request_id)')
    .single()
    .throwOnError();
  for (const [index, slot] of FURTHER_SLOTS.slice(0, input.answer?.photos ?? 0).entries())
    await seedSentPhoto(world, {
      case_id: caseId,
      round_id: data.id,
      requestId: expectDefined(data.photo_cases.request_id, 'the Anfrage of the sent case'),
      topic: FURTHER_TOPIC,
      slot,
      title: `Nachgereicht ${index + 1}`,
      created_at: later,
    });
  const token = randomBytes(20).toString('hex');
  await admin
    .from('photo_case_tokens')
    .insert(linkRow(world.orgId, caseId, token, data.id))
    .throwOnError();
  return `/fotos#${token}`;
}

/** The Anfrage that came out of the customer's case. */
export async function readSentRequest(
  organizationId: string,
  customerName: string,
): Promise<PersistedRequest> {
  const { data } = await createAdminClient()
    .from('photo_cases')
    .select('request_id')
    .eq('organization_id', organizationId)
    .eq('customer_name', customerName)
    .single()
    .throwOnError();
  return getRequestById(expectDefined(data.request_id, 'the Anfrage of the sent case'));
}
