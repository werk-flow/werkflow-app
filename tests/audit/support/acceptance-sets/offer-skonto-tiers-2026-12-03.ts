import { randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type OpenSet } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

const OFFER = 'Heizungstausch Sanddornhof';

/**
 * A made-up customer's draft offer whose terms carry „Skonto für Anzahlung“:
 * 2 % Skonto at 20 % Anzahlung and 5 % at 50 %, with one Titel „Heizung“ of a
 * wall unit at 4.250,00 € (19 %). Returns the offer id.
 */
async function seedSkontoOffer(world: TestWorld): Promise<string> {
  return surfaceFixture(world, 'commercial.acceptance-offer-skonto-tiers', async () => {
    const admin = createAdminClient();
    const clientId = randomUUID();
    await admin
      .from('clients')
      .insert({
        id: clientId,
        organization_id: world.orgId,
        name: `Hausverwaltung Sanddornhof ${world.runId}`,
      })
      .throwOnError();
    const title = `${OFFER} ${world.runId}`;
    const { data: offerId } = await admin
      .rpc(
        'create_offer',
        rpcArgs('create_offer', {
          p_actor_id: world.users.buero.id,
          p_organization_id: world.orgId,
          p_attempt_key: randomUUID(),
          p_title: title,
          p_client_id: clientId,
          p_site_id: null,
          p_contact_id: null,
          p_work_kind: null,
          p_work_id: null,
        }),
      )
      .throwOnError();
    if (!offerId) throw new Error('The offer fixture returned no offer.');
    const { data: offer } = await admin
      .from('offers')
      .select('valid_until, opening_text, closing_text')
      .eq('id', offerId)
      .single()
      .throwOnError();
    await admin
      .rpc(
        'update_offer',
        rpcArgs('update_offer', {
          p_actor_id: world.users.buero.id,
          p_organization_id: world.orgId,
          p_offer_id: offerId,
          p_expected_version: 1,
          p_attempt_key: randomUUID(),
          p_title: title,
          p_site_id: null,
          p_contact_id: null,
          p_recipient_client_id: null,
          p_valid_until: offer.valid_until,
          p_opening_text: offer.opening_text,
          p_closing_text: offer.closing_text,
          p_owner_user_id: world.users.buero.id,
          p_skonto_tiers: [
            { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
            { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
          ],
        }),
      )
      .throwOnError();
    await admin
      .rpc('save_offer_content', {
        p_actor_id: world.users.buero.id,
        p_organization_id: world.orgId,
        p_offer_id: offerId,
        p_expected_content_version: 1,
        p_attempt_key: randomUUID(),
        p_sections: [
          {
            title: 'Heizung',
            netCents: 425_000,
            positions: [
              {
                kind: 'free',
                name: 'Wandgerät Brennwert 24 kW',
                description: '',
                quantity: '1',
                unit: 'piece',
                unitLabel: 'Stk',
                unitPriceCents: 425_000,
                priceQuantity: 1,
                taxRateBasisPoints: 1900,
                amountCents: 425_000,
                source: null,
              },
            ],
          },
        ],
        p_totals: { netCents: 425_000, taxCents: 80_750, grossCents: 505_750, positionTypes: true },
      })
      .throwOnError();
    return offerId;
  });
}

async function skontoOffer(world: TestWorld): Promise<SurfaceDestination> {
  return { route: `/angebote/${await seedSkontoOffer(world)}`, heading: `${OFFER} ${world.runId}` };
}

/** Scrolls the header dialog to its „Skonto für Anzahlung“. */
async function showTiers(scope: Locator): Promise<void> {
  await scope.getByRole('heading', { name: 'Skonto für Anzahlung' }).scrollIntoViewIfNeeded();
}

/**
 * Types a share that does not read into the first tier: „Speichern“ then
 * stops at its „Anzahlung in %“. Each width runs this again in the same dialog.
 */
async function unreadableShare(scope: Locator): Promise<void> {
  const share = scope.getByRole('textbox', { name: 'Anzahlung in %' }).first();
  await share.fill('zwanzig');
  await scope.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(
    scope.getByText('Gib einen Prozentsatz von 0,01 bis 100 an, zum Beispiel 20 oder 2,5.'),
  ).toBeVisible();
  await expect(share).toBeFocused();
}

/**
 * werk-flow/werkflow-planning#676 of 2026-12-03: the offer header with its
 * „Skonto für Anzahlung“, the header dialog's tiers and a refused share, and
 * the preview printing them, for Admin and Büro. The header before the change
 * is `offer-adjustments-2026-11-28`.
 */
function roleCaptures(role: 'admin' | 'buero'): OpenSet['captures'] {
  const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
  const page = { role, route: '/angebote/[offerId]', destination: skontoOffer, ...both } as const;
  const header = { kind: 'dialog', opener: 'commercial.offer-header' } as const;
  return [
    { id: `${role}-skonto-kopf`, ...page, view: { kind: 'page' }, reveal: 'Skonto für Anzahlung' },
    { id: `${role}-skonto-dialog`, ...page, view: header, act: showTiers },
    { id: `${role}-skonto-fehler`, ...page, view: header, act: unreadableShare },
    {
      id: `${role}-skonto-vorschau`,
      ...page,
      view: { kind: 'dialog', opener: 'commercial.offer-preview' },
    },
  ];
}

acceptanceSet({
  id: 'offer-skonto-tiers-2026-12-03',
  captures: [...roleCaptures('admin'), ...roleCaptures('buero')],
  standalone: [],
});
