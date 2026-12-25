import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { TestWorld } from '../world';
import { expectDefined } from '../../../../lib/testing/spec-support/expect-defined';
import { getRequestById, type PersistedRequest } from './requests';
import { createAdminClient } from './shared';

const TIMES = ['link_opened_at', 'photos_at', 'checked_at', 'received_at'] as const;
/** Whose link is older than two days without a photo. */
export const REMINDED_CUSTOMER = 'Renate Söllner';
/** Whose photos arrived and are not sent yet. */
const PHOTOS_ARRIVED = 'Praxis Dr. Ahlers';
/** Invented customers in each stage: name, phone, days since the link, and how many later stages the case reached. */
const PHOTO_CASES = [
  ['Familie Oberländer', '0170 5550101', 0, 0],
  ['Hausverwaltung Rosengarten', null, 1, 0],
  [REMINDED_CUSTOMER, '0151 5550102', 3, 0],
  ['Café am Mühlbach', '0160 5550103', 1, 1],
  ['Thomas Wiegand', '0171 5550104', 2, 1],
  [PHOTOS_ARRIVED, '0172 5550105', 1, 2],
  ['Familie Krämer-Stein', '0152 5550106', 2, 3],
  ['Autohaus Lindner', null, 4, 4],
  ['Gisela Pfannkuch', '0175 5550107', 5, 4],
] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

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
    .select('id, customer_name')
    .throwOnError();
  const { id: case_id } = expectDefined(
    cases.find(({ customer_name }) => customer_name === PHOTOS_ARRIVED),
    'the case whose photos arrived',
  );
  // The office's page counts the rows and never reads a file, so none is stored.
  await admin
    .from('photo_case_files')
    .insert(
      ['geraet', 'typenschild'].map((slot) => {
        const id = randomUUID();
        return {
          id,
          case_id,
          organization_id: world.orgId,
          topic: 'heizung',
          slot,
          title: slot,
          storage_path: `${world.orgId}/fotos/${case_id}/${id}.jpg`,
          size_bytes: 1000,
        };
      }),
    )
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
    .insert({
      organization_id: world.orgId,
      case_id: data.id,
      kind: 'link',
      token_hash: createHash('sha256').update(token).digest('hex'),
      expires_at: new Date(Date.now() + DAY_MS).toISOString(),
    })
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
