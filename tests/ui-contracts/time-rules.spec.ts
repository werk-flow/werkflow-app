import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { textInDom } from '../golden/support/steps/shared';
import { PAYROLL_CODE_ROWS } from '@/lib/time-accounts/payroll-mapping';

test('an office without employees sees no claim that all accounts are open', async ({ page }) => {
  await openContractFixture(page, 'time-account-no-employees');
  await expect(textInDom(page, 'Noch keine Zeitkonten.')).toBeVisible();
  await expect(textInDom(page, 'Alle Zeitkonten sind eröffnet.')).toHaveCount(0);
  await expect(textInDom(page, 'Lege zuerst Mitarbeitende an.')).toBeVisible();
  await expect(textInDom(page, 'Eröffne die ersten im Bereich darüber.')).toHaveCount(0);
});

test('the pressed time tab keeps focus and its neighbours until the rights read answers', async ({
  page,
}) => {
  await openContractFixture(page, 'time-rules-admin');
  const nav = page.getByRole('navigation', { name: 'Arbeitszeitmanagement' });
  const rules = nav.getByRole('link', { name: 'Regeln & Export' });
  await rules.focus();
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'access');
  await expect(rules).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link')).toHaveCount(4);
  await expect(rules).toBeFocused();
  await answerHeldWrite(page, null);
  await expect(nav.getByRole('link', { name: 'Perioden' })).toHaveCount(0);
  await expect(rules).toBeFocused();
});

test('Büro sees the account and can request a correction without admin settings', async ({ page }) => {
  await openContractFixture(page, 'time-rules-buero');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Zeitkonten']);
  await expect(page.getByRole('button', { name: 'Zeitkonto korrigieren' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Regel ändern|Datum korrigieren|eröffnen/ })).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
});

// At 320 px the account's two buttons wrap in any font.
for (const width of [320, 375, 1280]) {
  test(`time settings keep their headings within 8 px while loading at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const positions = () =>
      page
        .getByRole('heading', { level: 2, includeHidden: true })
        .evaluateAll((headings) => headings.map((heading) => heading.getBoundingClientRect().top));
    await openContractFixture(page, 'time-rules-loading', { stylesheet: true });
    const loading = await positions();
    await openContractFixture(page, 'time-rules-admin', { stylesheet: true });
    const ready = await positions();
    expect(loading).toHaveLength(4);
    expect(ready).toHaveLength(4);
    for (const [index, top] of ready.entries())
      expect(
        Math.abs(top - (loading[index] ?? Infinity)),
        JSON.stringify({ loading, ready }),
      ).toBeLessThanOrEqual(8);
  });
}

for (const width of [375, 1280]) {
  test(`one code per wage type at ${width}, with focused errors and a retained draft on stale refusal`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openContractFixture(page, 'time-rules-admin', { stylesheet: true });
    const mapping = page.getByRole('form', { name: 'Lohnarten-Zuordnung' });
    await expect(mapping.getByRole('textbox', { includeHidden: true })).toHaveCount(PAYROLL_CODE_ROWS.length);
    const first = mapping.getByRole('textbox', { name: 'Lohnart-Code für Sollzeit' });
    await expect(first).toHaveCSS('width', width === 375 ? '128px' : '224px');
    await expect(first).toHaveCSS('height', width === 375 ? '44px' : '36px');
    const save = mapping.getByRole('button', { name: 'Zuordnung bestätigen' });
    await first.fill('');
    await save.click();
    await expect(first).toBeFocused();
    await expect(first).toHaveAccessibleDescription(/Gib einen Lohnart-Code mit höchstens 40 Zeichen an/);
    await first.fill('S42');
    await save.dblclick();
    await expectHeldWrite(page, 'mapping');
    await expect(
      mapping.getByRole('button', { name: 'Lohnarten-Zuordnung wird gespeichert' }),
    ).toBeDisabled();
    await answerHeldWrite(page, 'stale_version');
    await expect(mapping.getByRole('alert')).toContainText('Lade die Seite neu');
    await expect(first).toHaveValue('S42');
  });
}

test('a new rule requires a name and a deliberate choice, a refusal preserves the name', async ({ page }) => {
  await openContractFixture(page, 'time-rules-admin');
  const form = page.getByRole('form', { name: 'Arbeitszeitregel' });
  const name = form.getByRole('textbox', { name: 'Name' });
  const create = form.getByRole('button', { name: 'Neue Ausnahmeregel anlegen' });
  await name.fill(' ');
  await create.click();
  await expect(name).toBeFocused();
  await name.fill('Frühdienst');
  await name.press('Enter');
  await expect(create).toBeEnabled();
  await create.dblclick();
  await expectHeldWrite(page, 'create-policy');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    name: 'Frühdienst',
    policyKind: 'exception',
    effectiveFrom: '2026-09-01',
  });
  await answerHeldWrite(page, 'refused');
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(name).toHaveValue('Frühdienst');
});
