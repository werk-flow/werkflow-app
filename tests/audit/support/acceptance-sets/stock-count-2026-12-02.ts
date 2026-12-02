import { expect, type Locator } from '@playwright/test';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type OpenSet } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';

/**
 * werk-flow/werkflow-planning#646 of 2026-12-02: a count of one Lager. „Zählen“
 * on the Lager card, the count with a counted article, the review of its
 * difference, the booked result, a booking refused because the stock changed
 * since the review, a place without stock (its opening count), and the count
 * page loading. Each capture counts its own van, so parallel captures never
 * book each other's count.
 */

/** A van of the world's organization, holding `stock` of the world's article. */
async function van(world: TestWorld, name: string, stock: number): Promise<string> {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from('inventory_locations')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('name', name)
    .eq('is_active', true)
    .maybeSingle()
    .throwOnError();
  if (existing) return existing.id;
  const { data: created } = await admin
    .from('inventory_locations')
    .insert({
      organization_id: world.orgId,
      name,
      location_type: 'vehicle',
      created_by: world.users.admin.id,
    })
    .select('id')
    .single()
    .throwOnError();
  if (stock > 0) await book(world, created.id, stock);
  return created.id;
}

/** Books stock of the world's article into a van, as a manual addition would. */
async function book(world: TestWorld, locationId: string, quantity: number): Promise<void> {
  await createAdminClient()
    .rpc(
      'record_inventory_movement',
      rpcArgs('record_inventory_movement', {
        p_organization_id: world.orgId,
        p_actor_id: world.users.admin.id,
        p_item_id: world.inventory.itemId,
        p_location_id: locationId,
        p_movement_type: 'stock_in',
        p_quantity_delta: quantity,
      }),
    )
    .throwOnError();
}

/** The open count of a van, started as „Zählen“ starts it. */
const countOf =
  (name: string, stock: number) =>
  async (world: TestWorld): Promise<SurfaceDestination> => {
    const { data: countId } = await createAdminClient()
      .rpc(
        'start_inventory_stock_count',
        rpcArgs('start_inventory_stock_count', {
          p_organization_id: world.orgId,
          p_actor_id: world.users.admin.id,
          p_location_id: await van(world, name, stock),
        }),
      )
      .throwOnError();
    return { route: `/inventar/zaehlung/${countId}`, heading: name };
  };

/** Counts the world's article two more than its stock, so every run shows a difference. */
async function countTwoMore(scope: Locator, world: TestWorld): Promise<void> {
  const field = scope.getByRole('textbox', {
    name: `${world.inventory.itemName}: gezählte Menge`,
    exact: true,
  });
  const stockText = await scope
    .getByText(/Bestand [\d.,]+/)
    .first()
    .textContent();
  const onHand = Number(
    (/Bestand ([\d.,]+)/.exec(stockText ?? '')?.[1] ?? '0').replace('.', '').replace(',', '.'),
  );
  await field.fill(String(onHand + 2).replace('.', ','));
  await field.blur();
  await expect(scope.getByText('nicht gezählt', { exact: false })).toHaveCount(0);
}

// A capture's later scheme or width may find the page where the act left it.
async function review(scope: Locator, world: TestWorld): Promise<void> {
  if (await scope.getByRole('heading', { name: 'Differenzen prüfen', exact: true }).isVisible()) return;
  await countTwoMore(scope, world);
  await scope.getByRole('button', { name: 'Differenzen prüfen', exact: true }).click();
  await expect(scope.getByRole('heading', { name: 'Differenzen prüfen', exact: true })).toBeVisible();
}

async function booked(scope: Locator, world: TestWorld): Promise<void> {
  if (await scope.getByRole('heading', { name: 'Ergebnis', exact: true }).isVisible()) return;
  await review(scope, world);
  await scope.getByRole('button', { name: 'Zählung buchen', exact: true }).click();
  await expect(scope.getByRole('heading', { name: 'Ergebnis', exact: true })).toBeVisible();
}

/** Stock arrives in the van after the review: the booking names the article and shows the review again. */
async function changedSinceReview(scope: Locator, world: TestWorld): Promise<void> {
  if (await scope.getByText('hat sich seit der Prüfung geändert', { exact: false }).first().isVisible())
    return;
  await review(scope, world);
  const { data: location } = await createAdminClient()
    .from('inventory_locations')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('name', CHANGED_VAN)
    .single()
    .throwOnError();
  await book(world, location.id, 1);
  await scope.getByRole('button', { name: 'Zählung buchen', exact: true }).click();
  await expect(scope.getByText('hat sich seit der Prüfung geändert', { exact: false }).first()).toBeVisible();
}

const CHANGED_VAN = 'Transporter Prüfung';

function stockCountCaptures(): OpenSet {
  const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
  const page = { kind: 'page' } as const;
  const route = '/inventar/zaehlung/[countId]' as const;
  return {
    id: 'stock-count-2026-12-02',
    captures: [
      {
        id: 'admin-lager-zaehlen',
        role: 'admin',
        route: '/inventar',
        view: page,
        destination: async () => ({ route: '/inventar?tab=locations' }),
        reveal: 'Artikel in diesem Lager:',
        ...both,
      },
      {
        id: 'admin-zaehlung-eingabe',
        role: 'admin',
        route,
        view: page,
        destination: countOf('Transporter Eingabe', 12),
        act: countTwoMore,
        ...both,
      },
      {
        id: 'buero-zaehlung-pruefen',
        role: 'buero',
        route,
        view: page,
        destination: countOf('Transporter Büro', 12),
        act: review,
        ...both,
      },
      {
        id: 'admin-zaehlung-gebucht',
        role: 'admin',
        route,
        view: page,
        destination: countOf('Transporter Buchung', 12),
        act: booked,
        ...both,
      },
      {
        id: 'admin-zaehlung-geaendert',
        role: 'admin',
        route,
        view: page,
        destination: countOf(CHANGED_VAN, 12),
        act: changedSinceReview,
        ...both,
      },
      {
        id: 'admin-zaehlung-leer',
        role: 'admin',
        route,
        view: page,
        destination: countOf('Transporter Leer', 0),
        ...both,
      },
      {
        id: 'admin-zaehlung-loading',
        role: 'admin',
        route,
        view: page,
        destination: countOf('Transporter Laden', 12),
        state: 'loading',
        ...both,
      },
    ],
    standalone: [],
  };
}

acceptanceSet(stockCountCaptures());
