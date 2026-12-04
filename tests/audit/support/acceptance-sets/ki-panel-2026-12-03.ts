import { expect, type Locator } from '@playwright/test';
import { kiJobFor, kiOrganizationFor, type KiRole } from '../../../golden/support/db/ki';
import { KI_REPLAY, askKiPanel, kiPanel } from '../../../golden/support/steps/ki';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#540 of 2026-12-03: „Mit KI zusammenfassen“ on the
 * job page, the WerkFlow KI panel it opens with the summary of the job, and the
 * same panel as a full-screen sheet on a phone. The job page before the change
 * are the `auftrag` and `handwerker-auftrag` visual references.
 */
const jobPage = async (world: TestWorld) => {
  const job = await kiJobFor(await kiOrganizationFor(world));
  return { route: `/auftraege/${job.number}` };
};

const account = (role: KiRole) => async (world: TestWorld) => {
  const ki = await kiOrganizationFor(world);
  return { user: ki.users[role], organizationId: ki.organizationId };
};

/** Opens the panel on a new chat: the first contact and the page's task. */
async function openedPanel(scope: Locator): Promise<void> {
  const page = scope.page();
  if (await kiPanel(page).isVisible()) return;
  await page.getByRole('button', { name: KI_REPLAY.panelButton, exact: true }).click();
  await expect(kiPanel(page).getByRole('button', { name: KI_REPLAY.panelTask, exact: true })).toBeVisible();
}

/** Opens the panel and asks the job's summary once; a later width keeps the open panel. */
async function askedPanel(scope: Locator): Promise<void> {
  const page = scope.page();
  if (!(await kiPanel(page).isVisible())) await askKiPanel(page);
}

acceptanceSet({
  id: 'ki-panel-2026-12-03',
  captures: [
    {
      id: 'admin-auftrag-mit-ki-knopf',
      role: 'admin',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page' },
      destination: jobPage,
      account: account('admin'),
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
    {
      id: 'admin-auftrag-ki-panel-neu',
      role: 'admin',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page' },
      destination: jobPage,
      act: openedPanel,
      account: account('admin'),
      widths: [1280],
      schemes: ['light', 'dark'],
    },
    {
      id: 'admin-auftrag-ki-panel',
      role: 'admin',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page' },
      destination: jobPage,
      act: askedPanel,
      account: account('admin'),
      widths: [1280],
      schemes: ['light', 'dark'],
    },
    {
      id: 'mitarbeiter-auftrag-ki-blatt',
      role: 'employee',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page' },
      destination: jobPage,
      act: askedPanel,
      account: account('employee'),
      widths: [375],
      schemes: ['light', 'dark'],
    },
  ],
  standalone: [],
});
