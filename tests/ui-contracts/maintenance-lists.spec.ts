import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

const list = (page: Page, name: 'Fälligkeiten' | 'Pläne' | 'Verträge') =>
  page.getByRole('region', { name, exact: true });

// A due row and a contract render stacked and as a table row; the stylesheet shows the one the width fits.
const shown = (page: Page, testId: string, text: string) =>
  page.getByTestId(testId).filter({ hasText: text, visible: true });

for (const width of [375, 1280])
  test(`every Wartung row keeps its text and buttons inside the page at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'maintenance-lists', { stylesheet: true });
    await page.getByRole('button', { name: 'Laden', exact: true }).click();
    await expect(shown(page, 'maintenance-due-row', '12.11.2037')).toBeVisible();

    const outside = await page.getByRole('main').evaluate((main) => {
      const edge = main.getBoundingClientRect();
      return [...main.querySelectorAll('p, dt, dd, td, button, a, [data-slot="list-row"]')]
        .filter((element) => element.checkVisibility())
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const holder = element.closest('td')?.getBoundingClientRect() ?? edge;
          return box.right > holder.right + 1 || element.scrollWidth > element.clientWidth + 1;
        })
        .filter((element) => getComputedStyle(element).display !== 'inline')
        .map((element) => element.textContent);
    });
    expect(outside, 'content that leaves its row or cell').toEqual([]);
  });

test('a due row says its state, its overdue mark and its one next step', async ({ page }) => {
  await openContractFixture(page, 'maintenance-lists', { stylesheet: true });
  await page.getByRole('button', { name: 'Laden', exact: true }).click();

  // The phone and the table each draw their own rows.
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const overdue = shown(page, 'maintenance-due-row', '12.11.2037');
    await expect(overdue.getByText('Überfällig', { exact: true })).toBeVisible();
    await expect(overdue.getByRole('button')).toHaveText(['Auftrag anlegen']);

    const unplanned = shown(page, 'maintenance-due-row', '03.12.2037');
    await expect(unplanned.getByText('Überfällig', { exact: true })).toHaveCount(0);
    await expect(unplanned.getByText('Auftrag AUF-2037-10042', { exact: true })).toBeVisible();
    await expect(unplanned.getByRole('button')).toHaveText(['Termin planen', 'Weitere Aktionen']);

    const parked = shown(page, 'maintenance-due-row', '17.12.2037');
    await expect(parked.getByText('Geparkt', { exact: true })).toBeVisible();
    await expect(parked.getByRole('button')).toHaveText(['Weitere Aktionen']);

    const saving = shown(page, 'maintenance-due-row', '10.12.2037');
    await expect(saving.getByRole('button', { name: 'Abschließen', exact: true })).toBeDisabled();
    await expect(saving.getByRole('button', { name: 'Weitere Aktionen', exact: true })).toBeDisabled();
    await expect(saving.getByRole('status', { name: 'Änderungen werden übernommen' })).toBeVisible();
  }
});

test('a contract leads to its page and one being saved leads nowhere', async ({ page }) => {
  await openContractFixture(page, 'maintenance-lists', { stylesheet: true });

  // The table and the phone each draw their own rows.
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    const contract = shown(page, 'maintenance-coverage-row', 'WV-2037-1009');
    await expect(contract.getByRole('link')).toHaveAttribute(
      'href',
      '/service/wartung/vertraege/WV-2037-1009',
    );
    await expect(contract.getByText('2 laufende Pläne')).toBeVisible();
    const everywhere = shown(page, 'maintenance-coverage-row', 'WV-2037-1010');
    await expect(everywhere.getByText('Alle Einsatzorte')).toBeVisible();
    await expect(everywhere.getByText('Kein laufender Plan')).toBeVisible();
    // Without a date the row says so once.
    await expect(everywhere.getByText('Frist nicht festgelegt', { exact: true })).toBeVisible();
    await expect(everywhere).not.toContainText('Nicht festgelegt');

    const saving = list(page, 'Verträge').locator('[data-pending-row]').filter({ visible: true });
    await expect(saving).toHaveCount(1);
    await expect(saving).toHaveAttribute('aria-busy', 'true');
    await expect(saving.getByRole('link')).toHaveCount(0);
    await expect(saving.getByRole('button')).toHaveCount(0);
  }
});

test('a plan offers the steps of its state, and one being saved offers none', async ({ page }) => {
  await openContractFixture(page, 'maintenance-lists', { stylesheet: true });
  const steps = async (number: string, expected: string[]) =>
    expect(shown(page, 'maintenance-plan-card', number).getByRole('button')).toHaveText(expected);
  await steps('WPL-2037-1042', ['Überarbeiten', 'Vertrag zuordnen', 'Pausieren', 'Beenden']);
  await steps('WPL-2037-1043', ['Überarbeiten', 'Vertrag zuordnen', 'Aktivieren', 'Beenden']);
  await steps('WPL-2037-1044', ['Überarbeiten', 'Vertrag zuordnen', 'Fortsetzen', 'Beenden']);
  await steps('WPL-2037-1045', ['Archivieren']);

  const saving = list(page, 'Pläne').locator('[data-pending-row]');
  await expect(saving).toHaveAttribute('aria-busy', 'true');
  await expect(saving.getByRole('button')).toHaveCount(0);
});
