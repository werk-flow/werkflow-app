import { expect, test } from '@playwright/test';
import { MATERIAL_UNRESERVED_LABEL } from '@/lib/dispatch/readiness';
import { boardCell, card, openCalendarContract } from './calendar-views-support';

test('a time collision marks both visits, never their adjacent neighbour, and keeps the full facts one press away', async ({
  page,
}) => {
  await openCalendarContract(page, 'calendar-board');
  await page.getByRole('button', { name: 'Gleichzeitige Termine' }).click();
  const summary = page.getByRole('status', { name: 'Wochenübersicht' });
  const team = page.getByRole('button', { name: /Ohne Team/ });
  await expect(summary).toContainText('2 Konflikte');
  await team.click();
  await expect(summary).not.toContainText('Konflikt');
  await expect(summary).toContainText('6 Einsätze');
  await team.click();
  const first = card(page, 'Heizung im Dachgeschoss');
  const second = card(page, 'Zähler tauschen');
  const cell = boardCell(page, 'r1', '2026-09-08');
  await expect(cell).toHaveAccessibleName(/Überschneidung 10:00–11:00/);
  await expect(first).toHaveAttribute('data-visit-family', 'problem');
  await expect(second).toHaveAttribute('data-visit-family', 'problem');
  await expect(card(page, 'Wartung')).toHaveAttribute('data-visit-family', 'waiting');
  await expect(card(page, 'Baustelle')).toHaveAttribute('data-visit-family', 'running');
  await expect(first).toContainText(MATERIAL_UNRESERVED_LABEL);
  await page.setViewportSize({ width: 768, height: 900 });
  const material = first.getByText(MATERIAL_UNRESERVED_LABEL, { exact: true });
  await expect(material).toBeVisible();
  expect(
    await material.evaluate((element) => {
      const button = element.closest('button');
      return button && element.getBoundingClientRect().right <= button.getBoundingClientRect().right;
    }),
  ).toBe(true);
  await page.getByRole('button', { name: 'Kompakte Zeilen' }).click();
  await expect(first).toHaveAccessibleName(
    /Heizung im Dachgeschoss kontrollieren.*09:00–11:00.*Konflikt.*Rückfrage/,
  );
  await expect(first.getByText('09:00 – 11:00', { exact: true })).toBeVisible();
  await expect(first.getByText(/Wohnungsbaugesellschaft/)).toBeVisible();
  const title = first.getByText('Heizung im Dachgeschoss kontrollieren', { exact: true });
  await expect(title).toHaveCSS('text-overflow', 'ellipsis');
  await expect(cell.getByText('Über\u00adschnei\u00addung')).toBeVisible();
  const interval = cell.getByText('10:00–11:00', { exact: true });
  await expect(interval).toHaveCSS('white-space', 'nowrap');
  const warning = await interval.boundingBox();
  const bounds = await first.boundingBox();
  if (!warning || !bounds) throw new Error('Missing collision or card');
  expect(warning.y + warning.height).toBeLessThanOrEqual(bounds.y);
  await first.press('Enter');
  const details = page.getByRole('dialog');
  await expect(details).toContainText(MATERIAL_UNRESERVED_LABEL);
  await expect(details).toContainText('Rückfrage');
  await expect(details).toContainText('Wohnungsbaugesellschaft am Mühlenbach');
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
  await page.getByRole('button', { name: 'Telefonansicht' }).click();
  await expect(first).toHaveAccessibleName(/09:00–11:00.*Konflikt/);
  await expect(first.getByText('09:00–11:00', { exact: true })).toBeVisible();
  await expect(second).toHaveAccessibleName(/Konflikt/);
  const thursday = page.getByRole('region', { name: 'Do 10.9.', exact: true });
  await expect(thursday.getByRole('button', { name: /Nachtschicht.*Konflikt/ })).toBeVisible();
  await expect(thursday.getByRole('button', { name: /Frühdienst.*Konflikt/ })).toBeVisible();
  await expect(first.getByText('Konflikt', { exact: true })).toBeVisible();
});
