import { invoiceFixtureField, seedJobFinal } from '../../../golden/support/db/invoices';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

/** The set's job with its instalments and Schlussrechnungen, seeded once per world. */
async function finals(world: TestWorld): Promise<{ draftId: string; finalId: string }> {
  const value: unknown = JSON.parse(
    await surfaceFixture(world, 'acceptance.invoice-final', async () =>
      JSON.stringify(
        await seedJobFinal({
          orgId: world.orgId,
          actorId: world.users.buero.id,
          customerName: `Hausverwaltung Lindenhof GmbH Schluss ${world.runId}`,
          jobNumber: `SR-${world.runId}`,
        }),
      ),
    ),
  );
  return { draftId: invoiceFixtureField(value, 'draftId'), finalId: invoiceFixtureField(value, 'finalId') };
}

async function issuedFinal(world: TestWorld): Promise<SurfaceDestination> {
  return { route: `/rechnungen/${(await finals(world)).finalId}` };
}

async function draftFinal(world: TestWorld): Promise<SurfaceDestination> {
  return { route: `/rechnungen/${(await finals(world)).draftId}`, heading: 'Schlussrechnung' };
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

/**
 * werk-flow/werkflow-planning#649 of 2026-12-03: a Schlussrechnung's page with
 * „Abzüge“, as a draft (what the job's instalments give now) and issued (as
 * frozen), also loading. The dialog's new kind is one more option of „Art“
 * (invoice-instalments-2026-12-02). A field worker reaches no invoice route
 * (lib/testing/fixtures/invoice-final-boundaries.ts).
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const page = { role, route: '/rechnungen/[invoiceId]', view: { kind: 'page' }, ...both } as const;
  return [
    { id: `${role}-schlussrechnung-entwurf`, ...page, destination: draftFinal, reveal: 'Abzüge' },
    { id: `${role}-schlussrechnung`, ...page, destination: issuedFinal, reveal: 'Abzüge' },
    {
      id: stateCaptureId(`${role}-schlussrechnung`, 'loading'),
      ...page,
      destination: issuedFinal,
      state: 'loading',
    },
  ];
}

acceptanceSet({
  id: 'invoice-final-2026-12-03',
  captures: [...officeCaptures('admin'), ...officeCaptures('buero')],
  standalone: [],
});
