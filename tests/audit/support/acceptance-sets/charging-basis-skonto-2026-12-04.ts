import { randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import type { SkontoTier } from '../../../../lib/offers/skonto-tiers';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { convertedJobNumber } from '../../../golden/support/db/order-extras';
import { createAdminClient } from '../../../golden/support/db/shared';
import { seedJob, seedProject } from '../../../golden/support/db/work';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type OpenSet } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// werk-flow/werkflow-planning#728: „Skonto für Anzahlung“ with the
// Abrechnungsgrundlage of a job and a project without an offer, and the agreed
// tiers beside the Auftragsumfang of a job converted from an accepted offer.
// Each state owns its work, named after a street no other set uses.

const TIERS: readonly SkontoTier[] = [
  { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
  { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
];
const JOB = 'Badsanierung Holunderweg';
const PROJECT = 'Neubau Holunderweg';
const ORDERED = 'Heizung Holunderweg';

/** Records a Festpreis Abrechnungsgrundlage with the tiers, as the office's save does. */
async function recordBasis(world: TestWorld, kind: 'job' | 'project', workId: string): Promise<void> {
  await createAdminClient()
    .rpc('record_work_charging_basis', {
      p_actor_id: world.users.buero.id,
      p_organization_id: world.orgId,
      p_work_kind: kind,
      p_work_id: workId,
      p_expected_version: 0,
      p_attempt_key: randomUUID(),
      p_kind: 'festpreis',
      p_ordered_by_name: 'Erika Musterfrau',
      p_ordered_on: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }),
      p_order_channel: 'telefon',
      p_note: '',
      p_fixed_price_cents: 1_248_000,
      p_fixed_price_text: 'Bad komplett nach Begehung, ohne Fliesen',
      p_skonto_tiers: [...TIERS],
    })
    .throwOnError();
}

async function basisJob(world: TestWorld): Promise<SurfaceDestination> {
  const jobNumber = await surfaceFixture(world, 'acceptance.charging-basis-skonto.job', async () => {
    const number = `HOL-${world.runId}`;
    const jobId = await seedJob({
      orgId: world.orgId,
      actorId: world.users.buero.id,
      jobNumber: number,
      title: `${JOB} ${world.runId}`,
    });
    await recordBasis(world, 'job', jobId);
    return number;
  });
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: `${JOB} ${world.runId}` };
}

async function basisProject(world: TestWorld): Promise<SurfaceDestination> {
  const projectNumber = await surfaceFixture(world, 'acceptance.charging-basis-skonto.project', async () => {
    const number = `HOLP-${world.runId}`;
    const projectId = await seedProject({
      orgId: world.orgId,
      actorId: world.users.buero.id,
      projectNumber: number,
      name: `${PROJECT} ${world.runId}`,
    });
    await recordBasis(world, 'project', projectId);
    return number;
  });
  return {
    route: `/auftraege/projekt/${encodeURIComponent(projectNumber)}`,
    heading: `${PROJECT} ${world.runId}`,
  };
}

async function orderedJob(world: TestWorld): Promise<SurfaceDestination> {
  const jobNumber = await surfaceFixture(world, 'acceptance.charging-basis-skonto.ordered', async () =>
    convertedJobNumber(world, await seedConvertedOffer(world, ORDERED, TIERS)),
  );
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: `${ORDERED} ${world.runId}` };
}

/** Opens „Abrechnungsgrundlage ändern“ at its tiers; each width runs this again on the open dialog. */
async function changeDialog(scope: Locator): Promise<Locator> {
  const page = scope.page();
  const dialog = page.getByRole('dialog', { name: 'Abrechnungsgrundlage ändern', exact: true });
  if (!(await dialog.isVisible())) await page.getByRole('button', { name: 'Ändern', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Skonto für Anzahlung' }).scrollIntoViewIfNeeded();
  return dialog;
}

/** Picks `option` in the dialog's select `field`. */
async function choose(scope: Locator, dialog: Locator, field: string, option: string): Promise<void> {
  await dialog.getByRole('combobox', { name: field }).click();
  await scope.page().getByRole('option', { name: option, exact: true }).click();
}

/**
 * A change whose first tier's share does not read, every other field filled:
 * „Speichern“ marks and focuses only „Anzahlung in %“.
 */
async function unreadableShare(scope: Locator): Promise<void> {
  const dialog = await changeDialog(scope);
  await choose(scope, dialog, 'Abrechnung', 'Festpreis');
  await dialog.getByRole('textbox', { name: 'Festpreis netto' }).fill('12.480,00');
  await dialog
    .getByRole('textbox', { name: 'Was der Festpreis umfasst' })
    .fill('Bad komplett nach Begehung, ohne Fliesen');
  await dialog.getByRole('textbox', { name: 'Beauftragt von' }).fill('Erika Musterfrau');
  await choose(scope, dialog, 'Beauftragt per', 'Telefon');
  await dialog.getByRole('textbox', { name: 'Grund der Änderung' }).fill('Kunde zahlt nur 20 % an');
  const share = dialog.getByRole('textbox', { name: 'Anzahlung in %' }).first();
  await share.fill('zwanzig');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(
    dialog.getByText('Gib einen Prozentsatz von 0,01 bis 100 an, zum Beispiel 20 oder 2,5.'),
  ).toBeVisible();
  await expect(share).toBeFocused();
}

function roleCaptures(role: 'admin' | 'buero'): OpenSet['captures'] {
  const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
  const job = { role, route: '/auftraege/[jobNumber]', destination: basisJob, ...both } as const;
  return [
    { id: `${role}-grundlage`, ...job, view: { kind: 'page' }, reveal: 'Abrechnungsgrundlage' },
    {
      id: `${role}-grundlage-aendern`,
      ...job,
      view: { kind: 'page' },
      act: async (scope) => {
        await changeDialog(scope);
      },
    },
    { id: `${role}-grundlage-fehler`, ...job, view: { kind: 'page' }, act: unreadableShare },
    {
      id: `${role}-projekt-grundlage`,
      role,
      route: '/auftraege/projekt/[projectNumber]',
      destination: basisProject,
      ...both,
      view: { kind: 'page' },
      reveal: 'Abrechnungsgrundlage',
    },
    {
      id: `${role}-auftragsumfang`,
      role,
      route: '/auftraege/[jobNumber]',
      destination: orderedJob,
      ...both,
      view: { kind: 'page' },
      reveal: 'Auftragsumfang',
    },
  ];
}

acceptanceSet({
  id: 'charging-basis-skonto-2026-12-04',
  captures: [...roleCaptures('admin'), ...roleCaptures('buero')],
  standalone: [],
});
