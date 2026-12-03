import { randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedRuleReadyCompanyProfile } from './company-profile';
import { seedCustomer } from './customers';
import { createAdminClient } from './shared';
import type { TestWorld } from '../world';

// The estimator's journey (werk-flow/werkflow-planning#625): a made-up
// customer of Haustechnik Sonnenberg's own and an installation offer drafted
// through the real functions, create_offer and save_offer_content, which the
// office then sends, revises and records as accepted in the browser. Names and
// amounts are this journey's own.

const priced = (fields: Record<string, unknown>) => ({
  kind: 'free',
  description: '',
  quantity: '1',
  unit: 'piece',
  unitLabel: 'Stk',
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  source: null,
  positionType: { kind: 'normal' },
  ...fields,
});

/**
 * The installation offer's draft, three Titel:
 * 1 „Wärmeerzeuger Birkenhof“: 1.1 a 24 kW boiler at 6.200,00 €, 1.2 a Neutralisationsbox at
 *   240,00 € if needed, 1.3 a 20 kW boiler at 5.800,00 € instead of 1.1.
 * 2 „Hydraulik Birkenhof“: 2.1 a Heizkreisverteiler at 1.200,00 €, 2.2 25 m of copper pipe at
 *   32,00 €/m, 2.3 a Nachlass of 5 % of the Titel, -100,00 €.
 * 3 „Montage Birkenhof“: 3.1 16 Std at 68,00 €.
 * Only 1.1, 2.1, 2.2, 2.3 and 3.1 count: 9.188,00 € net, 19 % is 1.745,72 €.
 */
const INSTALLATION_SECTIONS = [
  {
    title: 'Wärmeerzeuger Birkenhof',
    netCents: 620_000,
    positions: [
      priced({ name: 'Gas-Brennwerttherme Birke 24 kW', unitPriceCents: 620_000, amountCents: 620_000 }),
      priced({
        name: 'Neutralisationsbox Birke',
        unitPriceCents: 24_000,
        amountCents: 24_000,
        positionType: { kind: 'bedarf' },
      }),
      priced({
        name: 'Gas-Brennwerttherme Birke 20 kW',
        unitPriceCents: 580_000,
        amountCents: 580_000,
        positionType: { kind: 'alternative', alternativeTo: 1 },
      }),
    ],
  },
  {
    title: 'Hydraulik Birkenhof',
    netCents: 190_000,
    positions: [
      priced({ name: 'Heizkreisverteiler Birke', unitPriceCents: 120_000, amountCents: 120_000 }),
      priced({
        name: 'Kupferrohr Birke 18 mm',
        quantity: '25',
        unit: 'meter',
        unitLabel: 'm',
        unitPriceCents: 3200,
        amountCents: 80_000,
      }),
      {
        kind: 'adjustment',
        name: 'Nachlass Hydraulik',
        description: '',
        adjustment: { direction: 'rabatt', scope: 'titel', percentHundredths: 500 },
        amountCents: -10_000,
        taxSplit: [{ taxRateBasisPoints: 1900, amountCents: -10_000 }],
      },
    ],
  },
  {
    title: 'Montage Birkenhof',
    netCents: 108_800,
    positions: [
      priced({
        name: 'Montage Birkenhof',
        quantity: '16',
        unit: 'hour',
        unitLabel: 'Std',
        unitPriceCents: 6800,
        amountCents: 108_800,
      }),
    ],
  },
];
const INSTALLATION_TOTALS = {
  netCents: 918_800,
  taxCents: 174_572,
  grossCents: 1_093_372,
  positionTypes: true,
  adjustments: true,
};

/** Saves a complete company profile once, so the offer's PDF names its sender. */
export async function seedOfferSender(world: TestWorld): Promise<void> {
  const { data } = await createAdminClient()
    .from('company_document_profiles')
    .select('company_name')
    .eq('organization_id', world.orgId)
    .maybeSingle()
    .throwOnError();
  if (data?.company_name) return;
  await seedRuleReadyCompanyProfile({ orgId: world.orgId, actorId: world.users.admin.id });
}

/** A made-up customer of this journey, named `<name> <runId>`. */
export async function seedOfferCustomer(world: TestWorld, name: string): Promise<string> {
  const customer = await seedCustomer({
    orgId: world.orgId,
    actorId: world.users.buero.id,
    name: `${name} ${world.runId}`,
    clientType: 'gewerblich',
    address: 'Birkenallee 7, 10115 Berlin',
  });
  return customer.clientId;
}

/** Seeds the installation offer titled `<title> <runId>` as a draft with its three Titel; answers its id. */
export async function seedInstallationOfferDraft(
  world: TestWorld,
  title: string,
  clientId: string,
): Promise<string> {
  const admin = createAdminClient();
  const organization = { p_actor_id: world.users.admin.id, p_organization_id: world.orgId };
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
  if (!offerId) throw new Error('The installation offer fixture returned no offer.');
  await admin
    .rpc('save_offer_content', {
      ...organization,
      p_offer_id: offerId,
      p_expected_content_version: 1,
      p_attempt_key: randomUUID(),
      p_sections: INSTALLATION_SECTIONS,
      p_totals: INSTALLATION_TOTALS,
    })
    .throwOnError();
  return offerId;
}

/** Renames the customer, as another session would; a sent revision and an Annahme keep the old name. */
export async function renameOfferCustomer(world: TestWorld, clientId: string, name: string): Promise<void> {
  const { data } = await createAdminClient()
    .from('clients')
    .update({ name: `${name} ${world.runId}` })
    .eq('organization_id', world.orgId)
    .eq('id', clientId)
    .select('id')
    .throwOnError();
  if (data.length !== 1) throw new Error(`The customer rename changed ${data.length} rows instead of one.`);
}
