import { ROLE_NAMES } from '../../../../lib/ui/nav-names';
import { seedJob } from '../../../golden/support/db/work';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { stateCaptureId } from '../acceptance-state-plan';
import { ensureAuditBasket, ensureJobBasket } from '../order-fixtures';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// werk-flow/werkflow-planning#944: a received IDS basket waits on „Bestellungen“
// and on its Auftrag, and its page takes it over as an order or discards it.
// Plain, from registry components, under the UI freeze. „Bestellungen“ and the
// Auftrag before the change are the same captures on the base, which has no basket.

const JOB_TITLE = 'Bad Warenkorbweg';

async function ordersWithBasket(world: TestWorld): Promise<SurfaceDestination> {
  await ensureAuditBasket(world);
  return { route: '/inventar?tab=orders', heading: ROLE_NAMES['/inventar'].office };
}

async function employeeInventoryWithBasket(world: TestWorld): Promise<SurfaceDestination> {
  return { ...(await ordersWithBasket(world)), heading: ROLE_NAMES['/inventar'].field };
}

async function jobWithBasket(world: TestWorld): Promise<SurfaceDestination> {
  const jobNumber = `WK-${world.runId.slice(0, 8)}`;
  const jobId = await surfaceFixture(world, 'inventory.ids-basket-job', () =>
    seedJob({ orgId: world.orgId, actorId: world.users.admin.id, jobNumber, title: JOB_TITLE }),
  );
  await ensureJobBasket(world, jobId);
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: JOB_TITLE };
}

const BOTH = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

const officeCaptures = (role: 'admin' | 'buero'): SetCapture[] => [
  {
    id: `${role}-warenkorb`,
    role,
    route: '/inventar/warenkoerbe/[basketId]',
    view: { kind: 'page' },
    ...BOTH,
  },
  {
    id: `${role}-bestellungen`,
    role,
    route: '/inventar',
    view: { kind: 'page' },
    destination: ordersWithBasket,
    ...BOTH,
  },
  {
    id: `${role}-auftrag`,
    role,
    route: '/auftraege/[jobNumber]',
    view: { kind: 'page' },
    destination: jobWithBasket,
    reveal: 'Warenkorb von Rohrhandel Weserland wartet auf Übernahme',
    ...BOTH,
  },
];

acceptanceSet({
  id: 'ids-basket-takeover-2026-12-11',
  captures: [
    ...officeCaptures('admin'),
    ...officeCaptures('buero'),
    {
      id: stateCaptureId('admin-warenkorb', 'loading'),
      role: 'admin',
      route: '/inventar/warenkoerbe/[basketId]',
      view: { kind: 'page' },
      state: 'loading',
      ...BOTH,
    },
    {
      id: 'admin-verwerfen',
      role: 'admin',
      route: '/inventar/warenkoerbe/[basketId]',
      view: { kind: 'dialog', opener: 'inventory.ids-basket-discard' },
      ...BOTH,
    },
    // An employee has no „Bestellungen“ and no basket line on the Auftrag.
    {
      id: 'employee-inventar',
      role: 'employee',
      route: '/inventar',
      view: { kind: 'page' },
      destination: employeeInventoryWithBasket,
      widths: [375],
      schemes: ['light'],
    },
  ],
  standalone: [],
});
