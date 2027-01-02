import { expect, test, type Page } from '@playwright/test';
import type { OrgRole } from '@/lib/roles';
import type { WholesalerConnectionView } from '@/lib/wholesaler-access/connection-input';
import { selectFromSearchable, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// Einstellungen → Großhändler: what each login form sends, what stays after a refusal, and that Büro reads
// only whether a login is stored.
const SUPPLIER = '00000000-0000-4000-8000-0000000000f1';
const suppliers = [{ id: SUPPLIER, name: 'Sanitär Musterlager' }];
const stored = { setAt: '2026-12-04T09:00:00Z', setByName: 'Mara Muster' };
const CONNECTION = {
  id: '00000000-0000-4000-8000-0000000000c1',
  revision: 'r1',
  supplierName: 'Großhandel Nordrohr',
  userName: 'sonnenberg',
  customerNumber: '40711',
  password: stored,
  clientSecret: stored,
};
const wholesaler = (
  name: 'Nordrohr' | 'Westrohr',
  connection: WholesalerConnectionView['connection'],
): WholesalerConnectionView => ({
  key: name.toLowerCase(),
  name: `Großhandel ${name}`,
  passwordNeeded: name === 'Nordrohr',
  connection,
});
const ONE_STORED = {
  wholesalers: [wholesaler('Nordrohr', CONNECTION), wholesaler('Westrohr', null)],
  suppliers,
};

async function open(
  page: Page,
  {
    role = 'admin',
    width = 1280,
    read = ONE_STORED,
    path = 'grosshaendler',
    heading = path === 'kunden' ? 'Kunden' : role === 'admin' ? 'Großhändler' : 'Großhändler-Zugänge',
  }: {
    role?: OrgRole;
    width?: number;
    read?: Window['wholesalerRead'];
    path?: string;
    heading?: string;
  } = {},
) {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript(
    (state) => {
      window.sidebarFitRole = state.role;
      window.sidebarSettings = 'section';
      if (state.read !== undefined) window.wholesalerRead = state.read;
      if (location.pathname === '/ui-contracts')
        history.replaceState(null, '', `/einstellungen/${state.path}`);
    },
    { role, read, path },
  );
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    heading,
  });
}
const login = (page: Page, name: string) => page.getByRole('form', { name: `Großhandel ${name}` });
const lastInput = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input);

test('a new login asks for what is missing, sends the chosen supplier and keeps its entries when refused', async ({
  page,
}) => {
  await open(page, { read: { ...ONE_STORED, wholesalers: [wholesaler('Nordrohr', null)] } });
  const form = login(page, 'Nordrohr');
  const save = form.getByRole('button', { name: 'Zugang speichern' });
  await save.click();
  await expect(form.getByLabel('Benutzername')).toBeFocused();
  await expect(form.getByText('Gib das Passwort ein.')).toBeVisible();
  await selectFromSearchable(page, form.getByRole('combobox', { name: 'Lieferant' }), 'Sanitär Musterlager');
  await form.getByLabel('Benutzername').fill('sonnenberg');
  await form.getByLabel('Passwort', { exact: true }).fill('ausgedacht');
  await save.click();
  await expectHeldWrite(page, 'save');
  await expect(form.getByRole('button', { name: 'Speichert…' })).toBeDisabled();
  expect(await lastInput(page)).toEqual({
    organizationId: 'org-a',
    wholesalerKey: 'nordrohr',
    supplier: { kind: 'existing', supplierId: SUPPLIER },
    expectedConnectionId: null,
    expectedRevision: null,
    userName: 'sonnenberg',
    customerNumber: '',
    password: 'ausgedacht',
    clientSecret: { kind: 'keep' },
  });
  await answerHeldWrite(page, 'supplier_connected');
  await expect(form.getByText('Dieser Lieferant hat schon einen anderen Großhändler-Zugang.')).toBeVisible();
  await expect(form.getByLabel('Benutzername')).toHaveValue('sonnenberg');
  await save.click();
  await expectHeldWrite(page, 'save', 'save');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Der Zugang zu Großhandel Nordrohr wurde gespeichert.')).toBeVisible();
});

test('a stored secret shows who set it and when, and each change to it can be taken back', async ({
  page,
}) => {
  await open(page);
  const form = login(page, 'Nordrohr');
  const password = form.getByRole('group', { name: 'Passwort' });
  const secret = form.getByRole('group', { name: 'Client-Secret' });
  await expect(password).toContainText('Gespeichert am 04.12.2026 von Mara Muster');
  await expect(password.getByRole('button', { name: 'Entfernen' })).toHaveCount(0);

  await password.getByRole('button', { name: 'Ersetzen' }).click();
  const input = form.getByLabel('Passwort', { exact: true });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await form.getByRole('button', { name: 'Nicht ersetzen' }).click();
  await expect(password).toContainText('Gespeichert am');

  await secret.getByRole('button', { name: 'Entfernen' }).click();
  await expect(secret).toContainText('Wird beim Speichern entfernt.');
  await secret.getByRole('button', { name: 'Nicht entfernen' }).click();
  await secret.getByRole('button', { name: 'Entfernen' }).click();
  await form.getByRole('button', { name: 'Zugang speichern' }).click();
  await expectHeldWrite(page, 'save');
  expect(await lastInput(page)).toMatchObject({
    expectedConnectionId: CONNECTION.id,
    expectedRevision: 'r1',
    password: null,
    clientSecret: { kind: 'remove' },
  });
  await answerHeldWrite(page, null);
});

test('only the first login still missing has the filled button, and removing one asks first', async ({
  page,
}) => {
  await open(page);
  const save = (name: string) => login(page, name).getByRole('button', { name: 'Zugang speichern' });
  await expect(save('Westrohr')).toHaveClass(/\bbg-primary\b/);
  await expect(save('Nordrohr')).not.toHaveClass(/\bbg-primary\b/);
  await expect(page.getByRole('button', { name: 'Zugang entfernen' })).toHaveCount(1);

  const remove = login(page, 'Nordrohr').getByRole('button', { name: 'Zugang entfernen' });
  await remove.click();
  const question = page.getByRole('alertdialog', { name: 'Zugang zu Großhandel Nordrohr entfernen?' });
  await question.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(remove).toBeFocused();
  await remove.click();
  await question.getByRole('button', { name: 'Zugang entfernen' }).click();
  await expectHeldWrite(page, 'remove');
  expect(await lastInput(page)).toEqual({
    organizationId: 'org-a',
    wholesalerKey: 'nordrohr',
    connectionId: CONNECTION.id,
    revision: 'r1',
  });
  await answerHeldWrite(page, 'connection_changed');
  await expect(question).toContainText('Der Zugang hat sich inzwischen geändert. Lade die Seite neu.');
});

test('a failed refresh keeps the entries, and a newer save of the same login starts its form again', async ({
  page,
}) => {
  await open(page);
  const nordrohr = login(page, 'Nordrohr').getByLabel('Benutzername');
  const westrohr = login(page, 'Westrohr').getByLabel('Benutzername');
  await nordrohr.fill('entwurf');
  await westrohr.fill('entwurf');
  await page.evaluate(() => window.readWholesalers?.(null));
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
  await expect(nordrohr).toHaveValue('entwurf');
  const newer = {
    ...ONE_STORED,
    wholesalers: [
      wholesaler('Nordrohr', { ...CONNECTION, revision: 'r2', userName: 'mondberg' }),
      wholesaler('Westrohr', null),
    ],
  };
  await page.evaluate((read) => window.readWholesalers?.(read), newer);
  await expect(nordrohr).toHaveValue('mondberg');
  await expect(westrohr).toHaveValue('entwurf');
});

for (const role of ['admin', 'buero'] as const)
  test(`without wholesalers ${role} reads what comes, and a failed read says so before and after that`, async ({
    page,
  }) => {
    await open(page, { role, read: null, heading: 'Großhändler' });
    const main = page.getByRole('main');
    const failure = main.getByText('Großhändler-Zugänge nicht geladen');
    const empty = main.getByText('Noch keine Großhändler verfügbar');
    await expect(failure).toBeVisible();
    await page.evaluate(() => window.readWholesalers?.({ wholesalers: [], suppliers: [] }));
    await expect(empty).toBeVisible();
    await expect(failure).toHaveCount(0);
    await page.evaluate(() => window.readWholesalers?.(null));
    await expect(failure).toBeVisible();
    await expect(empty).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  });

test('Büro reads only whether a login is stored', async ({ page }) => {
  await open(page, { role: 'buero' });
  const main = page.getByRole('main');
  await expect(main.getByText('Die Zugangsdaten richtet ein Admin ein.')).toBeVisible();
  await expect(main.getByRole('listitem').filter({ hasText: 'Nordrohr' })).toContainText(
    'Zugang eingerichtet: ja',
  );
  await expect(main.getByRole('listitem').filter({ hasText: 'Westrohr' })).toContainText(
    'Zugang eingerichtet: nein',
  );
  await expect(main.getByRole('textbox')).toHaveCount(0);
  await expect(main.getByText('sonnenberg')).toHaveCount(0);
});

// The rendered comparison opens the page as Admin only.
for (const role of ['admin', 'buero'] as const)
  for (const width of [375, 1280])
    test(`the loading view holds the place of ${role}'s page at ${width} px`, async ({ page }) => {
      const read = { suppliers, wholesalers: [wholesaler('Nordrohr', null), wholesaler('Westrohr', null)] };
      await open(page, { role, width, read, path: 'kunden' });
      const main = page.getByRole('main');
      const navigation =
        width < 1024
          ? main.getByRole('navigation')
          : page.getByRole('complementary', { name: 'Einstellungsbereiche' });
      const parts = () =>
        main
          .locator('[data-slot="form-group"], [data-slot="field"], [data-slot="list-row"]')
          .filter({ visible: true })
          .evaluateAll((nodes) =>
            nodes.map((node) => {
              const { x, y, width, height } = node.getBoundingClientRect();
              return [x, y, width, height].map(Math.round);
            }),
          );
      await navigation.getByRole('link', { name: 'Großhändler', exact: true }).click();
      const waiting = main.locator('[data-slot="skeleton"]').filter({ visible: true });
      await expect(waiting).not.toHaveCount(0);
      const held = await parts();
      await page.evaluate(() => window.sidebarSettingsLoaded?.());
      await expect(waiting).toHaveCount(0);
      expect(held.length).toBeGreaterThan(2);
      expect(await parts()).toEqual(held);
    });
