import { expect, type Locator } from '@playwright/test';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// Offers of their own per role and state, so no other set or opener shares
// their names and no press of one capture empties another's job.
const TITLES = {
  admin: { open: 'Heizung Ulmenweg', drafted: 'Heizung Eschenhof', failed: 'Heizung Pappelallee' },
  buero: { open: 'Heizung Weidenring', drafted: 'Heizung Erlenpfad', failed: 'Heizung Espenhain' },
} as const;
type Role = keyof typeof TITLES;
type State = keyof (typeof TITLES)[Role];

const BUTTON = 'Alles Offene abrechnen';

/** The job an accepted offer became; a failed job has lost its customer, so no draft can be made. */
async function convertedJob(world: TestWorld, role: Role, state: State): Promise<SurfaceDestination> {
  const title = TITLES[role][state];
  const jobNumber = await surfaceFixture(world, `acceptance.invoice-from-work.${role}-${state}`, async () => {
    const admin = createAdminClient();
    const offerId = await seedConvertedOffer(world, title);
    const { data: order } = await admin
      .from('orders')
      .select('job_id')
      .eq('organization_id', world.orgId)
      .eq('offer_id', offerId)
      .single()
      .throwOnError();
    if (!order.job_id) throw new Error('The converted offer has no job.');
    const { data: job } = await admin
      .from('jobs')
      .select('job_number')
      .eq('organization_id', world.orgId)
      .eq('id', order.job_id)
      .single()
      .throwOnError();
    if (!job.job_number) throw new Error('The converted job has no number.');
    if (state === 'failed')
      await admin
        .from('jobs')
        .update({ client_id: null })
        .eq('organization_id', world.orgId)
        .eq('id', order.job_id)
        .throwOnError();
    return job.job_number;
  });
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: `${title} ${world.runId}` };
}

/** The press, once: later widths find its draft page open. */
async function pressForDraft(scope: Locator): Promise<void> {
  const draft = scope.page().getByRole('heading', { name: 'Rechnungsentwurf' });
  if (!(await draft.isVisible())) await scope.getByRole('button', { name: BUTTON }).click();
  await expect(draft).toBeVisible();
}

/** The press, once: the step is saved, its draft refused, and the sentence stays at later widths. */
async function pressForFailure(scope: Locator): Promise<void> {
  const failure = scope.getByText(/^Abrechnungsschritt 1 ist gespeichert\. Der Auftrag hat keinen Kunden\./);
  if (!(await failure.isVisible())) await scope.getByRole('button', { name: BUTTON }).click();
  await expect(failure).toBeVisible();
  await failure.evaluate((element) => element.scrollIntoView({ block: 'center' }));
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const route = '/auftraege/[jobNumber]';

/**
 * werk-flow/werkflow-planning#687 of 2026-12-03: „Alles Offene abrechnen“
 * beside „Abrechnung prüfen“ on a job with an order, the draft Rechnung it
 * opens, and the saved step when its draft fails, for Admin and Büro; the
 * assigned employee's view of the same job shows neither. Before the change
 * the section offered only „Abrechnung prüfen“.
 */
function officeCaptures(role: Role): SetCapture[] {
  return [
    {
      id: `${role}-auftrag-alles-offene`,
      role,
      route,
      view: { kind: 'page' },
      destination: (world) => convertedJob(world, role, 'open'),
      reveal: BUTTON,
      ...both,
    },
    {
      id: `${role}-rechnung-aus-allem-offenen`,
      role,
      route,
      view: { kind: 'page' },
      destination: (world) => convertedJob(world, role, 'drafted'),
      act: pressForDraft,
      ...both,
    },
    {
      id: `${role}-alles-offene-fehler`,
      role,
      route,
      view: { kind: 'page' },
      destination: (world) => convertedJob(world, role, 'failed'),
      act: pressForFailure,
      ...both,
    },
  ];
}

acceptanceSet({
  id: 'invoice-from-work-2026-12-03',
  captures: [
    ...officeCaptures('admin'),
    ...officeCaptures('buero'),
    {
      id: 'employee-auftrag-ohne-abrechnung',
      role: 'employee',
      route,
      view: { kind: 'page' },
      destination: (world) => convertedJob(world, 'admin', 'open'),
      widths: [375],
      schemes: ['light'],
    },
  ],
  standalone: [],
});
