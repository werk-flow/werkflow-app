import { test, expect, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { switchScheme } from '@/lib/testing/scheme';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function open(
  page: Page,
  state: 'empty' | 'saved' | 'failed' | 'loading',
  width = 375,
  role: 'admin' | 'buero' = 'buero',
) {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
  await page.route('http://localhost/logo-text-dark.svg', (route) =>
    route.fulfill({ path: 'public/logo-text-dark.svg', contentType: 'image/svg+xml' }),
  );
  await page.addInitScript(
    ({ role, state }) => {
      window.sidebarFitRole = role;
      window.sidebarSettings = 'section';
      window.accountingState = state;
      if (location.pathname === '/ui-contracts') history.replaceState(null, '', '/einstellungen/buchhaltung');
    },
    { role, state },
  );
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    heading: 'Buchhaltung',
    extraCss: appFonts(),
  });
  await page.evaluate(() => document.fonts.ready);
  if (width > 375) {
    await expect(page.getByRole('combobox', { name: 'Organisation wählen' })).toBeVisible();
    await page.getByRole('img', { name: 'WerkFlow' }).evaluate((image) => {
      if (image instanceof HTMLImageElement) return image.decode();
    });
  }
}
test('only used or mapped cases stand open and short fields share a 44 px line on a phone', async ({
  page,
}) => {
  await open(page, 'saved');
  await expect(page.getByRole('form')).toHaveCount(1);
  await expect(
    page.getByRole('main').getByText(/Zuletzt gespeichert am 15.12.2026 von Mara Muster/),
  ).toBeVisible();
  const numbers = page.getByRole('textbox', { name: 'Konto', exact: true });
  await expect(numbers).toHaveCount(6);
  const card = (text: string) =>
    page
      .getByRole('form')
      .locator('[data-slot="list-row"]')
      .filter({ hasText: new RegExp('^' + text) });
  const first = card('Rechnungen mit 19 % USt.');
  const last = card('Abschlagsrechnungen mit 0 % USt.').getByLabel('Konto');
  await expect(card('Anzahlungsrechnungen mit 7 % USt.').getByLabel('Konto')).toHaveValue('');
  const key = first.getByLabel('Steuerschlüssel');
  const box = await first.getByLabel('Konto').boundingBox();
  expect(box?.height).toBe(44);
  expect(await key.boundingBox()).toMatchObject({ height: 44, y: box?.y });
  const folded = page.getByRole('button', { name: '3 Fälle, die es bei euch noch nicht gab' });
  await folded.click();
  await expect(numbers).toHaveCount(9);
  await last.fill('0000');
  await folded.click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(last).toBeFocused();
  await expect(last).toHaveAccessibleDescription(/mindestens eine/);
  await folded.click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(last).toBeFocused();
});
test('a first save offers no examples or selected values and validates right beside each field', async ({
  page,
}) => {
  await open(page, 'empty', 1280, 'admin');
  await expect(page.getByRole('main').getByText(/Zuletzt gespeichert/)).toHaveCount(0);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /9 Fälle/ })).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByLabel('Beraternummer')).toBeFocused();
  await expect(page.getByLabel('Stellen der Sachkonten')).toHaveAccessibleDescription(
    /Gib 4 bis 8 Ziffern an/,
  );
});
test('an unavailable mapping leaves only retry, without an editable blank form', async ({ page }) => {
  await open(page, 'failed');
  await expect(page.getByRole('main').getByText('Die Angaben konnten nicht geladen werden')).toBeVisible();
  await expect(page.getByRole('button', { name: /erneut versuchen/i })).toBeVisible();
  await expect(page.getByRole('form')).toHaveCount(0);
});

test('a lost answer reuses the key, a later edit survives the save and a stale save explains the conflict', async ({
  page,
}) => {
  await open(page, 'saved', 1280);
  const save = page.getByRole('button', { name: 'Speichern' });
  const client = page.getByLabel('Mandantennummer');
  await client.fill('54321');
  await client.press('Enter');
  await expectHeldWrite(page, 'mapping');
  await answerHeldWrite(page, 'update_failed');
  await expect(page.getByRole('form')).toContainText('Versuche es erneut.');
  await save.click();
  await expectHeldWrite(page, 'mapping', 'mapping');
  const calls = () => page.evaluate(() => window.uiContractWrites.calls.map((c) => c.input));
  const [first, retry] = await calls();
  expect(first).toMatchObject({ version: 2, draft: { client: '54321' }, attemptKey: expect.any(String) });
  expect(retry).toEqual(first);
  await client.fill('12345');
  await answerHeldWrite(page, null);
  await expect(client).toHaveValue('12345');
  await save.click();
  await expectHeldWrite(page, 'mapping', 'mapping', 'mapping');
  expect((await calls())[2]).toMatchObject({ version: 3, draft: { client: '12345' } });
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('form')).toContainText(
    'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu.',
  );
});

for (const role of ['admin', 'buero'] as const)
  for (const width of [375, 1280]) {
    test(`@ACCEPT Buchhaltung ${role} ${width}`, async ({ page }, info) => {
      await open(page, 'saved', width, role);
      const save = page.getByRole('button', { name: 'Speichern' });
      const capture = async (state: string) => {
        for (const scheme of ['light', 'dark'] as const) {
          await switchScheme(page, scheme);
          await page.screenshot({
            path: info.outputPath(`${role}-${width}-${state}-${scheme}.png`),
            animations: 'disabled',
          });
        }
      };
      await expect(page.getByLabel('Beraternummer')).toHaveValue('1234567');
      await capture('saved');
      if (width === 375) {
        await page
          .getByRole('heading', { name: 'Konten', exact: true })
          .evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await capture('accounts');
      }
      await save.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture('bottom');
      if (role === 'admin') return;
      await page.getByRole('button', { name: /3 Fälle/ }).click();
      await save.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture('expanded');
      await page.getByLabel('Beraternummer').fill('9');
      await save.click();
      await expect(page.getByLabel('Beraternummer')).toBeFocused();
      await capture('invalid');
    });
  }
for (const state of ['empty', 'failed', 'loading'] as const)
  for (const width of [375, 1280]) {
    test(`@ACCEPT Buchhaltung ${state} ${width}`, async ({ page }, info) => {
      await open(page, state, width);
      const main = page.getByRole('main');
      if (state === 'loading')
        await expect(
          main.locator('[aria-busy=true]').filter({ hasText: 'Angaben der Steuerberatung' }),
        ).toBeVisible();
      else if (state === 'empty') await expect(main.getByLabel('Beraternummer')).toHaveValue('');
      else await expect(main.getByRole('button', { name: /erneut versuchen/i })).toBeVisible();
      for (const scheme of ['light', 'dark'] as const) {
        await switchScheme(page, scheme);
        await page.screenshot({
          path: info.outputPath(`buero-${width}-${state}-${scheme}.png`),
          animations: 'disabled',
        });
      }
    });
  }
