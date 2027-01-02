import { discardDialogEdits } from './dialog-actions';
import { filledPrimaryActions } from '@/lib/testing/primary-actions';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { buildStoredZip } from '@/lib/format/csv-zip';
import { batch } from '@/lib/testing/fixtures/accounting-handover';
import { switchScheme } from '@/lib/testing/scheme';
import {
  startSkeletonGeometry,
  readSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import { textInDom } from '../golden/support/steps/shared';
import { expectNoAxeViolations } from '../audit/support/axe';
import { appFonts } from './app-fonts';
import { openContractFixture, expectHeldWrite, answerHeldWrite } from './open-fixture';

const path = '/rechnungen/buchhaltung/2026-01?stapel=';
const download = 'Dateien herunterladen';
const send = 'Als übergeben eintragen';
const menu = 'Weitere Aktionen';
const rejection = 'Als abgelehnt eintragen';
async function open(page: Page, width: number, role: 'admin' | 'buero') {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
  await page.route('http://localhost/logo-text-dark.svg', (route) =>
    route.fulfill({ path: 'public/logo-text-dark.svg', contentType: 'image/svg+xml' }),
  );
  await page.addInitScript(
    ({ role, url }) => {
      window.handoverView = 'draft';
      window.sidebarFitRole = role;
      if (location.pathname === '/ui-contracts') history.replaceState(null, '', url);
    },
    { role, url: path + batch.id },
  );
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Januar 2026',
  });
  await page.evaluate(() => document.fonts.ready);
}
async function view(page: Page, state: Window['handoverView']) {
  await page.evaluate((value) => {
    const loading = window.handoverView === 'loading';
    window.handoverView = value;
    window.dispatchEvent(
      loading
        ? new Event('ui-contract:route-refresh')
        : new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }),
    );
  }, state);
}
for (const width of [375, 1280, 1920])
  for (const role of ['admin', 'buero'] as const) {
    const prefix = `@ACCEPT handover ${role} ${width}`;
    async function setup(page: Page, info: TestInfo) {
      await open(page, width, role);
      const main = page.getByRole('main');
      const button = (name: string) => main.getByRole('button', { name, exact: true });
      async function capture(state: string) {
        for (const scheme of ['light', 'dark'] as const) {
          await switchScheme(page, scheme);
          await page.screenshot({
            path: info.outputPath(`${role}-${width}-${state}-${scheme}.png`),
            animations: 'disabled',
          });
        }
      }

      return { main, button, capture };
    }
    test(prefix + ' shows the saved copy and matching frame', async ({ page }, info) => {
      const { main, button, capture } = await setup(page, info);
      await expect(main.getByText('Erika Mustermann')).toBeVisible();
      await expect(main.getByText('Abgeschlossen von Ada Test')).toBeVisible();
      await expect(main.getByRole('link', { name: 'Buchhaltung' })).toHaveAttribute(
        'href',
        '/rechnungen/buchhaltung',
      );
      await capture('draft');
      await startSkeletonGeometry(page);
      const ready = await readSkeletonGeometry(page);
      await view(page, 'loading');
      await expect(button(download)).toHaveCount(0);
      const loading = await readSkeletonGeometry(page);
      await stopSkeletonGeometry(page);
      expect
        .soft(
          frameBreaches(loading, ready).map((key) => ({
            key,
            loading: loading.parts[key],
            ready: ready.parts[key],
          })),
        )
        .toEqual([]);
      await capture('loading');
    });
    test(prefix + ' retries an unavailable batch', async ({ page }, info) => {
      const { main, button, capture } = await setup(page, info);
      await view(page, 'loading');
      await expect(button(download)).toHaveCount(0);
      await view(page, 'failed');
      await expect(main.getByRole('alert')).toContainText('Der Monat konnte nicht geladen werden');
      await capture('failed');
      await page.evaluate(() => {
        window.handoverView = 'handed_over';
      });
      await button('Erneut versuchen').click();
      await expect(main.getByText(/Übergeben am 03.02.2026/)).toBeVisible();
      await capture('sent');
    });
    test(
      prefix + ' retains a rejection across a concurrent acceptance and a refusal',
      async ({ page }, info) => {
        const { button, capture } = await setup(page, info);
        await view(page, 'handed_over');
        await button('Abgelehnt').press('Enter');
        const dialog = page.getByRole('dialog', { name: rejection });
        const field = dialog.getByRole('textbox');
        await expect(field).toBeFocused();
        const submit = dialog.getByRole('button', { name: rejection });
        await submit.click();
        await expect(field).toBeFocused();
        await expect(dialog.getByText(/Schreib kurz auf/)).toBeVisible();
        await field.fill('Abschlagsrechnungen bitte auf 1718 buchen, nicht auf 8400.');
        await capture('dialog');
        await view(page, 'accepted');
        await expect(field).toHaveValue(/1718/);
        await submit.click();
        await expectHeldWrite(page, 'rejected');
        await expect(submit).toBeDisabled();
        await answerHeldWrite(page, 'state_not_allowed');
        await expect(dialog.getByRole('alert')).toContainText(
          'Jemand hat diese Übergabe inzwischen geändert',
        );
        await expect(field).toHaveValue(/1718/);
        await discardDialogEdits(page);
        await expect(dialog).toHaveCount(0);
      },
    );
    test(prefix + ' records a late rejection', async ({ page }, info) => {
      const { main, button, capture } = await setup(page, info);
      await view(page, 'accepted');
      await expect(main.locator('[data-slot="badge"]').filter({ hasText: 'Angenommen' })).toBeVisible();
      await capture('accepted');
      await button(menu).click();
      await capture('menu');
      await page.getByRole('menuitem', { name: 'Doch abgelehnt' }).click();
      const dialog = page.getByRole('dialog', { name: rejection });
      const field = dialog.getByRole('textbox');
      const submit = dialog.getByRole('button', { name: rejection });
      await field.fill('Konto falsch');
      await submit.click();
      await expectHeldWrite(page, 'rejected');
      await answerHeldWrite(page, null);
      await expect(dialog).toHaveCount(0);
      await expect(main.getByRole('link', { name: 'Konten öffnen' })).toHaveAttribute(
        'href',
        '/einstellungen/buchhaltung',
      );
      await expect(main.getByText('„Konto falsch“', { exact: false })).toBeVisible();
    });
    test(prefix + ' permits early rejection and links to the accounts', async ({ page }, info) => {
      const { main, button, capture } = await setup(page, info);
      await button(menu).click();
      await expect(page.getByRole('menuitem', { name: 'Abgelehnt' })).toBeVisible();
      await page.keyboard.press('Escape');
      await view(page, 'rejected');
      await expect(main.getByRole('link', { name: 'Konten öffnen' })).toBeVisible();
      await capture('rejected');
    });
    const review = path + batch.id + '&korrektur=1';
    async function compare(page: Page, mode: Window['comparison']) {
      await page.evaluate((value) => {
        if (value) window.comparison = value;
        else delete window.comparison;
      }, mode);
      await view(page, 'rejected');
    }
    const navigate = (page: Page, url: string) =>
      page.evaluate((to) => window.listNavigationContract.commit(to, true), url);
    test(
      prefix + ' checks a correction against the saved handover and returns to it',
      async ({ page }, info) => {
        const { main, button, capture } = await setup(page, info);
        const check = main.getByRole('link', { name: 'Korrektur prüfen' });
        const primary = () => page.evaluate(filledPrimaryActions, 'main');
        await compare(page, undefined);
        await expect(check).toHaveAttribute('href', review);
        expect(await primary()).toEqual([{ region: 'main', actions: ['Konten öffnen'] }]);
        await navigate(page, review);
        await expect(main.getByText(/Es hat sich noch nichts geändert/)).toBeVisible();
        await expect(button('Abschließen')).toHaveCount(0);
        await capture('checked');
        await navigate(page, path + batch.id);
        await compare(page, 'changed');
        await expect(main.getByText(/Gegenüber der Übergabe hat sich etwas geändert/)).toBeVisible();
        expect(await primary()).toEqual([{ region: 'main', actions: ['Korrektur prüfen'] }]);
        await capture('changed');
        await navigate(page, review);
        await expect(main.getByText('Konto 1718 statt 8400')).toBeVisible();
        await expect(main.getByText(/1 Beleg ändert sich\. Übergabe 3/)).toBeVisible();
        await expect(main.getByText(/„Abschlagsrechnungen bitte/)).toBeVisible();
        await expect(textInDom(page, 'Januar 2026, Übergabe 3')).toHaveCount(0);
        await capture('review');
        await expectNoAxeViolations(page, 'correction', { include: 'main' });
        await compare(page, 'failed');
        await expect(button('Erneut versuchen')).toBeVisible();
        await expect(main.getByText('Konto 1718 statt 8400')).toBeVisible();
        await expect(button('Abschließen')).toHaveCount(0);
        await capture('comparison-stale');
      },
    );
    test(
      prefix + ' retries a failed correction and repairs findings in the month editor',
      async ({ page }, info) => {
        const { main, button, capture } = await setup(page, info);
        await navigate(page, review);
        await compare(page, 'failed');
        await expect(button('Erneut versuchen')).toBeVisible();
        await expect(main.getByText(/noch nichts geändert/)).toHaveCount(0);
        await expect(main.getByText(/Die Änderungen konnten nicht geladen werden/)).toBeVisible();
        await expect(main.getByRole('link', { name: 'Konten öffnen' })).toBeVisible();
        await expect(button('Abschließen')).toHaveCount(0);
        await capture('comparison-failed');
        await page.evaluate(() => {
          window.comparison = 'blocked';
        });
        await button('Erneut versuchen').click();
        await expect(button('Name kürzen')).toBeEnabled();
        await expect(button('Abschließen')).toHaveCount(0);
        await expect(main.getByText(/Grund der Ablehnung: „Abschlagsrechnungen/)).toBeVisible();
        await capture('blocked');
        await button('Name kürzen').click();
        const dialog = page.getByRole('dialog', { name: 'Name für DATEV kürzen' });
        await expect(dialog).toBeVisible();
        await capture('repair');
        await page.keyboard.press('Escape');
        await compare(page, 'failed');
        await expect(button('Erneut versuchen')).toBeVisible();
        await expect(main.getByText(/Der Name ist zu lang für DATEV/)).toBeVisible();
        expect(await button('Name kürzen').evaluate((element) => element.closest('[inert]') !== null)).toBe(
          true,
        );
        await expect(button('Abschließen')).toHaveCount(0);
        await compare(page, 'entries');
        await expect(main.getByText('Neu: 10001 an 1718, 1.190,00 €, Abschlag')).toBeVisible();
        await expect(main.getByText('Entfällt: 10001 an 8400, 1.190,00 €, Rechnung')).toBeVisible();
        await capture('entries');
      },
    );
    test(
      prefix + ' closes only the reviewed correction and replays after replacement',
      async ({ page }, info) => {
        const { main, button, capture } = await setup(page, info);
        await navigate(page, review);
        await compare(page, 'changed');
        const finish = button('Abschließen');
        await finish.click();
        await expectHeldWrite(page, 'close');
        await expect(finish).toBeDisabled();
        await capture('closing');
        await page.evaluate(() => {
          window.comparison = 'settings';
        });
        await answerHeldWrite(page, 'accounting_export_changed');
        await expect(page.getByRole('alert').filter({ hasText: /Seit deiner Prüfung/ })).toBeVisible();
        await expect(main.getByText(/Beraternummer.*1002 statt 1001/)).toBeVisible();
        await expect(main.getByText('Name Hausverwaltung Birke statt Hausverwaltung Eiche')).toBeVisible();
        await expect(
          main.getByText(/Kundendaten und Einstellungen ändern sich, die Belege bleiben gleich\./),
        ).toBeVisible();
        await capture('settings');
        await page.getByRole('button', { name: 'Hinweis schließen' }).click();
        await finish.click();
        await expectHeldWrite(page, 'close', 'close');
        await answerHeldWrite(page, 'update_failed');
        const outdated = main.getByText(/eventuell nicht mehr aktuell/);
        for (const state of ['failed', 'rejected', 'replaced', 'failed'] as const) {
          await view(page, state);
          await expect(outdated).toHaveCount(state === 'failed' ? 1 : 0);
          await expect(button('Erneut versuchen')).toHaveCount(state === 'failed' ? 1 : 0);
          await expect(finish).toBeEnabled();
        }
        await view(page, 'replaced');
        await expect(main.getByText(/Es kam keine Antwort/)).toBeVisible();
        await capture('retry');
        await finish.click();
        await expectHeldWrite(page, 'close', 'close', 'close');
        const attempts = await page.evaluate(() => window.uiContractWrites.calls.map((c) => c.input));
        expect(attempts).toHaveLength(3);
        expect(attempts[0]).toMatchObject({ replacesExportId: batch.id, fingerprint: 'ab'.repeat(32) });
        expect(attempts[1]).toMatchObject({ replacesExportId: batch.id, fingerprint: 'ef'.repeat(32) });
        expect(attempts[2]).toEqual(attempts[1]);
        await answerHeldWrite(page, null);
        await expect
          .poll(() => page.evaluate(() => window.listNavigationContract.requests))
          .toEqual([path + '40110000-0000-4000-8000-000000000003']);
      },
    );
    test(prefix + ' matches the correction loading frame', async ({ page }, info) => {
      const { button, capture } = await setup(page, info);
      await navigate(page, review);
      await compare(page, 'changed');
      await expect(button('Abschließen')).toBeVisible();
      await startSkeletonGeometry(page);
      const ready = await readSkeletonGeometry(page);
      await view(page, 'loading');
      await expect(button('Abschließen')).toHaveCount(0);
      const loading = await readSkeletonGeometry(page);
      await stopSkeletonGeometry(page);
      await expect(page.getByRole('heading', { name: 'Änderungen an der Übergabe' })).toBeVisible();
      await capture('review-loading');
      expect(
        frameBreaches(loading, ready).map((key) => ({
          key,
          loading: loading.parts[key],
          ready: ready.parts[key],
        })),
      ).toEqual([]);
    });
    test(prefix + ' links to the successor and keeps only download in the menu', async ({ page }, info) => {
      const { main, button, capture } = await setup(page, info);
      await view(page, 'replaced');
      await expect(main.getByRole('link', { name: 'Ersetzt durch Übergabe 7' })).toHaveAttribute(
        'href',
        path + batch.id.slice(0, -1) + '7',
      );
      await expect(main.getByRole('link', { name: 'Konten öffnen' })).toHaveCount(0);
      await capture('replaced');
      await button(menu).click();
      await expect(page.getByRole('menuitem', { name: download })).toBeVisible();
      await expect(page.getByRole('menuitem')).toHaveCount(1);
    });
    test(prefix + ' keeps the last history and totals while stale', async ({ page }, info) => {
      const { main, button, capture } = await setup(page, info);
      await view(page, 'replacement');
      await expect(main.getByRole('link', { name: 'ersetzt Übergabe 2' })).toBeVisible();
      await capture('replacement');
      await view(page, 'failed');
      await expect(main.getByText(/eventuell nicht mehr aktuell/)).toBeVisible();
      await expect(main.getByText('Erika Mustermann')).toBeVisible();
      await expect(main.getByText('Abgeschlossen von Ada Test')).toBeVisible();
      await capture('stale');
      await page.evaluate(() => {
        window.handoverView = 'draft';
      });
      await button('Erneut versuchen').click();
      await expect(button(send)).toBeEnabled();
      await expectNoAxeViolations(page, 'handover', { include: 'main' });
    });
  }
test('only a whole ZIP promotes handover, a transfer never writes and an unanswered save reuses its key', async ({
  page,
}) => {
  await open(page, 375, 'buero');
  const main = page.getByRole('main');
  const button = (name: string) => main.getByRole('button', { name, exact: true });
  const files = button(download);
  const transfer = button(send);
  const name = 'DATEV_3_2026-01-01_2026-01-31.zip';
  const zip = Buffer.from(buildStoredZip({ 'one.csv': new Uint8Array([1]), 'two.csv': new Uint8Array([2]) }));
  const downloads: string[] = [];
  page.on('download', (item) => downloads.push(item.suggestedFilename()));
  const held = Promise.withResolvers<void>();
  let presses = 0;
  await page.route('**/api/buchhaltung?stapel=' + batch.id, async (route) => {
    presses++;
    if (presses === 1 || presses === 4) {
      await held.promise;
      return route.fulfill({ status: 500, json: { error: 'accounting_export_totals_differ' } });
    }
    return route.fulfill({
      contentType: 'application/zip',
      headers: { 'Content-Disposition': `attachment; filename="${name}"` },
      body: presses === 2 ? zip.subarray(0, -1) : zip,
    });
  });
  await files.click();
  await expect(files).toBeDisabled();
  held.resolve();
  await expect(main.getByRole('alert')).toContainText('Kontrollsummen');
  await files.click();
  await expect(main.getByRole('alert')).toContainText('nicht erstellt');
  expect(downloads).toEqual([]);
  expect(await page.evaluate(filledPrimaryActions, 'main')).toEqual([
    { region: 'main', actions: [download] },
  ]);
  await files.click();
  await expect.poll(() => downloads).toEqual([name]);
  expect(presses).toBe(3);
  expect(await page.evaluate(filledPrimaryActions, 'main')).toEqual([{ region: 'main', actions: [send] }]);
  await transfer.click();
  await expectHeldWrite(page, 'handed_over');
  await expect(transfer).toBeDisabled();
  await expect(button('Angenommen')).toHaveCount(0);
  await answerHeldWrite(page, 'update_failed');
  await expect(main.getByRole('alert')).toContainText('Antwort');
  await files.click();
  await expect(main.getByRole('alert').filter({ hasText: 'Kontrollsummen' })).toBeVisible();
  await transfer.click();
  await expectHeldWrite(page, 'handed_over', 'handed_over');
  const calls = await page.evaluate(() => window.uiContractWrites.calls);
  expect(calls[0]).toEqual(calls[1]);
  await page.evaluate(() => {
    window.deferHandoverRefresh = true;
  });
  await answerHeldWrite(page, null);
  await expect(page.getByRole('button', { name: 'Hinweis schließen' })).toBeVisible();
  await expect(transfer).toBeDisabled();
  await page.evaluate(() => {
    window.deferHandoverRefresh = false;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await button('Angenommen').click();
  await expectHeldWrite(page, 'handed_over', 'handed_over', 'accepted');
  await expect(button('Abgelehnt')).toBeDisabled();
  await answerHeldWrite(page, null);
  await expect(main.locator('[data-slot="badge"]').filter({ hasText: 'Angenommen' })).toBeVisible();
});

test('a stale or already rejected handover keeps the reason but blocks submission', async ({ page }) => {
  await open(page, 375, 'admin');
  await view(page, 'handed_over');
  await page.getByRole('main').getByRole('button', { name: 'Abgelehnt' }).click();
  const dialog = page.getByRole('dialog', { name: rejection });
  const field = dialog.getByRole('textbox');
  const submit = dialog.getByRole('button', { name: rejection });
  await field.fill('Konto falsch');
  for (const state of ['failed', 'accepted', 'rejected'] as const) {
    await view(page, state);
    if (state === 'accepted') await expect(submit).toBeEnabled();
    else await expect(submit).toBeDisabled();
    await expect(field).toHaveValue('Konto falsch');
  }
});
test('a failed acceptance stays explained after a colleague rejects and replaces', async ({ page }) => {
  await open(page, 375, 'buero');
  await view(page, 'handed_over');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Angenommen', exact: true }).click();
  await expectHeldWrite(page, 'accepted');
  await page.evaluate(() => {
    window.handoverAccepted = false;
  });
  await view(page, 'rejected');
  await expect(main.getByRole('link', { name: 'Konten öffnen' })).toBeVisible();
  await answerHeldWrite(page, 'state_not_allowed');
  const failure = main
    .getByRole('alert')
    .filter({ hasText: 'Jemand hat diese Übergabe inzwischen geändert' });
  await expect(failure).toHaveCount(1);
  await expect(failure).toBeVisible();
  await view(page, 'replaced');
  await expect(main.getByRole('link', { name: 'Konten öffnen' })).toHaveCount(0);
  await expect(failure).toHaveCount(1);
  await expect(failure).toBeVisible();
});
test('a lost acceptance is explained until it turns out to be recorded', async ({ page }) => {
  await open(page, 375, 'buero');
  await view(page, 'handed_over');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Angenommen', exact: true }).click();
  await expectHeldWrite(page, 'accepted');
  await answerHeldWrite(page, 'update_failed');
  const failure = main.getByRole('alert').filter({ hasText: 'Antwort ist ausgeblieben' });
  await expect(failure).toHaveCount(1);
  await view(page, 'accepted');
  await expect(main.locator('[data-slot="badge"]').filter({ hasText: 'Angenommen' })).toBeVisible();
  await expect(failure).toHaveCount(0);
});
test('a lost rejection that was recorded says so once and keeps the reason', async ({ page }) => {
  await open(page, 375, 'buero');
  await view(page, 'handed_over');
  await page.getByRole('main').getByRole('button', { name: 'Abgelehnt' }).click();
  const dialog = page.getByRole('dialog', { name: rejection });
  const submit = dialog.getByRole('button', { name: rejection });
  await dialog.getByRole('textbox').fill('Konto falsch');
  await submit.click();
  await expectHeldWrite(page, 'rejected');
  await answerHeldWrite(page, 'update_failed');
  await expect(dialog.getByRole('alert')).toContainText('Antwort ist ausgeblieben');
  await view(page, 'rejected');
  await expect(dialog.getByText('Jemand hat diese Übergabe inzwischen geändert')).toHaveCount(1);
  await expect(dialog.getByText('Antwort ist ausgeblieben')).toHaveCount(0);
  await expect(submit).toBeDisabled();
  await expect(dialog.getByRole('textbox')).toHaveValue('Konto falsch');
});
test('a download that fails while a correction arrives stays explained in the review', async ({ page }) => {
  await open(page, 375, 'buero');
  const held = Promise.withResolvers<void>();
  await page.route('**/api/buchhaltung?stapel=' + batch.id, async (route) => {
    await held.promise;
    return route.fulfill({ status: 500, json: { error: 'accounting_export_totals_differ' } });
  });
  const main = page.getByRole('main');
  await page.evaluate(
    (to) => window.listNavigationContract.commit(to, true),
    path + batch.id + '&korrektur=1',
  );
  await view(page, 'rejected');
  await expect(main.getByText(/Es hat sich noch nichts geändert/)).toBeVisible();
  await main.getByRole('button', { name: menu }).click();
  await page.getByRole('menuitem', { name: download }).click();
  await page.evaluate(() => {
    window.comparison = 'changed';
  });
  await view(page, 'rejected');
  await expect(main.getByRole('button', { name: 'Abschließen', exact: true })).toBeEnabled();
  held.resolve();
  await expect(main.getByRole('alert').filter({ hasText: 'Kontrollsummen' })).toHaveCount(1);
});
test('a concurrent acceptance cannot confirm a pending rejection', async ({ page }) => {
  await page.clock.install();
  await open(page, 1280, 'buero');
  await view(page, 'handed_over');
  const main = page.getByRole('main', { includeHidden: true });
  await main.getByRole('button', { name: 'Abgelehnt' }).click();
  const dialog = page.getByRole('dialog', { name: rejection });
  await dialog.getByRole('textbox').fill('Konto falsch');
  await dialog.getByRole('button', { name: rejection }).click();
  await expectHeldWrite(page, 'rejected');
  await view(page, 'accepted');
  await expect(main.locator('[data-slot="badge"]').filter({ hasText: 'Angenommen' })).toBeVisible();
  await page.evaluate(() => {
    window.deferHandoverRefresh = true;
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await main.getByRole('button', { name: menu }).click();
  await expect(page.getByRole('menuitem', { name: 'Doch abgelehnt' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.clock.runFor(16_000);
  await expect(main.getByRole('button', { name: menu })).toHaveCount(0);
  await main.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(main.getByRole('link', { name: 'Konten öffnen' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
});
test('a covered payment kind without bookings still excludes the ZIP', async ({ page }) => {
  await open(page, 1280, 'buero');
  await view(page, 'unsupported');
  const main = page.getByRole('main');
  await expect(main.getByRole('alert')).toContainText('Zahlungen');
  await expect(main.getByRole('button', { name: download })).toHaveCount(0);
});
