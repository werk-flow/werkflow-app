import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedDecidedOffer } from './offer-decisions';
import { createAdminClient, persisted, type Persisted } from './shared';
import { seedJobAssignment } from './work';
import type { TestWorld } from '../world';

// A made-up accepted offer converted into a new job through the real
// function, convert_offer_to_work (werk-flow/werkflow-planning#388), with the
// world's employee assigned to that job, so the office reads its priced
// Auftragsumfang and the field worker its scope.

const convertedSchema = z.object({ workId: z.string() });

/** Seeds an offer titled `<title> <runId>`, accepted and converted into a new job; answers the offer's id. */
export async function seedConvertedOffer(world: TestWorld, title: string): Promise<string> {
  const offerId = await seedDecidedOffer(world, title, 'angenommen');
  const { data } = await createAdminClient()
    .rpc('convert_offer_to_work', {
      p_actor_id: world.users.buero.id,
      p_organization_id: world.orgId,
      p_offer_id: offerId,
      p_expected_version: 3,
      p_attempt_key: randomUUID(),
      p_target: 'job',
      p_title: `${title} ${world.runId}`,
    })
    .throwOnError();
  await seedJobAssignment({
    orgId: world.orgId,
    actorId: world.users.buero.id,
    jobId: convertedSchema.parse(data).workId,
    userId: world.users.employee.id,
  });
  return offerId;
}

/** The number of the job the offer became. */
export async function convertedJobNumber(world: TestWorld, offerId: string): Promise<string> {
  const { data } = await createAdminClient()
    .rpc('get_offer_order', { p_organization_id: world.orgId, p_offer_id: offerId })
    .throwOnError();
  return z.object({ number: z.string() }).parse(data).number;
}

// An installation offer of Haustechnik Sonnenberg's own, priced so that each
// amount appears nowhere else: Titel 1 „Heizraum Ahornweg“ with 1.1 a boiler
// (an article, 7.314,57 €, cost 4.123,89 €), 1.2 18,5 m of pipe (an article,
// 238,91 €/m, cost 116,37 €/m), a text line, 1.3 6,25 h Inbetriebnahme
// (891,73 €/h, cost 427,19 €/h), 1.4 a Treuenachlass of 379,13 € and 1.5 a
// Wochenendzuschlag of 216,59 €. 17.145,18 € net, 3.257,58 € VAT, 20.402,76 € gross.
// The office's „Kalkulation“ derives each line's cost (2.152,85 € and 2.669,94 € for
// 1.2 and 1.3, rounded once), each line's margin (3.190,68 €, 2.266,99 €, 2.903,37 €),
// the cost of the offer (8.946,68 €) and its margin, before (8.361,04 €) and after
// the Nachlass and the Zuschlag (8.198,50 €), which change the sale by -162,54 €
// together; in percent of the sale, 43,6, 51,3, 52,1, 48,3 and 47,8 %.
const BOILER = {
  name: 'Brennwertkessel Ahorn 24 kW',
  unit: 'piece',
  priceCents: 731_457,
  costCents: 412_389,
};
const PIPE = { name: 'Edelstahlrohr Ahorn 22 mm', unit: 'meter', priceCents: 23_891, costCents: 11_637 };
const TOTALS = { netCents: 1_714_518, taxCents: 325_758, grossCents: 2_040_276 };

/**
 * Every price, cost, margin and total of the offer in cents. The field must
 * meet none of them, neither as a number nor as an amount in euros.
 */
export const PRICED_OFFER_CENTS: readonly number[] = [
  BOILER.priceCents,
  BOILER.costCents,
  PIPE.priceCents,
  PIPE.costCents,
  441_984,
  89_173,
  42_719,
  557_331,
  37_913,
  21_659,
  TOTALS.netCents,
  TOTALS.taxCents,
  TOTALS.grossCents,
  215_285,
  266_994,
  319_068,
  226_699,
  290_337,
  894_668,
  836_104,
  819_850,
  16_254,
];

/** The margins of the offer's lines and of the offer, in tenths of a percent, as „Kalkulation“ shows them. */
export const PRICED_OFFER_MARGIN_PERMILLE: readonly number[] = [436, 513, 521, 483, 478];

/** What the field sees of the offer: each Position's text with its quantity and unit, and the text line. */
export const PRICED_OFFER_SCOPE = {
  section: 'Heizraum Ahornweg',
  positions: [
    { number: '1.1', name: BOILER.name, quantity: '1 Stk' },
    { number: '1.2', name: PIPE.name, quantity: '18,5 m' },
    { number: '1.3', name: 'Inbetriebnahme der Anlage', quantity: '6,25 Std' },
  ],
  text: 'Arbeiten im Heizraum nach Absprache mit der Hausverwaltung',
  /** The Nachlass and the Zuschlag, which the field does not see either. */
  adjustments: ['Treuenachlass Ahornweg', 'Wochenendzuschlag Ahornweg'],
} as const;

const article = (
  itemId: string,
  item: typeof BOILER,
  quantity: string,
  unitLabel: string,
  amountCents: number,
) => ({
  kind: 'free',
  name: item.name,
  description: '',
  quantity,
  unit: item.unit,
  unitLabel,
  unitPriceCents: item.priceCents,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  amountCents,
  source: { kind: 'article', id: itemId },
  purchaseCost: { amountCents: item.costCents, priceQuantity: 1 },
  positionType: { kind: 'normal' },
});

const adjustment = (name: string, direction: 'rabatt' | 'zuschlag', cents: number) => {
  const amountCents = direction === 'rabatt' ? -cents : cents;
  return {
    kind: 'adjustment',
    name,
    description: '',
    adjustment: { direction, scope: 'betrag', amountCents: cents, taxRateBasisPoints: 1900 },
    amountCents,
    taxSplit: [{ taxRateBasisPoints: 1900, amountCents }],
  };
};

function pricedSections(boilerId: string, pipeId: string) {
  const [boiler, pipe, commissioning] = PRICED_OFFER_SCOPE.positions;
  return [
    {
      title: PRICED_OFFER_SCOPE.section,
      netCents: TOTALS.netCents,
      positions: [
        article(boilerId, { ...BOILER, name: boiler.name }, '1', 'Stk', BOILER.priceCents),
        article(pipeId, { ...PIPE, name: pipe.name }, '18.5', 'm', 441_984),
        { kind: 'text', name: PRICED_OFFER_SCOPE.text, description: '' },
        {
          kind: 'free',
          name: commissioning.name,
          description: '',
          quantity: '6.25',
          unit: 'hour',
          unitLabel: 'Std',
          unitPriceCents: 89_173,
          priceQuantity: 1,
          taxRateBasisPoints: 1900,
          amountCents: 557_331,
          purchaseCost: { amountCents: 42_719, priceQuantity: 1 },
          positionType: { kind: 'normal' },
        },
        adjustment(PRICED_OFFER_SCOPE.adjustments[0], 'rabatt', 37_913),
        adjustment(PRICED_OFFER_SCOPE.adjustments[1], 'zuschlag', 21_659),
      ],
    },
  ];
}

const berlinToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/** The offer's ids: the offer, and the filed PDF of its sent revision. */
export type PricedOffer = { offerId: string; documentId: string };

/**
 * Seeds the priced offer titled `<title> <runId>` for a made-up customer, with
 * its two articles in stock at their price and cost, sent and accepted
 * through the real functions; it stays to be converted.
 */
export async function seedPricedAcceptedOffer(world: TestWorld, title: string): Promise<PricedOffer> {
  const admin = createAdminClient();
  const organization = { p_actor_id: world.users.buero.id, p_organization_id: world.orgId };
  const clientId = randomUUID();
  const customer = `Hausverwaltung Ahornweg ${world.runId} ${title}`;
  await admin
    .from('clients')
    .insert({
      id: clientId,
      organization_id: world.orgId,
      name: customer,
      address: 'Ahornweg 7, 10115 Berlin',
    })
    .throwOnError();
  const [boilerId, pipeId] = [randomUUID(), randomUUID()];
  await admin
    .from('inventory_items')
    .insert(
      [
        { id: boilerId, item: BOILER, sku: 'BK' },
        { id: pipeId, item: PIPE, sku: 'ER' },
      ].map(({ id, item, sku }) => ({
        id,
        organization_id: world.orgId,
        name: `${item.name} ${world.runId} ${title}`,
        item_type: 'material',
        unit: item.unit,
        internal_sku: `${sku}-${randomUUID()}`,
        is_active: true,
        purchase_price_cents: item.costCents,
        sale_price_cents: item.priceCents,
      })),
    )
    .throwOnError();
  const { data: offerId } = await admin
    .rpc(
      'create_offer',
      rpcArgs('create_offer', {
        ...organization,
        p_attempt_key: randomUUID(),
        p_title: `${title} ${world.runId}`,
        p_client_id: clientId,
        p_site_id: null,
        p_contact_id: null,
        p_work_kind: null,
        p_work_id: null,
      }),
    )
    .throwOnError();
  if (!offerId) throw new Error('The priced offer fixture returned no offer.');
  const marks = { positionTypes: true, adjustments: true };
  await admin
    .rpc('save_offer_content', {
      ...organization,
      p_offer_id: offerId,
      p_expected_content_version: 1,
      p_attempt_key: randomUUID(),
      p_sections: pricedSections(boilerId, pipeId),
      p_totals: { ...TOTALS, ...marks },
    })
    .throwOnError();
  const documentId = randomUUID();
  await admin
    .rpc('send_offer', {
      ...organization,
      p_offer_id: offerId,
      p_expected_version: 1,
      p_expected_content_version: 2,
      p_attempt_key: randomUUID(),
      p_channel: 'email',
      p_sent_on: berlinToday(),
      p_recipient_name: customer,
      p_recipient_address: 'Ahornweg 7, 10115 Berlin',
      p_snapshot: marks,
      p_document_id: documentId,
      p_storage_path: `${world.orgId}/${documentId}/Angebot.pdf`,
      p_file_name: `Angebot ${offerId}.pdf`,
      p_size_bytes: 2048,
      p_content_hash: createHash('sha256').update(documentId).digest('hex'),
    })
    .throwOnError();
  await admin
    .rpc('accept_offer', {
      ...organization,
      p_offer_id: offerId,
      p_expected_version: 2,
      p_attempt_key: randomUUID(),
      p_revision: 1,
      p_accepted_by_name: 'Erika Musterfrau',
      p_accepted_on: berlinToday(),
      p_channel: 'unterschrift',
      p_note: '',
      p_chosen_options: [],
      p_totals: TOTALS,
    })
    .throwOnError();
  return { offerId, documentId };
}

/** The work an offer became, read back after the office converted it. */
export type PersistedOfferWork = Persisted<{
  kind: 'job' | 'project';
  workId: string;
  number: string;
  title: string;
}>;

const offerWorkSchema = z.object({
  kind: z.enum(['job', 'project']),
  workId: z.string(),
  number: z.string(),
  title: z.string(),
});

/** The work the offer became, or null while it became none. */
export async function readOfferWork(world: TestWorld, offerId: string): Promise<PersistedOfferWork | null> {
  const { data } = await createAdminClient()
    .rpc('get_offer_order', { p_organization_id: world.orgId, p_offer_id: offerId })
    .throwOnError();
  return data === null ? null : persisted(offerWorkSchema.parse(data));
}

/** Converts the accepted offer into new work as Büro, through the real function; answers the work. */
export async function convertPricedOffer(
  world: TestWorld,
  offerId: string,
  target: 'job' | 'project',
): Promise<PersistedOfferWork> {
  await createAdminClient()
    .rpc('convert_offer_to_work', {
      p_actor_id: world.users.buero.id,
      p_organization_id: world.orgId,
      p_offer_id: offerId,
      p_expected_version: 3,
      p_attempt_key: randomUUID(),
      p_target: target,
      p_title: `Heizraum Ahornweg ${world.runId} ${target}`,
    })
    .throwOnError();
  const work = await readOfferWork(world, offerId);
  if (!work) throw new Error('The converted offer has no work.');
  return work;
}

/** Names the world's employee the lead of a project, as Admin. */
export async function seedProjectLead(world: TestWorld, projectId: string): Promise<void> {
  await createAdminClient()
    .rpc(
      'name_work_lead',
      rpcArgs('name_work_lead', {
        p_organization_id: world.orgId,
        p_actor_id: world.users.admin.id,
        p_project_id: projectId,
        p_job_id: null,
        p_lead_user_id: world.users.employee.id,
        p_expected_lead_id: null,
      }),
    )
    .throwOnError();
}

/** Gives a job a new number, as another session would. */
export async function renumberJob(world: TestWorld, jobId: string, jobNumber: string): Promise<void> {
  await createAdminClient()
    .from('jobs')
    .update({ job_number: jobNumber })
    .eq('organization_id', world.orgId)
    .eq('id', jobId)
    .throwOnError();
}
