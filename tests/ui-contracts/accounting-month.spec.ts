import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import {
  startSkeletonGeometry,
  readSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function expectClosedHandover(page: Page) {
  const requests = () => page.evaluate(() => window.listNavigationContract.requests);
  expect(await requests()).toEqual([]);
  await answerHeldWrite(page, null);
  const id = '40110000-0000-4000-8000-000000000003';
  await expect.poll(requests).toEqual(['/rechnungen/buchhaltung/2026-11?stapel=' + id]);
}

async function monthView(page: Page, view: Window['monthView']) {
  await page.evaluate((value) => {
    const loading = window.monthView === 'loading';
    window.monthView = value;
    if (loading) return void window.dispatchEvent(new Event('ui-contract:route-refresh'));
    window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
  }, view);
}

for (const width of [375, 1280, 1920])
  for (const role of ['admin', 'buero'] as const)
    for (const scheme of ['light', 'dark'] as const) {
      async function openMonth(page: Page, info: TestInfo) {
        await switchScheme(page, scheme);
        await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
        await page.route('http://localhost/logo-text-dark.svg', (route) =>
          route.fulfill({ path: 'public/logo-text-dark.svg', contentType: 'image/svg+xml' }),
        );
        await page.addInitScript((value) => {
          window.monthView = 'findings';
          window.sidebarFitRole = value;
          if (location.pathname === '/ui-contracts')
            history.replaceState(null, '', '/rechnungen/buchhaltung/2026-11');
        }, role);
        await openContractFixture(page, 'sidebar-fit', {
          stylesheet: true,
          extraCss: appFonts(),
          heading: 'November 2026',
        });
        await page.evaluate(() => document.fonts.ready);
        const main = page.getByRole('main');
        const capture = (state: string) =>
          page.screenshot({
            path: info.outputPath(`${role}-${width}-${state}-${scheme}.png`),
            animations: 'disabled',
          });
        const assign = main.getByRole('button', { name: 'Nummern vergeben' });
        const finish = main.getByRole('button', { name: 'Abschließen' });
        const calls = () => page.evaluate(() => window.uiContractWrites.calls.map((c) => c.input));
        const answer = async (view: Window['monthView'], error: string | null = null) => {
          await page.evaluate((value) => {
            window.monthView = value;
          }, view);
          await answerHeldWrite(page, error);
        };
        return { main, capture, assign, finish, calls, answer };
      }
      test(`@ACCEPT accounting month ${role} ${width} ${scheme}`, async ({ page }, info) => {
        const { main, capture, assign, finish } = await openMonth(page, info);
        await expect(main.getByText('3 Punkte zu klären')).toBeVisible();
        await expect(main.getByText('Betrifft RE-2026-0133 und RE-2026-0132.')).toBeVisible();
        await expect(main.getByText('Betrifft RE-2026-0130.')).toBeVisible();
        await expect(main.getByText('Betrifft RE-2026-0131.')).toBeVisible();
        await expect(main.getByRole('link', { name: 'Konto eintragen' })).toHaveAttribute(
          'href',
          '/einstellungen/buchhaltung?konto=4',
        );
        await expect(main.getByRole('button', { name: 'Abschließen' })).toHaveCount(0);
        await capture('findings');
        await expect(assign).toBeVisible();
        await startSkeletonGeometry(page);
        const ready = await readSkeletonGeometry(page);
        await monthView(page, 'loading');
        await expect(main.getByText('3 Punkte zu klären')).toHaveCount(0);
        const loading = await readSkeletonGeometry(page);
        await stopSkeletonGeometry(page);
        const differences = frameBreaches(loading, ready).map((key) => ({
          key,
          loading: loading.parts[key],
          ready: ready.parts[key],
        }));
        expect.soft(differences).toEqual([]);
        await capture('loading');
        await monthView(page, 'failed');
        await expect(main.getByRole('alert')).toContainText('Der Monat konnte nicht geladen werden');
        await capture('failed');
        await page.evaluate(() => {
          window.monthView = 'empty';
        });
        await main.getByRole('button', { name: 'Erneut versuchen' }).click();
        await expect(main.getByText('In diesem Monat gibt es nichts zu übergeben.')).toBeVisible();
        await capture('empty');
        await monthView(page, 'no-accounts');
        await expect(main.getByRole('link', { name: 'Konten eintragen' })).toHaveAttribute(
          'href',
          '/einstellungen/buchhaltung',
        );
        await capture('setup');
        await monthView(page, 'unsupported');
        await expect(main.getByText(/Dafür kann WerkFlow/)).toBeVisible();
        await capture('unsupported');
        await monthView(page, 'ready');
        await expect(main.getByText('Alles geklärt')).toBeVisible();
        await capture('ready');
        await expect(finish).toBeEnabled();
        const totals = main.getByRole('heading', { name: 'Kontrollsummen' });
        const docs = main.getByRole('heading', { name: 'Belege' });
        if (width === 375)
          expect(await totals.evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(
            await docs.evaluate((el) => el.getBoundingClientRect().top),
          );
        const more = main.getByRole('button', { name: 'Alle 21 Belege anzeigen' });
        await more.press('Enter');
        await expect(main.getByText('8400 an 10025')).toBeVisible();
        await monthView(page, 'failed');
        await expect(main.getByText(/eventuell nicht mehr aktuell/)).toBeVisible();
        await expect(main.getByText('8400 an 10025')).toBeVisible();
        await expect(main.getByText('Summe brutto')).toBeVisible();
        await expect(finish).toBeDisabled();
        await main.getByText(/eventuell nicht mehr aktuell/).scrollIntoViewIfNeeded();
        await capture('stale');
        await page.evaluate(() => {
          window.monthView = 'findings';
        });
        await main.getByRole('button', { name: 'Erneut versuchen' }).click();
        await expect(main.getByText('3 Punkte zu klären')).toBeVisible();
      });
      test(`@ACCEPT accounting month reversal with an earlier number never edits today's customer account ${role} ${width} ${scheme}`, async ({
        page,
      }, info) => {
        const { main, calls, capture } = await openMonth(page, info);
        await monthView(page, 'reversal');
        await main.getByRole('button', { name: 'Nummer ändern' }).click();
        await expect(page.getByRole('alert').filter({ hasText: /früheren Übergabe/ })).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(await calls()).toEqual([]);
        await capture('reversal');
      });
      async function openRepairs(page: Page, info: TestInfo) {
        let hour = 10;
        const december = () => new Date(Date.UTC(2026, 11, 2, hour));
        await page.clock.install({ time: december() });
        const month = await openMonth(page, info);
        const dialog = page.getByRole('dialog');
        const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
        const answerAndDismiss = async (view: Window['monthView']) => {
          const banner = page.getByRole('alert').filter({ hasText: 'Die Angaben wurden gespeichert.' });
          // The notice closes by itself after 3 s, so page time stands still until the test has closed it.
          hour += 1;
          await page.clock.pauseAt(december());
          await month.answer(view);
          await banner.getByRole('button', { name: 'Hinweis schließen' }).press('Enter');
          await expect(banner).toHaveCount(0);
          await page.clock.resume();
        };
        return { ...month, dialog, save, answerAndDismiss };
      }
      test(`@ACCEPT accounting month repairs numbers ${role} ${width} ${scheme}`, async ({ page }, info) => {
        const { main, capture, assign, calls, dialog, answerAndDismiss } = await openRepairs(page, info);
        await assign.press('Enter');
        const bakery = dialog.getByRole('textbox', { name: /Bäckerei/ });
        const family = dialog.getByRole('textbox', { name: /Familie/ });
        await expect(bakery).toBeFocused();
        await expect(bakery).toHaveValue('10185');
        await expect(family).toHaveValue('10186');
        await capture('numbers');
        await bakery.fill('70000');
        await family.press('Enter');
        await expect(bakery).toBeFocused();
        await expect(bakery).toHaveAccessibleDescription(/10000 bis 69999/);
        await bakery.fill('10187');
        const batch = dialog.getByRole('button', { name: '2 Nummern speichern' });
        await batch.click();
        await expectHeldWrite(page, 'numbers');
        await expect(dialog.getByRole('button', { name: 'Speichert…' })).toBeDisabled();
        await expect(bakery).toBeDisabled();
        await answerHeldWrite(page, 'update_failed');
        await expect(dialog.getByRole('alert')).toHaveText(/konnten nicht gespeichert werden/);
        await expect(bakery).not.toHaveAttribute('aria-invalid', 'true');
        await expect(family).not.toHaveAttribute('aria-invalid', 'true');
        await batch.click();
        await expectHeldWrite(page, 'numbers', 'numbers');
        await answerHeldWrite(page, 'account_number_taken');
        await expect(bakery).toHaveAccessibleDescription(/schon vergeben/);
        await expect(family).toHaveAccessibleDescription(/schon vergeben/);
        await expect(dialog.getByText(/konnten nicht gespeichert werden/)).toHaveCount(0);
        await capture('taken');
        await bakery.fill('10188');
        await family.fill('10189');
        await batch.click();
        await expectHeldWrite(page, 'numbers', 'numbers', 'numbers');
        await answerAndDismiss('name');
        const saved = await calls();
        expect(saved[1]).toEqual(saved[0]);
        await expect(dialog).toHaveCount(0);
        await expect(main.getByRole('button', { name: 'Name kürzen' })).toBeVisible();
      });
      test(`@ACCEPT accounting month repairs name ${role} ${width} ${scheme}`, async ({ page }, info) => {
        const { main, capture, calls, dialog, save, answerAndDismiss } = await openRepairs(page, info);
        await monthView(page, 'characters');
        await main.getByRole('button', { name: 'Name ändern' }).click();
        const name = dialog.getByRole('textbox', { name: 'Name für DATEV' });
        await expect(name).toHaveValue('Müłler');
        await capture('characters');
        await name.fill('');
        await save.click();
        await expect(name).toHaveAccessibleDescription(/Gib einen Namen ein/);
        await name.press('Escape');
        await expect(dialog).toHaveCount(0);
        await monthView(page, 'name');
        await main.getByRole('button', { name: 'Name kürzen' }).click();
        await expect(name).toBeFocused();
        await expect(name).toHaveValue(/Wohnungsbaugenossenschaft/);
        await name.fill('WBG Neuhausen und Umgebung eG');
        await capture('name');
        await monthView(page, 'address');
        await expect(name).toHaveValue('WBG Neuhausen und Umgebung eG');
        await save.click();
        await expectHeldWrite(page, 'number');
        await expect(dialog.getByRole('button', { name: 'Speichert…' })).toBeDisabled();
        await answerHeldWrite(page, 'update_failed');
        await expect(name).toHaveValue('WBG Neuhausen und Umgebung eG');
        await save.click();
        await expectHeldWrite(page, 'number', 'number');
        const saved = await calls();
        expect(saved[1]).toEqual(saved[0]);
        expect(saved[1]).toMatchObject({
          version: 2,
          details: { name: 'WBG Neuhausen und Umgebung eG', city: 'Kiel', vat_id: 'DE123456789' },
        });
        await answerAndDismiss('address');
        await expect(main.getByRole('button', { name: 'Adresse ändern' })).toBeVisible();
      });
      test(`@ACCEPT accounting month repairs address ${role} ${width} ${scheme}`, async ({ page }, info) => {
        const { main, capture, finish, calls, dialog, save, answerAndDismiss } = await openRepairs(
          page,
          info,
        );
        await monthView(page, 'address');
        await main.getByRole('button', { name: 'Adresse ändern' }).click();
        const street = dialog.getByRole('textbox', { name: 'Straße und Hausnummer' });
        await expect(street).toBeFocused();
        await expect(street).toHaveValue('Uferweg 4');
        await expect(dialog.getByRole('textbox', { name: 'PLZ' })).toHaveValue('24103');
        await expect(dialog.getByRole('textbox', { name: 'Ort' })).toHaveValue('Kiel');
        const country = dialog.getByRole('textbox', { name: 'Länderkürzel' });
        await expect(country).toHaveValue('DE');
        await expect(country).toHaveAttribute('aria-required', 'true');
        await capture('address');
        await street.fill('Hafenweg 4');
        await save.click();
        await expect(dialog.getByRole('button', { name: 'Speichert…' })).toBeDisabled();
        expect((await calls()).at(-1)).toMatchObject({
          details: {
            street: 'Hafenweg 4',
            postal_code: '24103',
            city: 'Kiel',
            country_code: 'DE',
            name: null,
            vat_id: 'DE123456789',
          },
        });
        await answerAndDismiss('number');
        await main.getByRole('button', { name: 'Nummer ändern' }).click();
        const number = dialog.getByRole('textbox', { name: 'Debitorennummer' });
        await expect(number).toBeFocused();
        await number.fill('100028');
        await expect(dialog.getByText(/Sprich das vorher/)).toBeVisible();
        await capture('number');
        await save.click();
        await expect(dialog.getByRole('button', { name: 'Speichert…' })).toBeDisabled();
        expect((await calls()).at(-1)).toMatchObject({ number: '100028', details: null });
        await answerAndDismiss('ready');
        await expect(dialog).toHaveCount(0);
        await expect(finish).toBeEnabled();
      });
      test(`@ACCEPT accounting month close ${role} ${width} ${scheme}`, async ({ page }, info) => {
        const { main, capture, assign, finish, calls, answer } = await openMonth(page, info);
        await monthView(page, 'ready');
        await finish.click();
        await expect(finish).toBeDisabled();
        await answer('ready', 'close_failed');
        const refused = page
          .getByRole('alert')
          .filter({ hasText: /Der Monat konnte nicht abgeschlossen werden/ });
        await expect(refused).toBeVisible();
        await refused.getByRole('button', { name: 'Hinweis schließen' }).click();
        await finish.click();
        await expect(finish).toBeDisabled();
        await capture('closing');
        await answer('findings', 'accounting_export_blocked');
        await expect(assign).toBeVisible();
        const blocked = page.getByRole('alert').filter({ hasText: /Inzwischen ist wieder etwas offen/ });
        await expect(blocked).toBeVisible();
        await capture('blocked');
        await blocked.getByRole('button', { name: 'Hinweis schließen' }).click();
        await monthView(page, 'ready');
        await finish.click();
        await expect(finish).toBeDisabled();
        await answer('changed', 'accounting_export_changed');
        const changed = page.getByRole('alert').filter({ hasText: /Seit deiner Prüfung/ });
        await expect(changed).toBeVisible();
        await capture('changed');
        await changed.getByRole('button', { name: 'Hinweis schließen' }).click();
        await finish.click();
        await expect(finish).toBeDisabled();
        await answerHeldWrite(page, 'update_failed');
        await monthView(page, 'empty');
        await expect(main.getByText(/Es kam keine Antwort.*doppelt abgeschlossen wird nichts/)).toBeVisible();
        await capture('retry');
        await monthView(page, 'failed');
        await expect(main.getByText(/eventuell nicht mehr aktuell/)).toBeVisible();
        await expect(main.locator('[inert]').filter({ hasText: 'Summe brutto' })).toBeVisible();
        await capture('retry-stale');
        await finish.click();
        await expect(finish).toBeDisabled();
        const attempts = await calls();
        expect(attempts.at(-1)).toEqual(attempts.at(-2));
        expect(attempts.at(-1)).toMatchObject({ fingerprint: 'cd'.repeat(32) });
        expect(attempts.at(-3)).toMatchObject({ fingerprint: 'ab'.repeat(32) });
        await expectClosedHandover(page);
      });
      test(`@ACCEPT first close opens handover ${role} ${width} ${scheme}`, async ({ page }, info) => {
        const { main, finish, capture } = await openMonth(page, info);
        await monthView(page, 'ready');
        await finish.click();
        await expectHeldWrite(page, 'close');
        await expectClosedHandover(page);
        // Returning to the list shows the same saved batch.
        await page.evaluate(() => {
          window.monthView = 'list';
          window.listNavigationContract.commit('/rechnungen/buchhaltung');
          window.dispatchEvent(new Event('ui-contract:route-refresh'));
        });
        const row = main
          .locator('[data-slot="list-row"]:visible, tbody tr:visible')
          .filter({ hasText: 'November 2026' });
        await expect(row).toContainText('Bereit zur Übergabe');
        await expect(row).toContainText('Übergabe 4');
        await capture('closed');
      });
    }
