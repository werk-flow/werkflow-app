import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle } from './open-fixture';

// An open offer page links to the work the offer became; a renumbered job or
// project reads the page again, and a change to other work does not
// (werk-flow/werkflow-planning#632, S10).

async function openLink(page: Page, kind: 'job' | 'project'): Promise<void> {
  assertWorkspaceTestLock();
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate((workKind) => {
    window.uiContractFixture = 'offer-work-link';
    window.uiContractOfferWorkKind = workKind;
  }, kind);
  await loadContractBundle(page);
  // The subscription's first join reads the page once, as after any gap.
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  expect(await refreshes(page)).toBe(1);
}

const refreshes = (page: Page) =>
  page.evaluate(() => window.uiContractServices.navigation.filter((step) => step === 'refresh').length);

async function emit(
  page: Page,
  table: 'jobs' | 'projects' | 'work_artifacts',
  row: Record<string, unknown>,
): Promise<void> {
  await page.evaluate(([changed, values]) => window.calendarContract.emit(changed, values), [
    table,
    row,
  ] as const);
  await page.clock.runFor(1_100);
}

test('a renumbered job reads the offer page again, another job or project does not', async ({ page }) => {
  await openLink(page, 'job');
  const link = page.getByRole('link', { name: 'AUF-2026-041 „Heizung Ahornweg 7“' });
  await expect(link).toHaveAttribute('href', '/auftraege/AUF-2026-041');

  await emit(page, 'jobs', { id: '96000000-0000-4000-8000-000000000009', job_number: 'AUF-2026-099' });
  await emit(page, 'projects', {
    id: '96000000-0000-4000-8000-000000000002',
    project_number: 'PRJ-2026-099',
  });
  expect(await refreshes(page)).toBe(1);

  await emit(page, 'jobs', { id: '96000000-0000-4000-8000-000000000001', job_number: 'AUF-2026-042' });
  expect(await refreshes(page)).toBe(2);
});

test('a renumbered project reads the offer page again, a job of the same id does not', async ({ page }) => {
  await openLink(page, 'project');
  await expect(page.getByRole('link', { name: 'PRJ-2026-012 „Sanierung Ahornweg 7“' })).toHaveAttribute(
    'href',
    '/auftraege/projekt/PRJ-2026-012',
  );

  await emit(page, 'jobs', { id: '96000000-0000-4000-8000-000000000002', job_number: 'AUF-2026-099' });
  await emit(page, 'projects', {
    id: '96000000-0000-4000-8000-000000000009',
    project_number: 'PRJ-2026-099',
  });
  expect(await refreshes(page)).toBe(1);

  await emit(page, 'projects', {
    id: '96000000-0000-4000-8000-000000000002',
    project_number: 'PRJ-2026-013',
  });
  expect(await refreshes(page)).toBe(2);
});

for (const [kind, column, id] of [
  ['job', 'job_id', '96000000-0000-4000-8000-000000000001'],
  ['project', 'project_id', '96000000-0000-4000-8000-000000000002'],
] as const) {
  test(`a Nachtragsangebot on a ${kind} reads its page again when a Nachweis of that ${kind} changes`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.uiContractOfferPricesExtra = true;
    });
    await openLink(page, kind);
    await emit(page, 'work_artifacts', { id: 'other', [column]: '96000000-0000-4000-8000-000000000009' });
    expect(await refreshes(page)).toBe(1);
    await emit(page, 'work_artifacts', { id: 'own', [column]: id });
    expect(await refreshes(page)).toBe(2);
  });
}

test('an offer that became a job stays as it is when a Nachweis of the job changes', async ({ page }) => {
  await openLink(page, 'job');
  await emit(page, 'work_artifacts', { id: 'own', job_id: '96000000-0000-4000-8000-000000000001' });
  expect(await refreshes(page)).toBe(1);
});
