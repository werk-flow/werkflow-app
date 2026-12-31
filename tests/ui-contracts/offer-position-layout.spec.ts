import { expect, test, type Page } from '@playwright/test';
import type { OfferCostedSection } from '@/lib/offers/types';
import { showAppFonts } from '../audit/support/app-fonts';
import { appFonts } from './app-fonts';
import { expectRow } from './form-row';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function openEditor(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  // Reproduce the space the rail, the page insets and the form's column leave at each change of columns.
  const available = width === 768 ? 456 : width === 1024 ? 728 : Math.min(width - 32, 880);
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
  const ready = root.getAttribute('role') === 'form';
  const groups = root.querySelector('ol');
  return {
    width: frame.width,
    groups: Array.from(groups?.children ?? [], (group) => {
      const additions = group.lastElementChild;
      return {
        frame: bounds(group),
        title: bounds(group.firstElementChild),
        rows: Array.from(group.querySelector('ol')?.children ?? [], (line) => ({
          frame: bounds(line),
          parts: Array.from(line.children, bounds),
          amounts:
            line.children.length === 4 ? Array.from(line.lastElementChild?.children ?? [], bounds) : [],
        })),
        footer: bounds(additions),
        controls: Array.from(additions?.children ?? [], bounds),
        addButtons: Array.from(additions?.firstElementChild?.children ?? [], bounds),
      };
    }),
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

const priced = {
  kind: 'free',
  name: 'Ölkessel und Öltank demontieren und entsorgen',
  description: 'Tank 3.000 l, gereinigt übergeben. Entsorgungsnachweis inklusive.',
  positionType: { kind: 'normal' },
  quantity: '1',
  unit: 'flat_rate',
  unitPriceCents: 189000,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  cost: { amountCents: 131000, priceQuantity: 1 },
  source: null,
  priceSource: { kind: 'manuell' },
  packageSource: null,
} satisfies OfferCostedSection['positions'][number];
const twoLines: OfferCostedSection = {
  title: 'Demontage und Vorbereitung',
  positions: [
    priced,
    {
      ...priced,
      name: 'Fundament für die Außeneinheit',
      description: '',
      unitPriceCents: 74500,
      cost: { amountCents: 48000, priceQuantity: 1 },
    },
  ],
};
const varied: OfferCostedSection[] = [
  twoLines,
  {
    title: 'Wärmeerzeugung und Inbetriebnahme der Anlage im Altbau mit einer zweiten Wohneinheit',
    positions: [
      {
        ...priced,
        description:
          'Anlage sichern.\n\nVor dem Ausbau den Heizkreis entleeren und den Anschluss prüfen. '.repeat(3),
      },
      {
        ...priced,
        description: '',
        positionType: { kind: 'alternative', alternativeTo: 1 },
        unitPriceCents: 150000,
      },
      { ...priced, description: 'Reserve', positionType: { kind: 'bedarf' } },
    ],
  },
  {
    title: 'Montage',
    positions: [
      {
        ...priced,
        description: '',
        cost: null,
        source: {
          kind: 'article',
          id: '20000000-0000-4000-8000-00000000000a',
          name: 'Sicherheitsgruppe für Trinkwassererwärmer mit Absperrventil und Druckminderer',
          number: 'S-1',
          archived: true,
        },
      },
      { kind: 'text', name: 'Hinweis', description: 'Zugang zum Heizraum freihalten. '.repeat(8) },
      {
        kind: 'adjustment',
        name: 'Nachlass',
        description: '',
        adjustment: { direction: 'rabatt', scope: 'angebot', percentHundredths: 300 },
      },
      {
        kind: 'adjustment',
        name: 'Zuschlag',
        description: '',
        adjustment: { direction: 'zuschlag', scope: 'betrag', amountCents: 1500, taxRateBasisPoints: 700 },
      },
    ],
  },
];

async function openPlaceholder(page: Page, sections: OfferCostedSection[]) {
  await openContractFixture(page, 'offer-list', {
    stylesheet: true,
    heading: 'Angebote',
    extraCss: `${appFonts()} @media (min-width: 768px) { main { margin-left: 248px } }`,
  });
  await page.evaluate((content) => {
    window.offerPreviewContract.sections = content;
    window.listNavigationContract.commit('/angebote/offer-steigleitung?positionsLoading=1');
  }, sections);
  const loading = page.getByRole('status', { name: 'Positionen werden geladen', exact: true });
  await expect(loading).toBeVisible();
  await expect(loading.getByRole('listitem')).toHaveCount(
    sections.length + sections.flatMap((section) => section.positions).length,
  );
  await expect(loading.getByRole('button')).toHaveCount(0);
  await showAppFonts(page);
  return loading;
}

const drafts: [string, OfferCostedSection[]][] = [
  ['two lines', [twoLines]],
  ['wrapped descriptions and mixed line kinds', varied],
  ['an empty draft', []],
];

for (const [name, sections] of drafts) {
  test(`the draft placeholder keeps ${name}, totals, calculation and save in place`, async ({
    page,
    context,
  }) => {
    const loadingPage = await context.newPage();
    const [loading, editor] = await Promise.all([
      openPlaceholder(loadingPage, sections),
      openEditor(page, 1280),
    ]);
    await page.evaluate((content) => window.uiContractOfferContentRender?.(2, content), sections);
    await expect(editor.getByRole('listitem')).toHaveCount(
      sections.length + sections.flatMap((section) => section.positions).length,
    );
    if (sections[0] === twoLines) {
      await expect(editor.getByRole('listitem', { name: 'Position 1.2', exact: true })).toBeVisible();
    }
    for (const width of [320, 375, 768, 1024, 1280, 1920]) {
      const viewport = { width, height: 900 };
      await Promise.all([loadingPage.setViewportSize(viewport), page.setViewportSize(viewport)]);
      const layout = await loading.evaluate(positionLayout);
      await page.getByRole('main').evaluate((element, size) => {
        element.style.maxWidth = size + 'px';
      }, layout.width);
      const loaded = await editor.evaluate(positionLayout);
      expect(loaded.overflow).toBe(0);
      expect(layout, 'draft geometry at ' + width + 'px').toEqual(loaded);
    }
    await loadingPage.close();
  });
}
