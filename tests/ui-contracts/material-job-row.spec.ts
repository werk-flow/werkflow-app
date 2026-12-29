import { expect, test } from '@playwright/test';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { openContractFixture } from './open-fixture';

test('bookings and warehouse share a line when the office row has room', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openContractFixture(page, 'material-use', { stylesheet: true });
  const row = page.getByTestId('job-material-line');
  const booked = row.getByText(/2 Stück entnommen/);
  const origin = row.getByText('Material · Lager: Hauptlager', { exact: true });
  await expect(booked).toBeVisible();
  await expect(origin).toBeVisible();
  const top = await booked.evaluate((element) => element.getBoundingClientRect().top);
  expect(await origin.evaluate((element) => element.getBoundingClientRect().top)).toBe(top);
});

test('office material shows the plan once beside the status and keeps each booked amount distinct', async ({
  page,
}) => {
  await openContractFixture(page, 'material-use', { stylesheet: true });
  const row = page.getByTestId('job-material-line');
  await page.evaluate((event) => {
    window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((line) => ({
      ...line,
      unit: 'meter',
      plannedQuantity: 2.125,
      takenQuantity: 0.625,
      usedQuantity: 0.125,
      returnedQuantity: 0.25,
      billableQuantity: 0.001,
      status: 'partially_taken',
    }));
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);

  await expect(row.getByText('2,125 m', { exact: true })).toBeVisible();
  await expect(row.getByText('Teilweise entnommen', { exact: true })).toBeVisible();
  await expect(
    row.getByText(
      /0,625 Meter entnommen · 0,125 Meter verbraucht · 0,25 Meter zurück · 0,25 Meter noch offen/,
    ),
  ).toBeVisible();
  await expect(row.getByText('Abrechenbar 0,001 Meter', { exact: true })).toBeVisible();
  await expect(row).not.toContainText('2,125 Meter');

  await page.evaluate((event) => {
    window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((line) => ({
      ...line,
      isUnplanned: true,
      plannedQuantity: 0,
      status: 'taken',
    }));
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  await expect(row.getByText('Direkt entnommen', { exact: true })).toBeVisible();
  await expect(row.getByText('0,625 m', { exact: true })).toBeVisible();
  await expect(row.getByText(/0,625 Meter entnommen/)).toBeVisible();
  await expect(row).not.toContainText('Bedarf');
});

test('a reservation leaves the movement, warning, locations and partial delivery visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await openContractFixture(page, 'material-use', { stylesheet: true });
  const row = page.getByTestId('job-material-line');
  await page.evaluate((event) => {
    window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((line) => ({
      ...line,
      unit: 'meter',
      plannedQuantity: 6,
      reservationShortened: true,
      reservations: [
        { locationId: 'contract-location', quantity: 1.125 },
        { locationId: 'archived', quantity: 2 },
      ],
      status: 'partially_taken',
      order: {
        orderId: 'pipe',
        supplierName: 'Haustechnik Muster',
        state: 'teilweise_geliefert',
        orderedQuantity: 6,
        receivedQuantity: 2.625,
      },
    }));
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  await expect(row.getByText('Reservierung gekürzt', { exact: true })).toBeVisible();
  await expect(row.getByText(/Teilweise entnommen · Material · Lager: Hauptlager/)).toBeVisible();
  await expect(row.getByText(/Reserviert: 1,125 m in Hauptlager, 2 m in Archiviertes Lager/)).toBeVisible();
  await expect(
    row.getByText(/Haustechnik Muster · Teilweise geliefert · 2,625 von 6 Meter geliefert/),
  ).toBeVisible();
  const order = row.getByRole('link', { name: 'Bestellung öffnen', exact: true });
  await expect(order).toBeVisible();
  await expect(order).toHaveAttribute('href', '/inventar/bestellungen/pipe');
  expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});
