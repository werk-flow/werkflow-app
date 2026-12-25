import { expect, test, type Page } from '@playwright/test';
import { expectDockedActions } from './dialog-actions';
import { answerHeldWrite, openContractFixture } from './open-fixture';

// Every press of one opening of „Neue Anfrage erfassen“ sends the same attempt
// key, so a retry after a lost answer returns the request the first press
// captured instead of a second one (werk-flow/werkflow-planning#324). The next
// opening captures another request under a new key.

/** The attempt keys of the saves the dialog issued, once the gate holds the last one open. */
async function heldSaveKeys(page: Page, count: number): Promise<unknown[]> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        saves: window.uiContractWrites.calls.length,
        open: window.uiContractWrites.answer !== null,
      })),
    )
    .toEqual({ saves: count, open: true });
  return page.evaluate(() =>
    window.uiContractWrites.calls.map((call) =>
      call.input && typeof call.input === 'object' && 'attemptKey' in call.input
        ? call.input.attemptKey
        : null,
    ),
  );
}

test('a retry after a lost answer reuses the attempt key; the next opening gets a new one', async ({
  page,
}) => {
  await openContractFixture(page, 'request-capture');
  const heading = page.getByRole('heading', { name: 'Neue Anfrage erfassen' });
  const save = page.getByRole('button', { name: 'Anfrage erfassen' });

  await page.getByRole('button', { name: 'Anfrage erfassen' }).click();
  await expect(heading).toBeVisible();
  await page.getByLabel('Anliegen').fill('Heizung fällt aus');
  await save.click();
  const [firstKey] = await heldSaveKeys(page, 1);
  expect(firstKey).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));

  // The answer never arrives: the dialog stays open with the entered summary.
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('dialog').getByText('Ein unerwarteter Fehler ist aufgetreten.')).toBeVisible();
  await expect(page.getByLabel('Anliegen')).toHaveValue('Heizung fällt aus');

  await save.click();
  expect(await heldSaveKeys(page, 2)).toEqual([firstKey, firstKey]);
  await answerHeldWrite(page, null);
  await expect(heading).toBeHidden();
  await expect(page.getByRole('alert').filter({ hasText: 'Anfrage wurde erfasst.' })).toBeVisible();

  await page.getByRole('button', { name: 'Anfrage erfassen' }).click();
  await page.getByLabel('Anliegen').fill('Wartung bestätigen');
  await save.click();
  const keys = await heldSaveKeys(page, 3);
  expect(keys.slice(0, 2)).toEqual([firstKey, firstKey]);
  expect(keys[2]).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
  expect(keys[2]).not.toBe(firstKey);
});

for (const width of [375, 1280]) {
  test(`at ${width} px the request form keeps a failed save and its retry in view`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'request-capture', { stylesheet: true });
    await page.getByRole('button', { name: 'Anfrage erfassen' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('data-pattern', 'dialog');
    const header = dialog.locator('[data-pattern-region="header"]');
    await expect(header).toHaveCSS('text-align', 'left');
    await expect(header.getByRole('heading')).toHaveText('Neue Anfrage erfassen');
    await expect(dialog.locator('[data-pattern-region="actions"]')).toHaveCount(1);
    const form = dialog.locator('[data-pattern-region="body"] [data-pattern="form"]');
    await expect(form.locator('[data-pattern-region="header"]')).toHaveCount(0);
    const save = form.getByRole('button', { name: 'Anfrage erfassen' });
    const cancel = form.getByRole('button', { name: 'Abbrechen' });
    await expect(form.getByRole('heading', { name: 'Anrufer' })).toHaveCount(1);
    const actions = form.locator('[data-pattern-region="actions"]');
    await expect(dialog).toHaveAccessibleDescription(/Nur das Anliegen ist Pflicht/);
    const dock = form.locator(':scope > div:has([data-pattern-region="actions"])');
    await expect(dock).toHaveCSS('border-top-width', '1px');
    await expectDockedActions(actions);
    await expect(save).toHaveCSS('height', width === 375 ? '52px' : '36px');
    await expect(dock).toHaveCSS('padding-top', '16px');
    const { edge, line, first } = await dock.evaluate((row) => {
      const body = row.parentElement?.querySelector('[data-slot="dialog-body"]');
      const button = Array.from(row.querySelectorAll('button')).find((node) => node.getClientRects().length);
      if (!body || !button) throw new Error('Expected a scroll body and a visible action');
      body.scrollTop = 0;
      return {
        edge: body.getBoundingClientRect().bottom,
        line: row.getBoundingClientRect().top,
        first: button.getBoundingClientRect().top,
      };
    });
    expect(edge).toBeLessThanOrEqual(line);
    expect(line).toBeLessThan(first);
    const caller = form.getByRole('region', { name: 'Anrufer' });
    const top = (label: string) =>
      caller
        .getByLabel(label, { exact: true })
        .evaluate(
          (field) =>
            field.getBoundingClientRect().top - (field.closest('form')?.getBoundingClientRect().top ?? 0),
        );
    if (width === 375) {
      expect(await top('Telefon')).toBeGreaterThan(await top('Name'));
      expect(await top('Adresse')).toBeGreaterThan(await top('E-Mail'));
    } else {
      expect(await top('Telefon')).toBe(await top('Name'));
      expect(await top('Adresse')).toBe(await top('E-Mail'));
    }
    await form.getByLabel('Anliegen').fill('Warmwasser fällt aus');
    await save.click();
    await heldSaveKeys(page, 1);
    if (width === 375) await expect(cancel).toBeHidden();
    else await expect(cancel).toBeDisabled();
    await answerHeldWrite(page, 'lost');
    await expect(form.locator('[data-pattern-region="feedback"]').getByRole('alert')).toBeInViewport({
      ratio: 1,
    });
    await expect(save).toBeInViewport({ ratio: 1 });
    if (width === 1280) {
      await cancel.click();
      await expect(dialog).toBeHidden();
    }
  });
}
