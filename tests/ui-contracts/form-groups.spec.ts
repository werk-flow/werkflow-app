import { expect, test, type Page } from '@playwright/test';
import { layoutFindings } from '../../lib/testing/drift/layout-measure';
import { arrangementAt, type Layout } from '../../lib/testing/drift/layouts';
import { inScope, outermostPatterns } from '../../lib/testing/drift/patterns';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The page of independent forms (FormGroupsLayout) and the fields every form shares, on the example of
// foundation-form.tsx.

/** A page of forms that save on their own: one form pattern, its groups in the fields, no actions of the page. */
const GROUPS_ROWS = { rows: ['header', 'fields'], components: { fields: ['form-group'] } } as const;
const GROUPS = { pattern: 'form', 375: GROUPS_ROWS, 1280: GROUPS_ROWS } as const satisfies Layout;

async function openGroups(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zeiterfassung');
}

/** Where the matching parts of the groups stand in the form, in reading order, wherever the page is scrolled to. */
const places = (page: Page, selector: string) =>
  page
    .getByRole('main')
    .locator('[data-pattern="form"] > [data-page-body] [data-pattern-region="fields"]')
    .evaluate((fields, parts) => {
      const from = fields.getBoundingClientRect();
      return [...fields.querySelectorAll(parts)].map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x - from.x, y - from.y, width, height].map(Math.round);
      });
    }, selector);

const bottom = (place: readonly number[] | undefined): number => (place?.[1] ?? 0) + (place?.[3] ?? 0);

for (const width of [375, 1280, 1920] as const) {
  test(`at ${width} px the page of groups keeps its layout, one filled button and its places in every state`, async ({
    page,
  }) => {
    await openGroups(page, width);
    const arrangement = arrangementAt(GROUPS, width);
    const layoutProblemsNow = () =>
      inScope(page, 'main', async () => {
        expect(await outermostPatterns(page)).toEqual(['form']);
        return (await layoutFindings(page, { pattern: 'form', arrangement, selected: false })).map(
          ({ found }) => found,
        );
      });
    expect(await layoutProblemsNow()).toEqual([]);
    const main = page.getByRole('main');
    await expect(main.locator('form form')).toHaveCount(0);
    await expect(main.locator('[data-slot="form-group"]')).toHaveCount(4);
    expect(await main.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

    const rule = page.getByRole('form', { name: 'Pausenregel' });
    const region = page.getByRole('form', { name: 'Feiertagskalender' });
    const filled = rule.getByRole('button', { name: 'Zeiterfassung speichern' });
    const outlined = region.getByRole('button', { name: 'Feiertagskalender speichern' });
    const colour = await filled.evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(
      await main
        .getByRole('button')
        .evaluateAll(
          (nodes, fill) => nodes.filter((node) => getComputedStyle(node).backgroundColor === fill).length,
          colour,
        ),
    ).toBe(1);
    await expect(filled).toHaveCSS('height', width === 375 ? '52px' : '36px');
    await expect(outlined).toHaveCSS('height', width === 375 ? '44px' : '36px');
    if (width === 375) await expect(outlined).toHaveCSS('width', '343px');
    if (width === 1920) await expect(region).toHaveCSS('width', '880px');
    const cancel = page.getByRole('button', { name: 'Abbrechen' });
    const add = page.getByRole('button', { name: 'Eintragen' });
    const [cancelBox, addBox] = [await cancel.boundingBox(), await add.boundingBox()];
    if (!cancelBox || !addBox) throw new Error('The step needs both buttons.');
    // On the phone the submit comes first, as in a dialog's footer.
    if (width === 375) expect(addBox.y + addBox.height).toBeLessThan(cancelBox.y);
    else expect(cancelBox.x + cancelBox.width).toBeLessThan(addBox.x);

    const headings = await places(page, 'h2, h2 + p');
    expect((headings[1]?.[1] ?? 0) - bottom(headings[0])).toBe(4);
    const labels = await places(page, 'label');
    const controls = await places(page, 'input');
    const buttons = await places(page, '[data-slot="form-group-actions"] > button');
    // The line stands between two groups, never between a form's fields and its button.
    const gaps = await main.locator('[data-slot="separator"]').evaluateAll((lines) =>
      lines.map((line) => {
        const { top, bottom: end } = line.getBoundingClientRect();
        const above = line.previousElementSibling?.getBoundingClientRect().bottom ?? NaN;
        const below = line.nextElementSibling?.getBoundingClientRect().top ?? NaN;
        return [top - above, below - end].map(Math.round);
      }),
    );
    expect(gaps).toEqual([
      [30, 30],
      [30, 30],
      [30, 30],
    ]);
    await expect(rule.locator('[data-slot="separator"]')).toHaveCount(0);
    expect((buttons[0]?.[1] ?? 0) - Math.max(...controls.slice(0, 2).map(bottom))).toBe(16);
    await page.getByRole('button', { name: 'Zu den Zeitkonto-Regeln' }).click();
    await expect(main.locator('[aria-busy="true"]')).toHaveCount(3);
    expect(await layoutProblemsNow()).toEqual([]);
    await expect(main.locator('form')).toHaveCount(0);
    await expect(main.getByRole('button')).toHaveCount(0);
    await expect(main.getByRole('heading', { level: 2 })).toHaveText([
      'Pausenregel',
      'Feiertagskalender',
      'Betriebsruhe',
    ]);
    expect(await places(page, 'h2, h2 + p')).toEqual(headings.slice(0, 5));
    expect(await places(page, 'label')).toEqual(labels);
    // A placeholder without words stands for a field; a button's holds the button's words.
    expect(await places(page, '[data-pattern-region="content"] [data-slot="skeleton"]:empty')).toEqual(
      controls,
    );
    expect(await places(page, '[data-slot="form-group-actions"] > [data-slot="skeleton"]')).toEqual(buttons);

    await answerHeldWrite(page, null);
    await expect(main.locator('form')).toHaveCount(1);
    await expect(filled).toHaveCount(0);
    await expect(outlined).toHaveCount(0);
    await expect(main.getByRole('textbox', { name: 'Bundesland' })).toBeDisabled();
    expect((await places(page, 'label')).slice(0, 2)).toEqual(labels.slice(0, 2));
    expect(await layoutProblemsNow()).toEqual([]);
  });
}

test('Enter saves only its own form once, and what is typed meanwhile stays', async ({ page }) => {
  await openGroups(page, 1280);
  const main = page.getByRole('main');
  const rule = page.getByRole('form', { name: 'Pausenregel' });
  const region = page.getByRole('form', { name: 'Feiertagskalender' });
  const minutes = rule.getByRole('textbox', { name: 'Automatische Schwelle (Minuten)' });
  const land = region.getByRole('textbox', { name: 'Bundesland' });
  const save = region.getByRole('button', { name: 'Feiertagskalender speichern' });
  await minutes.fill('360');
  await land.fill('Hessen');
  await land.press('Enter');
  await expectHeldWrite(page, 'saveRegion');
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(rule.getByRole('button', { name: 'Zeiterfassung speichern' })).toBeEnabled();
  await land.fill('Bayern');
  await land.press('Enter');
  await region.evaluate((form) => {
    if (!(form instanceof HTMLFormElement)) throw new Error('Expected the region form.');
    form.requestSubmit();
  });
  await expectHeldWrite(page, 'saveRegion');
  await answerHeldWrite(page, 'lost');
  await expect(main.getByRole('alert')).toHaveCount(1);
  await expect(region.getByRole('alert')).toHaveText(
    'Der Feiertagskalender konnte nicht gespeichert werden.',
  );
  await expect(land).toHaveValue('Bayern');
  await expect(minutes).toHaveValue('360');
  await save.click();
  await answerHeldWrite(page, null);
  await expect(region.getByRole('alert')).toHaveCount(0);
  await expect(land).toHaveValue('Bayern');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([
    { kind: 'saveRegion', input: 'Hessen' },
    { kind: 'saveRegion', input: 'Bayern' },
  ]);
});

test('a group that failed to refresh blocks only itself and keeps its draft for the retry', async ({
  page,
}) => {
  await openGroups(page, 1280);
  await page.getByRole('textbox', { name: 'Bundesland' }).fill('Hessen');
  await page.getByRole('button', { name: 'Zu den Zeitkonto-Regeln' }).click();
  await answerHeldWrite(page, 'lost');
  const group = page.getByRole('main').locator('#feiertagskalender');
  await expect(group.locator('[inert] input')).toHaveValue('Hessen');
  await group.locator('form').dispatchEvent('submit');
  expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ kind }) => kind))).toEqual(['read']);
  const closure = page.getByRole('main').locator('#betriebsruhe');
  await expect(closure.getByRole('heading', { name: 'Betriebsruhe' })).toBeVisible();
  await expect(closure.locator('form')).toHaveCount(0);
  await expect(closure.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Automatische Schwelle (Minuten)' }).press('Enter');
  await expectHeldWrite(page, 'read', 'saveRule');
  await answerHeldWrite(page, null);
  await group.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(group.locator('[inert]')).toHaveCount(0);
  await expect(group.getByRole('textbox', { name: 'Bundesland' })).toHaveValue('Hessen');
});

test('a refresh that fails later keeps what stands in the fields of its group', async ({ page }) => {
  await openGroups(page, 1280);
  const group = page.getByRole('main').locator('#betriebsruhe');
  // The field keeps its own text, so a form built anew would lose it.
  const label = group.getByLabel('Bezeichnung (optional)');
  await label.fill('Betriebsruhe');
  await label.press('Enter');
  await expectHeldWrite(page, 'addDay');
  await answerHeldWrite(page, 'unread');
  await expect(group.locator('[inert] input')).toHaveCount(2);
  await expect(label).toHaveValue('Betriebsruhe');
  await group.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(group.locator('[inert]')).toHaveCount(0);
  await expect(label).toHaveValue('Betriebsruhe');
});

test('an empty submit shows the whole first invalid field, its error included, above the docked save', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  await page.getByRole('button', { name: 'Eintrag anlegen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag anlegen' });
  const body = dialog.locator('[data-slot="dialog-body"]');
  const name = dialog.getByRole('textbox', { name: 'Bezeichnung' });
  // The control ends just above the save, so focusing it alone scrolls nothing.
  await name.evaluate((control) => {
    const scroller = control.closest('[data-slot="dialog-body"]');
    if (!scroller) throw new Error('Expected the dialog body.');
    scroller.scrollTop +=
      control.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 2;
  });
  await expect(name).toBeInViewport({ ratio: 1 });
  const save = dialog.getByRole('button', { name: 'Speichern' });
  await save.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(/Gib eine Bezeichnung ein\./);
  await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(name).toBeInViewport({ ratio: 1 });
  // The error keeps clear of the save's line instead of standing on it.
  const [end, edge] = [await dialog.getByRole('alert').boundingBox(), await body.boundingBox()];
  if (!end || !edge) throw new Error('The error and the dialog body must be drawn.');
  expect(edge.y + edge.height - (end.y + end.height)).toBeGreaterThanOrEqual(12);
  const position = await body.evaluate((node) => node.scrollTop);
  await save.click();
  await expect(name).toBeFocused();
  expect(await body.evaluate((node) => node.scrollTop)).toBe(position);
});

test('the help and the characters left under a form field stand on 18 px lines', async ({ page }) => {
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  await page.getByRole('button', { name: 'Eintrag anlegen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag anlegen' });
  await dialog.getByRole('textbox', { name: 'Bezeichnung' }).fill('Heizung und Lüftung');
  for (const line of ['Was ist zu tun?', 'Noch 1 Zeichen']) {
    await expect(dialog.getByText(line, { exact: true })).toHaveCSS('font-size', '12px');
    await expect(dialog.getByText(line, { exact: true })).toHaveCSS('line-height', '18px');
  }
});
