import { randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { testData } from '../../../golden/support/steps/shared';
import { seedCustomer } from '../../../golden/support/db/customers';
import { createAdminClient } from '../../../golden/support/db/shared';
import { seedJob } from '../../../golden/support/db/work';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// A customer of its own whose Einsatzort records a Hausverwaltung as its
// Rechnungsempfänger, with a draft offer and a job there, so no other set or
// opener shares their names or numbers.
const CUSTOMER = 'WEG Kastanienweg 12';
const PAYER = 'Hausverwaltung Kastanienhof GmbH';
const SITE = 'Haus Kastanienweg';
const TITLE = 'Heizungstausch Kastanienweg';

const jobNumberOf = (world: TestWorld): string => testData`AUF-${world.runId}-KASTANIE`;

/** Seeds the customer, its Hausverwaltung, the Einsatzort with its payer role, the offer and the job; answers the offer's id. */
async function seedAtPayingSite(world: TestWorld): Promise<string> {
  const admin = createAdminClient();
  const actor = world.users.buero.id;
  const payer = await seedCustomer({
    orgId: world.orgId,
    actorId: actor,
    name: `${PAYER} ${world.runId}`,
    clientType: 'gewerblich',
    address: 'Kastanienallee 3, 10115 Berlin',
  });
  const customer = await seedCustomer({
    orgId: world.orgId,
    actorId: actor,
    name: `${CUSTOMER} ${world.runId}`,
    clientType: 'gewerblich',
    address: 'Kastanienweg 12, 10115 Berlin',
    sites: [{ name: SITE, street: 'Kastanienweg 12', postalCode: '10115', city: 'Berlin' }],
  });
  const siteId = customer.siteIds.get(SITE);
  if (!siteId) throw new Error('The default recipient set seeded no Einsatzort.');
  await admin
    .rpc('assign_client_site_role', {
      p_actor_id: actor,
      p_organization_id: world.orgId,
      p_site_id: siteId,
      p_role: 'rechnungsempfaenger',
      p_holder_client_id: payer.clientId,
    })
    .throwOnError();
  const { data: offerId } = await admin
    .rpc(
      'create_offer',
      rpcArgs('create_offer', {
        p_actor_id: actor,
        p_organization_id: world.orgId,
        p_attempt_key: randomUUID(),
        p_title: `${TITLE} ${world.runId}`,
        p_client_id: customer.clientId,
        p_site_id: siteId,
        p_contact_id: null,
        p_work_kind: null,
        p_work_id: null,
      }),
    )
    .throwOnError();
  if (!offerId) throw new Error('The default recipient set created no offer.');
  await seedJob({
    orgId: world.orgId,
    actorId: actor,
    jobNumber: jobNumberOf(world),
    title: `${TITLE} ${world.runId}`,
    clientId: customer.clientId,
    siteId,
  });
  return offerId;
}

const seeded = (world: TestWorld) =>
  surfaceFixture(world, 'acceptance.default-recipient', () => seedAtPayingSite(world));

async function offerPage(world: TestWorld): Promise<SurfaceDestination> {
  return { route: `/angebote/${await seeded(world)}`, heading: `${TITLE} ${world.runId}` };
}

async function jobPage(world: TestWorld): Promise<SurfaceDestination> {
  await seeded(world);
  return { route: `/auftraege/${jobNumberOf(world)}`, heading: `${TITLE} ${world.runId}` };
}

/** The one-click choice reads after the dialog opens; the capture waits until it shows. */
async function payerChoiceShown(scope: Locator, world: TestWorld): Promise<void> {
  await expect(
    scope.getByRole('button', {
      name: `${PAYER} ${world.runId} (Rechnungsempfänger am Einsatzort)`,
      exact: true,
    }),
  ).toBeVisible();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

/**
 * werk-flow/werkflow-planning#675 of 2026-12-03: the Auftraggeber is the
 * default recipient. „Angebotskopf bearbeiten“ follows the customer („Der
 * Kunde selbst“) and offers the Einsatzort's Hausverwaltung in one click; the
 * job's „Auftraggeber und Rechnungsempfänger“ shows the customer and the same
 * one-click choice.
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  return [
    {
      id: `${role}-angebotskopf-zahler`,
      role,
      route: '/angebote/[offerId]',
      destination: offerPage,
      view: { kind: 'dialog', opener: 'commercial.offer-header' },
      act: payerChoiceShown,
      ...both,
    },
    {
      id: `${role}-auftrag-rechnung-zahler`,
      role,
      route: '/auftraege/[jobNumber]',
      destination: jobPage,
      view: { kind: 'dialog', opener: 'requests.billing-parties' },
      act: payerChoiceShown,
      ...both,
    },
  ];
}

acceptanceSet({
  id: 'default-recipient-2026-12-03',
  captures: [...officeCaptures('admin'), ...officeCaptures('buero')],
  standalone: [],
});
