import { expect, test } from '@playwright/test';
import { expectRow } from './form-row';
import { openContractFixture } from './open-fixture';

for (const width of [375, 768, 1280]) {
  test(`at ${width}px an offer position keeps prices before costs in reading and keyboard order`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'offers', {
      stylesheet: true,
      // At the first two-column width the rail and page insets leave 456 px for the editor.
      extraCss: width === 768 ? 'form { max-width: 456px }' : '',
    });
    const editor = page.getByRole('form', { name: 'Titel und Positionen' });
    await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
    await editor.getByRole('button', { name: 'Position', exact: true }).click();
    const line = editor.getByRole('listitem', { name: 'Position 1.1', exact: true });
    const quantity = line.getByRole('textbox', { name: 'Menge' });
    const unit = line.getByRole('combobox', { name: 'Einheit' });
    const price = line.getByRole('textbox', { name: 'Einzelpreis netto' });
    const vat = line.getByRole('combobox', { name: 'MwSt.' });
    const cost = line.getByRole('textbox', { name: 'Kosten netto' });
    const markup = line.getByRole('textbox', { name: 'Aufschlag %' });
    await line.getByRole('textbox', { name: 'Bezeichnung' }).fill('Montage');
    await quantity.fill('2');
    await price.fill('72,50');
    await cost.fill('50');
    const net = line.getByText('Betrag netto: 145,00 €', { exact: true });
    const margin = line.getByText('Kosten 100,00 € · Marge 45,00 €');
    await expect(net).toBeVisible();
    await expect(margin).toBeVisible();
    const amounts = [quantity, unit, price, vat];
    const fields = [...amounts, cost, markup];
    const description = line.getByRole('textbox', { name: 'Beschreibung' });
    const picker = line.getByRole('combobox', { name: /Textbaustein/ });
    await expect(picker).toBeVisible();
    const rightEdge = (element: Element) => element.getBoundingClientRect().right;
    expect(
      await picker.evaluate(rightEdge),
      'The text block picker fits its description column',
    ).toBeLessThanOrEqual(await description.evaluate(rightEdge));
    if (width < 1024) {
      await expectRow(fields, 'stacked');
    } else {
      await expectRow(amounts, 'side by side');
      await expectRow([cost, markup], 'side by side');
      for (const [control, result] of [
        [vat, net],
        [markup, margin],
      ] as const) {
        const input = await control.boundingBox();
        const value = await result.boundingBox();
        if (!input || !value) throw new Error('Missing position control or result');
        expect(value.x).toBeGreaterThanOrEqual(input.x + input.width);
        expect(value.y + value.height / 2).toBeGreaterThan(input.y);
        expect(value.y + value.height / 2).toBeLessThan(input.y + input.height);
      }
    }
    await quantity.focus();
    for (const field of fields.slice(1)) {
      await page.keyboard.press('Tab');
      await expect(field).toBeFocused();
    }
  });
}
