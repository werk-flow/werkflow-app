import { expect, test, type Page } from '@playwright/test';
import { showAppFonts } from '../audit/support/app-fonts';
import { appFonts } from './app-fonts';
import { expectRow } from './form-row';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function openEditor(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  // Reproduce the space left by the rail and page insets at each change of columns.
  const available = width === 768 ? 456 : width === 1024 ? 728 : width - 32;
  await openContractFixture(page, 'offers', {
    stylesheet: true,
    extraCss: `${appFonts()} main { max-width: ${available}px }`,
  });
  await showAppFonts(page);
  return page.getByRole('form', { name: 'Titel und Positionen' });
}

test('Kalkulation follows Titel und Positionen one heading level deeper', async ({ page }) => {
  const editor = await openEditor(page, 1280);
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  const title = editor.getByRole('heading', { name: 'Titel und Positionen', exact: true, level: 3 });
  const panel = editor.getByRole('region', { name: 'Kalkulation', exact: true });
  const calculation = panel.getByRole('heading', { name: 'Kalkulation', exact: true, level: 4 });
  await expect(title.or(calculation)).toHaveText(['Titel und Positionen', 'Kalkulation']);
  const bottom = (element: Element) => element.getBoundingClientRect().bottom;
  const top = (element: Element) => element.getBoundingClientRect().top;
  expect((await editor.getByRole('list').evaluate(top)) - (await title.evaluate(bottom))).toBe(14);
  const note = panel.getByText('Nur für das Büro. Das Angebot zeigt keine Kosten.', { exact: true });
  expect((await note.evaluate(top)) - (await calculation.evaluate(bottom))).toBe(14);
});

for (const width of [320, 375, 1280]) {
  test(`at ${width}px totals and a failed save stay in the offer form column`, async ({ page }) => {
    const editor = await openEditor(page, width);
    await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
    const title = editor.getByRole('textbox', { name: 'Titel 1' });
    await title.fill('Wartung');
    const save = editor.getByRole('button', { name: 'Speichern', exact: true });
    const totals = editor.getByRole('region', { name: 'Summen', exact: true });
    const calculation = editor.getByRole('region', { name: 'Kalkulation', exact: true });
    const rect = (element: Element) => {
      const { top, bottom, left, right, width, height } = element.getBoundingClientRect();
      return { top, bottom, left, right, width, height };
    };
    const column = await editor.evaluate(rect);
    const sums = await totals.evaluate(rect);
    const panel = await calculation.evaluate(rect);
    const button = await save.evaluate(rect);
    expect(column.width).toBe(Math.min(width - 32, 880));
    expect(sums.right).toBe(column.right);
    expect(panel.top - sums.bottom).toBe(30);
    expect(button.right).toBe(column.right);
    expect(button.height).toBe(width < 768 ? 52 : 36);
    if (width < 768) expect(button.left).toBe(column.left);
    expect(button.top - panel.bottom).toBe(28 + 1 + 16);

    await save.press('Enter');
    await expectHeldWrite(page, 'save-offer-content');
    await expect(save).toHaveAttribute('aria-busy', 'true');
    await answerHeldWrite(page, 'save_failed');
    const failure = editor.getByRole('alert');
    await expect(failure).toBeInViewport({ ratio: 1 });
    const message = await failure.evaluate(rect);
    expect(message.top - (await calculation.evaluate(rect)).bottom).toBe(16);
    const actions = editor.locator('[data-pattern-region="actions"]');
    expect((await actions.evaluate(rect)).top - message.bottom).toBe(28);
    await expect(actions.getByRole('button')).toHaveText('Speichern');
    await expect(title).toHaveValue('Wartung');
    await expect(save).toBeEnabled();
  });
}

test('at 1024px a wrapped cost label keeps the cost and markup inputs level', async ({ page }) => {
  const editor = await openEditor(page, 1024);
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(2, [
      {
        title: 'Material',
        positions: [
          {
            kind: 'free',
            name: 'Schraube',
            description: '',
            positionType: { kind: 'normal' },
            quantity: '1000',
            unit: 'piece',
            unitPriceCents: 5000,
            priceQuantity: 1000,
            taxRateBasisPoints: 1900,
            cost: { amountCents: 3000, priceQuantity: 1000 },
            source: null,
            priceSource: { kind: 'manuell' },
            packageSource: null,
          },
        ],
      },
    ]),
  );
  const line = editor.getByRole('listitem', { name: 'Position 1.1', exact: true });
  const cost = line.getByRole('textbox', { name: 'Kosten netto je 1000' });
  const markup = line.getByRole('textbox', { name: 'Aufschlag %' });
  await expect(cost).toBeVisible();
  const top = (element: Element) => element.getBoundingClientRect().top;
  expect(await cost.evaluate(top)).toBe(await markup.evaluate(top));
  await markup.fill('1000');
  await expect(markup).toHaveAttribute('aria-invalid', 'true');
  expect(await cost.evaluate(top)).toBe(await markup.evaluate(top));
});

for (const width of [375, 768, 1024, 1280]) {
  test(`at ${width}px an offer position keeps prices before costs in reading and keyboard order`, async ({
    page,
  }) => {
    const editor = await openEditor(page, width);
    await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
    await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Heizung');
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

    const inputWidth = (element: Element) => element.getBoundingClientRect().width;
    const before = await quantity.evaluate(inputWidth);
    expect(await cost.evaluate(inputWidth)).toBe(before);
    await quantity.fill('1,2345');
    await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(quantity).toBeFocused();
    await expect(quantity).toHaveAttribute('aria-invalid', 'true');
    await expect(line.getByRole('alert')).toBeVisible();
    expect(await quantity.evaluate(inputWidth)).toBe(before);
    expect(await cost.evaluate(inputWidth)).toBe(before);
  });
}

function positionLayout(root: Element) {
  const frame = root.getBoundingClientRect();
  const bounds = (element: Element | null | undefined) => {
    if (!element) throw new Error('Missing part of the offer editor');
    const { top, width, height, left } = element.getBoundingClientRect();
    return [left - frame.left, top - frame.top, width, height];
  };
  const list = root.querySelector('ol ol');
  const ready = root.getAttribute('role') === 'form';
  const fields = list?.firstElementChild;
  const additions = list?.nextElementSibling;
  return {
    width: frame.width,
    title: bounds(list?.previousElementSibling),
    first: bounds(fields),
    lineParts: Array.from(fields?.children ?? [], bounds),
    amounts: Array.from(fields?.lastElementChild?.children ?? [], bounds),
    second: bounds(list?.lastElementChild),
    additions: bounds(additions),
    controls: Array.from(additions?.children ?? [], bounds),
    addButtons: Array.from(additions?.firstElementChild?.children ?? [], bounds),
    totals: bounds(ready ? root.querySelector('[aria-label="Summen"]') : root.children[1]),
    calculation: bounds(
      ready ? root.querySelector('[aria-labelledby="offer-calculation-title"]') : root.children[2],
    ),
    save: bounds(
      ready
        ? root.querySelector('[data-pattern-region="actions"] button')
        : root.lastElementChild?.firstElementChild,
    ),
    overflow: root.scrollWidth - root.clientWidth,
  };
}

test('the draft placeholder keeps the two lines, totals, calculation and save in place', async ({ page }) => {
  await openContractFixture(page, 'offer-list', {
    stylesheet: true,
    heading: 'Angebote',
    extraCss: `${appFonts()} @media (min-width: 768px) { main { margin-left: 248px } }`,
  });
  await page.evaluate(() =>
    window.listNavigationContract.commit('/angebote/offer-steigleitung?positionsLoading=1'),
  );
  const loading = page.getByRole('status', { name: 'Positionen werden geladen', exact: true });
  await expect(loading.getByRole('listitem')).toHaveCount(3);
  await expect(loading.getByRole('button')).toHaveCount(0);
  await showAppFonts(page);
  const placeholders = [];
  for (const width of [320, 375, 768, 1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    placeholders.push({ width, layout: await loading.evaluate(positionLayout) });
  }

  const editor = await openEditor(page, 1280);
  await page.evaluate(() => {
    window.uiContractOfferContentRender?.(2, [
      {
        title: 'Demontage und Vorbereitung',
        // The long draft's first group. At tablet width only the first description grows past the minimum.
        positions: ['Ölkessel und Öltank demontieren und entsorgen', 'Fundament für die Außeneinheit'].map(
          (name, index) => ({
            kind: 'free',
            name,
            description:
              index === 0 ? 'Tank 3.000 l, gereinigt übergeben. Entsorgungsnachweis inklusive.' : '',
            positionType: { kind: 'normal' },
            quantity: '1',
            unit: 'flat_rate',
            unitPriceCents: index === 0 ? 189000 : 74500,
            priceQuantity: 1,
            taxRateBasisPoints: 1900,
            cost: { amountCents: index === 0 ? 131000 : 48000, priceQuantity: 1 },
            source: null,
            priceSource: { kind: 'manuell' },
            packageSource: null,
          }),
        ),
      },
    ]);
  });
  await expect(editor.getByRole('listitem', { name: 'Position 1.2', exact: true })).toBeVisible();
  for (const { width, layout } of placeholders) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('main').evaluate((element, size) => {
      element.style.maxWidth = size + 'px';
    }, layout.width);
    const loaded = await editor.evaluate(positionLayout);
    expect(loaded.overflow).toBe(0);
    expect(layout, 'draft geometry at ' + width + 'px').toEqual(loaded);
  }
});
