import { expect, test } from '@playwright/test';
import { switchScheme } from '../../lib/testing/scheme';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A new team and a confirmed qualification show in the first frame while the
// write is open, marked unconfirmed (lib/ui/unconfirmed.ts). A refused team
// leaves with the reason at the form; an accepted confirmation stays and
// loses the marker once the refreshed workspace arrives.
test('a refused team leaves the list and shows the reason at the form', async ({ page }) => {
  await openContractFixture(page, 'team-qualifications');
  const teams = page.getByRole('region', { name: 'Teams', exact: true });
  const create = teams.getByRole('button', { name: 'Team anlegen', exact: true });
  await teams.getByRole('textbox', { name: 'Name', exact: true }).fill('Kundendienst Nord');
  await create.click();
  const savingTeam = teams
    .getByRole('status', { name: 'Team wird gespeichert', exact: true })
    .filter({ hasText: 'Kundendienst Nord' });
  await expect(savingTeam).toBeVisible();
  await expect(savingTeam).toHaveAttribute('data-unconfirmed', '');
  await expect(savingTeam).toHaveAttribute('aria-busy', 'true');
  await expect(create).toBeDisabled();
  await expectHeldWrite(page, 'create-team');
  await expect(teams.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, 'duplicate_name');
  await expect(savingTeam).toHaveCount(0);
  await expect(teams.getByRole('alert')).toHaveText('Ein aktives Team mit diesem Namen besteht bereits.');
  await expect(teams.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Kundendienst Nord');
  await expect(create).toBeEnabled();
});

test('a confirmed qualification shows at once and stays after the accepted write', async ({ page }) => {
  await openContractFixture(page, 'team-qualifications');
  const record = page
    .getByRole('region', { name: 'Qualifikationen', exact: true })
    .getByTestId('employee-capability-row');
  await expect(record).toContainText('nicht bestätigt');
  await record.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expect(record).toContainText('intern bestätigt');
  await expect(record.getByRole('status', { name: 'Wird gespeichert', exact: true })).toBeVisible();
  await expect(record.locator('[data-unconfirmed]')).toHaveCount(1);
  await expect(record.getByRole('button', { name: 'Bestätigung aufheben', exact: true })).toBeDisabled();
  await expectHeldWrite(page, 'update-employee-capability');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('Die Bestätigung wurde geändert.');
  await expect(record.getByRole('status', { name: 'Wird gespeichert', exact: true })).toHaveCount(0);
  await expect(record.locator('[data-unconfirmed]')).toHaveCount(0);
  await expect(record).toContainText('intern bestätigt');
  await expect(record.getByRole('button', { name: 'Bestätigung aufheben', exact: true })).toBeEnabled();
});

for (const width of [375, 1280]) {
  test(`long own names stay inside the page at ${width} px, with the state on the first line`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z'));
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'own-qualifications', { stylesheet: true });
    await expect(
      page.getByRole('main').getByText('Kundendienst, Wartung und Notdienst', { exact: false }),
    ).toBeVisible();
    const entries = page.getByTestId('own-qualification-card').filter({ visible: true });
    await expect(entries).toHaveCount(2);
    for (const entry of await entries.all()) {
      const name = await entry.getByText(/^(Sachkunde|Trinkwasser)/).boundingBox();
      const state = await entry.getByText('Gültig', { exact: true }).boundingBox();
      if (!name || !state) throw new Error('An entry shows no name or no state.');
      expect(name.x + name.width).toBeLessThanOrEqual(state.x);
      if (width === 375) expect(Math.abs(state.y - name.y)).toBeLessThan(4);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    if (width === 375) return;
    // Beside the sidebar of a tablet the table scrolls and is a landmark too, with a name of its own.
    await page.getByRole('main').evaluate((main) => {
      main.style.width = '520px';
    });
    await expect(
      page.getByRole('region', { name: 'Tabelle der Qualifikationen', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Meine Qualifikationen', exact: true })).toHaveCount(1);
  });

  test(`an account without a personnel file says who links it at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'own-qualifications-unlinked', { stylesheet: true });
    await expect(page.getByRole('main').getByText('Noch keine Personalakte', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('main').getByText('Gib dem Büro Bescheid, es verknüpft sie.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Meine Qualifikationen' })).toHaveCount(0);
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await page.screenshot({ path: test.info().outputPath(`ohne-akte-${width}-${scheme}.png`) });
    }
  });
}

// The table's own width at 768, 1280 and 1920 px beside the sidebar.
test('the columns keep one width while loading, with a valid entry and with a future one', async ({
  page,
}) => {
  await openContractFixture(page, 'own-qualifications-columns', { stylesheet: true });
  await expect(page.getByRole('table')).toHaveCount(3);
  await expect(page.getByRole('table').filter({ hasText: 'Noch nicht gültig' })).toHaveCount(1);
  for (const [width, name] of [
    [768, null],
    [955, 0.44],
    [1582, 0.44],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const tables = await page
      .getByRole('table')
      .evaluateAll((found) =>
        found.map((table) =>
          [...table.querySelectorAll('th')].map((head) => head.getBoundingClientRect().width),
        ),
      );
    const [loading] = tables;
    expect(tables).toEqual([loading, loading, loading]);
    if (name) expect((loading?.[0] ?? 0) / width).toBeCloseTo(name, 2);
  }
});
