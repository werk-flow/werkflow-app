import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { expectDialogFits, expectTouchTargets } from '../audit/support/layout-measure';
import { interactionTargets } from '../../lib/testing/interaction-audit/browser';
import { interactionRoot, measureInteractions } from '../../lib/testing/interaction-audit/measure';
import { switchScheme } from '../../lib/testing/scheme';
import { loadContractBundle } from './open-fixture';

test.beforeEach(async ({ page }, testInfo) => {
  assertWorkspaceTestLock();
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run the styled contracts through test:ui.');
  await page.route('http://localhost/ui-contracts', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  await page.addStyleTag({ path: css });
  const fixture =
    testInfo.annotations.find((entry) => entry.type === 'fixture')?.description ?? 'presentation';
  await page.evaluate((selection) => {
    if (selection !== 'presentation' && selection !== 'interaction-registry' && selection !== 'list-drafts')
      throw new Error('Unknown styled presentation fixture');
    window.uiContractFixture = selection;
  }, fixture);
  await loadContractBundle(page);
});

for (const scheme of ['light', 'dark'] as const) {
  test(
    `registry actions answer on touch-down in ${scheme}`,
    {
      annotation: { type: 'fixture', description: 'interaction-registry' },
    },
    async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await switchScheme(page, scheme);
      await expect(page.getByRole('tab', { name: 'Tag', exact: true })).toBeEnabled();
      const breaches = await measureInteractions(
        page,
        { role: 'employee', id: 'registry', width: 375, scheme },
        page.getByRole('region', { name: 'Aktionen', exact: true }),
      );
      expect(breaches.filter((key) => key.startsWith('press|'))).toEqual([]);
      await expect(
        page.getByRole('region', { name: 'Aktionen', exact: true }).locator('[data-pressed]'),
      ).toHaveCount(0);
      await expect(page.getByRole('checkbox', { name: 'Bestätigt' })).toBeChecked();
    },
  );
}

test(
  'a draft of a new job, project or customer opens nothing, and the confirmed row has its link',
  { annotation: { type: 'fixture', description: 'list-drafts' } },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const kind of ['Auftrag', 'Projekt', 'Kunde']) {
      const row = (state: string) => page.getByRole('region', { name: `${kind} ${state}`, exact: true });
      await expect(
        row('Entwurf')
          .getByText(/^Heizung austauschen/)
          .filter({ visible: true }),
      ).toHaveCount(1);
      // The record does not exist yet: no link to read, to tab to or to preload.
      await expect(row('Entwurf').locator('a, [href], [tabindex]')).toHaveCount(0);
      await expect(row('Bestätigt').getByRole('link').filter({ visible: true })).toHaveCount(1);
    }
  },
);

test(
  'a phone opens a cut record title and shows the quick actions; a value shows its edit button there, and on desktop on hover',
  { annotation: { type: 'fixture', description: 'interaction-registry' } },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const record = page
      .getByRole('region', { name: 'Anfragedetails' })
      .locator('[data-pattern="record-page"]');
    const title = record.getByRole('heading', { level: 1 }).getByRole('button');
    await expect(title).toHaveAttribute('aria-expanded', 'false');
    await title.click();
    await expect(title).toHaveAttribute('aria-expanded', 'true');
    await title.click();
    await expect(title).toHaveAttribute('aria-expanded', 'false');
    for (const name of ['Anrufen', 'Route'])
      await expect(record.getByRole('link', { name, exact: true })).toBeVisible();
    await page.mouse.move(0, 0);
    const edit = page.getByRole('button', { name: 'Bezeichnung bearbeiten', exact: true });
    await expect(edit).toHaveCSS('opacity', '1');
    await page.setViewportSize({ width: 1280, height: 812 });
    await expect(edit).toHaveCSS('opacity', '0');
    await edit.hover();
    await expect(edit).toHaveCSS('opacity', '1');
  },
);

test(
  'employee controls retain 44 px targets outside the main region, including portals',
  {
    annotation: { type: 'fixture', description: 'interaction-registry' },
  },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByRole('tab', { name: 'Tag', exact: true })).toBeEnabled();
    // A banner slides in from opacity 0, where its controls count as hidden.
    await expect(page.getByRole('alert')).toHaveCSS('opacity', '1');
    const targets = await interactionTargets(interactionRoot(page));
    expect(targets.filter((target) => !target.hidden && (target.small || target.smallText))).toEqual([]);
  },
);

test.describe('844 px with a touch pointer', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test(
    'a field worker on a wide touch screen gets 44 px targets',
    { annotation: { type: 'fixture', description: 'interaction-registry' } },
    async ({ page }) => {
      await expect(page.getByRole('button', { name: 'Kalender', exact: true })).toBeEnabled();
      await expectTouchTargets(interactionRoot(page), 'employee at 844 px');
    },
  );
});

test(
  'a portalled selection keeps its search text at 16 px and its actions at 44 px',
  {
    annotation: { type: 'fixture', description: 'interaction-registry' },
  },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('combobox', { name: 'Fachbereich' }).click();
    const popup = page.getByRole('dialog');
    await expect(page.getByRole('listbox', { name: 'Fachbereich' })).toBeVisible();
    const identity = { role: 'employee', id: 'selection', width: 375, scheme: 'light' };
    expect(await measureInteractions(page, identity, popup)).toEqual([]);
    await popup.getByRole('textbox', { name: 'Fachbereich suchen' }).fill('Ku');
    expect(await measureInteractions(page, identity, popup)).toEqual([]);
  },
);

test(
  'the arrow keys keep the focus on the status tabs when a tab has no results, and lead back',
  { annotation: { type: 'fixture', description: 'interaction-registry' } },
  async ({ page }) => {
    const list = page.getByRole('region', { name: 'Anfragenliste' });
    const open = list.getByRole('tab', { name: /Offen/ });
    const closed = list.getByRole('tab', { name: /Erledigt/ });
    await open.focus();
    await page.keyboard.press('ArrowRight');
    await expect(list.getByText('Noch keine erledigten Aufgaben')).toBeVisible();
    await expect(closed).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(list.getByRole('heading', { name: 'Heute' })).toBeVisible();
    await expect(open).toBeFocused();
  },
);

test('replacements animate with only one live actionable banner; stale dismissal cannot remove the new one', async ({
  page,
}) => {
  await page.clock.install();
  await page.getByRole('button', { name: 'Erster Hinweis', exact: true }).click();
  await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
  await page.getByRole('button', { name: 'Zweiter Hinweis', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('Zweiter Hinweis');
  await page.clock.fastForward(200);
  await expect(page.getByRole('button', { name: 'Hinweis schließen' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  await page.clock.fastForward(200);
  await expect(page.getByRole('alert')).toContainText('Aktion abgeschlossen');
});

test('a long unbroken name in a banner leaves its close button on the phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Langer Name', exact: true }).click();
  // A banner that stays has no other way out, and the layout audit skips fixed elements.
  await expect(page.getByRole('button', { name: 'Hinweis schließen' })).toBeInViewport({ ratio: 1 });
});

test('a long confirmation without a scroll body keeps its footer actions in reach at 375 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Lange Bestätigung öffnen' }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Organisation „Probe“ löschen?' });
  // The content is taller than the layer, so the layer itself scrolls.
  expect(await confirmation.evaluate((layer) => layer.scrollHeight > layer.clientHeight)).toBe(true);
  await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  await expectDialogFits(confirmation, 'long confirmation at 375');
  // Focusing the action scrolls the footer into view by itself; the sticky footer must also hold at the top and midway.
  for (const position of [0, 0.5]) {
    await confirmation.evaluate((layer, ratio) => {
      layer.scrollTop = (layer.scrollHeight - layer.clientHeight) * ratio;
    }, position);
    await expectDialogFits(confirmation, `long confirmation at 375, scrolled to ${position * 100} %`);
  }
  // A refusal shows above the actions: at the end of the long text it would be out of view.
  await confirmation.evaluate((layer) => layer.scrollTo(0, 0));
  await confirmation.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(confirmation.getByRole('alert')).toBeInViewport();
});

test('the shared confirm-and-action dialog stays open while its request runs and on failure, and closes on success', async ({
  page,
}) => {
  const answer = (value: string | null | 'throw') =>
    page.evaluate(
      (sent) => window.uiContractConfirmAnswer?.(sent === 'throw' ? new Error('lost') : sent),
      value,
    );
  await page.getByRole('button', { name: 'Team auflösen' }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Team „Probe“ auflösen?' });
  const confirm = confirmation.getByRole('button', { name: 'Team auflösen' });
  // The dialog opens on „Abbrechen“; the keyboard reaches the action from there.
  await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await confirm.click();
  // Running: busy, and neither Escape nor Abbrechen closes it.
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeVisible();

  await answer('Das Team konnte nicht aufgelöst werden.');
  await expect(confirmation.getByRole('alert')).toHaveText('Das Team konnte nicht aufgelöst werden.');
  await expect(confirm).toBeEnabled();

  // A lost request keeps it open too, with a general sentence.
  await confirm.click();
  await answer('throw');
  await expect(confirmation.getByRole('alert')).toHaveText(
    'Das hat nicht geklappt. Bitte versuche es erneut.',
  );

  await confirm.click();
  await expect(confirmation.getByRole('alert')).toHaveCount(0);
  await answer(null);
  await expect(confirmation).toHaveCount(0);
});

test('a scrolling page body becomes a tab stop while its only reachable control is disabled', async ({
  page,
}) => {
  const section = page.getByRole('region', { name: 'Seitenkörper' });
  const bodyRegion = section.getByRole('region', { name: 'Seiteninhalt' });
  await expect(section.getByRole('button', { name: 'Einziger Knopf' })).toBeEnabled();
  // The enabled button is the keyboard's way in, so the body adds no tab stop of its own.
  await expect(bodyRegion).toHaveCount(0);
  await section.getByRole('button', { name: 'Knopf umschalten' }).click();
  await expect(section.getByRole('button', { name: 'Einziger Knopf' })).toBeDisabled();
  // The button inside the hidden subtree cannot take focus either, so the body must.
  await expect(bodyRegion).toHaveAttribute('tabindex', '0');
  await section.getByRole('button', { name: 'Knopf umschalten' }).click();
  await expect(bodyRegion).toHaveCount(0);
});

test('a two-minute activity has a readable label and opens from its center', async ({ page }) => {
  const block = page.getByRole('region', { name: 'Kurze Fahrt' }).getByRole('button');
  const box = await block.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(72);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await expect(block).toContainText('Fahrt');
  await expect(block).toContainText('2');
  await block.click();
  await expect(page.getByLabel('Zeitblock geöffnet')).toHaveText('Ja');
});
