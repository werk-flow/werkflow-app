import { switchScheme } from '@/lib/testing/scheme';
import { expect, test, type Page, type Request } from '@playwright/test';
import { IDS_SHOP_JOB_ID, IDS_SHOP_LOCATION_ID } from './ids-shop-target';
import { openContractFixture } from './open-fixture';

// „Im Shop bestellen“ (docs/features/inventory.md, "Opening a wholesaler's
// shop"): without a stored wholesaler login the dialog says so and hides the
// shop button, and only an Admin gets the way to Einstellungen. With one,
// a complete form posts wholesaler and target natively to /api/ids/shop in a
// new window and closes; an incomplete one marks and focuses its first field.

const NORDROHR = { key: 'nordrohr', name: 'Großhandel Nordrohr', connected: true };
const WESTROHR = { key: 'westrohr', name: 'Großhandel Westrohr', connected: false };

async function openShop(page: Page, setup: Window['uiContractIdsShop'], from: 'job' | 'orders') {
  await openContractFixture(page, 'ids-shop', { stylesheet: true });
  await page.evaluate((contract) => {
    window.uiContractIdsShop = contract;
  }, setup);
  await page
    .getByRole('button', {
      name: from === 'job' ? 'Shop für den Auftrag' : 'Shop aus Bestellungen',
      exact: true,
    })
    .click();
  return page.getByRole('dialog', { name: 'Im Shop bestellen' });
}

/** The fields of the form post the opened window sends, which the route here answers with a blank page. */
async function interceptShopPost(page: Page): Promise<Request[]> {
  const posts: Request[] = [];
  await page.context().route('http://localhost/api/ids/shop', (route) => {
    posts.push(route.request());
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Shop</title>' });
  });
  return posts;
}

function postedFields(request: Request): Record<string, string> {
  const fields: Record<string, string> = {};
  const body = request.postData() ?? '';
  const boundary = /boundary=(.+)$/.exec(request.headers()['content-type'] ?? '')?.[1];
  if (boundary) {
    for (const part of body.split(`--${boundary}`)) {
      const match = /name="([^"]+)"\r\n\r\n([\s\S]*)\r\n$/.exec(part);
      if (match?.[1]) fields[match[1]] = match[2] ?? '';
    }
    return fields;
  }
  for (const [name, value] of new URLSearchParams(body)) fields[name] = value;
  return fields;
}

test('without a stored login an Admin gets the way to Einstellungen and no shop button', async ({ page }) => {
  const dialog = await openShop(page, { role: 'admin', choices: [WESTROHR] }, 'job');
  await expect(dialog.getByText('Kein Großhandelszugang eingerichtet', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Einstellungen → Großhändler' })).toHaveAttribute(
    'href',
    '/einstellungen/grosshaendler',
  );
  await expect(dialog.getByRole('button', { name: /^(Im Shop bestellen|Shop öffnen)$/ })).toHaveCount(0);
});

test('without a stored login Büro learns who sets it up, with no link', async ({ page }) => {
  const dialog = await openShop(page, { role: 'buero', choices: [] }, 'orders');
  await expect(dialog.getByText('Kein Großhandelszugang eingerichtet', { exact: true })).toBeVisible();
  await expect(
    dialog.getByText(
      'Ein Admin richtet den Zugang zu deinem Großhändler unter Einstellungen → Großhändler ein.',
    ),
  ).toBeVisible();
  await expect(dialog.getByRole('link')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^(Im Shop bestellen|Shop öffnen)$/ })).toHaveCount(0);
});

for (const width of [320, 375, 700, 1280]) {
  for (const result of ['connected', 'empty', 'failed'] as const) {
    test(`the order sheet keeps its position and height at ${width}px when the read returns ${result}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await switchScheme(page, 'light', { reducedMotion: 'reduce' });
      const dialog = await openShop(page, { role: 'admin', choices: 'held' }, 'orders');
      await expect(dialog.locator('form')).toHaveAttribute('aria-busy', 'true');
      const before = await dialog.boundingBox();
      await page.evaluate(
        (choices) => window.releaseShop?.(choices),
        result === 'failed' ? null : result === 'connected' ? [NORDROHR] : [],
      );
      if (result === 'failed')
        await expect(dialog.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
      else if (result === 'connected')
        await expect(dialog.getByRole('combobox', { name: 'Großhändler' })).toHaveText(NORDROHR.name);
      else await expect(dialog.getByText('Kein Großhandelszugang eingerichtet')).toBeVisible();
      expect(await dialog.boundingBox()).toEqual(before);
    });
  }
}

test('the choices show a skeleton while they load and a retry when they fail', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const loading = await openShop(page, { role: 'admin', choices: 'held' }, 'job');
  await expect(loading.locator('[aria-busy="true"]')).toBeVisible();
  await expect(loading.getByRole('button', { name: 'Shop öffnen' })).toHaveCount(0);
  // The way out stands on a phone too, before anything has arrived.
  await expect(loading.getByRole('button', { name: 'Abbrechen', exact: true })).toBeVisible();
  // The Auftrag is fixed, so only the wholesaler is asked, here and once the choices arrive.
  await expect(loading.getByText('Großhändler', { exact: true })).toBeVisible();
  await expect(loading.getByText('Bestellen für', { exact: true })).toHaveCount(0);

  const failed = await openShop(page, { role: 'admin', choices: 'failed' }, 'job');
  await expect(failed.getByText('Die Großhändler konnten nicht geladen werden')).toBeVisible();
  await expect(failed.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
});

test("an Auftrag's shop posts the only connected wholesaler and the Auftrag in a new window, then closes", async ({
  page,
}) => {
  const posts = await interceptShopPost(page);
  const dialog = await openShop(page, { role: 'buero', choices: [NORDROHR, WESTROHR] }, 'job');
  await expect(dialog.getByRole('combobox', { name: 'Großhändler' })).toHaveText('Großhandel Nordrohr');
  const opened = page.context().waitForEvent('page');
  await dialog.getByRole('button', { name: 'Shop öffnen', exact: true }).click();
  await (await opened).waitForLoadState();
  await expect(dialog).toHaveCount(0);
  expect(posts).toHaveLength(1);
  const [post] = posts;
  expect(post?.method()).toBe('POST');
  expect(post ? postedFields(post) : null).toEqual({
    wholesalerKey: 'nordrohr',
    targetKind: 'job',
    targetId: IDS_SHOP_JOB_ID,
  });
});

test('from Bestellungen an incomplete form marks and focuses its first field, and a Lager target posts', async ({
  page,
}) => {
  const posts = await interceptShopPost(page);
  const second = { key: 'suedrohr', name: 'Großhandel Südrohr', connected: true };
  const dialog = await openShop(page, { role: 'admin', choices: [NORDROHR, second] }, 'orders');
  await dialog.getByRole('button', { name: 'Shop öffnen', exact: true }).click();
  const wholesaler = dialog.getByRole('combobox', { name: 'Großhändler' });
  await expect(wholesaler).toBeFocused();
  await expect(dialog.getByText('Wähle den Großhändler.')).toBeVisible();
  expect(posts).toHaveLength(0);

  await wholesaler.click();
  await page.getByRole('option', { name: 'Großhandel Südrohr', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Bestellen für' }).click();
  await page.getByRole('option', { name: 'Lager', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Lager' }).click();
  await page.getByRole('option', { name: 'Hauptlager' }).click();
  const opened = page.context().waitForEvent('page');
  await dialog.getByRole('button', { name: 'Shop öffnen', exact: true }).click();
  await (await opened).waitForLoadState();
  await expect(dialog).toHaveCount(0);
  expect(posts.map(postedFields)).toEqual([
    { wholesalerKey: 'suedrohr', targetKind: 'location', targetId: IDS_SHOP_LOCATION_ID },
  ]);
});
