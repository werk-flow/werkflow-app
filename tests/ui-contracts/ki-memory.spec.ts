import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Was WerkFlow KI sich merkt“ (werk-flow/werkflow-planning#538): a save shows
// in its first frame, and text typed while it is held stays once the saved note
// arrives. A note saved elsewhere replaces a draft nobody touched, and leaves a
// draft being edited with a notice that the note changed.
test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'ki-memory');
});

const note = (page: Page) => page.getByRole('textbox', { name: 'Deine Notiz' });
const changedNotice = (page: Page) => visibleText(page, 'Die Notiz wurde inzwischen anders gespeichert.');

/** Saves `content` as the note from another tab: the route renders again. */
async function savedElsewhere(page: Page, content: string): Promise<void> {
  await page.evaluate((text) => {
    const stored = window.uiContractMemory;
    const version = stored.version + 1;
    const kept = { version, content: text, source: 'person' as const, createdAt: '2026-12-04T11:00:00.000Z' };
    window.uiContractMemory = { content: text, version, versions: [kept, ...stored.versions] };
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, content);
}

test('a save shows at once, and text typed while it is held stays after the saved note arrives', async ({
  page,
}) => {
  const save = page.getByRole('button', { name: 'Speichern' });
  await note(page).fill('Kurze Antworten, bitte.\nAngebote mit Skonto.');
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expectHeldWrite(page, 'save-person-memory');
  await note(page).fill('Kurze Antworten, bitte.\nAngebote mit Skonto.\nIch bin Monteur.');

  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Aktuell', true)).toBeVisible();
  await expect(note(page)).toHaveValue('Kurze Antworten, bitte.\nAngebote mit Skonto.\nIch bin Monteur.');
  await expect(changedNotice(page)).toHaveCount(0);
  await expect(save).toBeEnabled();
});

test('a note saved elsewhere replaces an untouched draft and keeps an edited one with its notice', async ({
  page,
}) => {
  await savedElsewhere(page, 'Von einem anderen Gerät.');
  await expect(note(page)).toHaveValue('Von einem anderen Gerät.');
  await expect(changedNotice(page)).toHaveCount(0);

  await note(page).fill('Meine Änderung');
  await savedElsewhere(page, 'Noch einmal anders.');
  await expect(note(page)).toHaveValue('Meine Änderung');
  await expect(changedNotice(page)).toBeVisible();
  await page.getByRole('button', { name: 'Gespeicherte Fassung laden' }).click();
  await expect(note(page)).toHaveValue('Noch einmal anders.');
  await expect(changedNotice(page)).toHaveCount(0);
});

test('a save answered before its note arrives stays busy, then keeps the saved text', async ({ page }) => {
  await page.evaluate(() => {
    window.uiContractMemoryRefreshLate = true;
  });
  const save = page.getByRole('button', { name: 'Speichern' });
  await note(page).fill('Angebote mit Skonto.');
  await save.click();
  await expectHeldWrite(page, 'save-person-memory');
  await answerHeldWrite(page, null);
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(note(page)).toHaveValue('Angebote mit Skonto.');
  await expect(changedNotice(page)).toHaveCount(0);

  await page.evaluate(() => window.uiContractMemoryReleaseRefresh?.());
  await expect(save).toBeEnabled();
  await expect(note(page)).toHaveValue('Angebote mit Skonto.');
  await expect(visibleText(page, 'Aktuell', true)).toBeVisible();
  await expect(changedNotice(page)).toHaveCount(0);
});

test('a draft typed back to the old text while the save is held stays after the saved note arrives', async ({
  page,
}) => {
  const save = page.getByRole('button', { name: 'Speichern' });
  await note(page).fill('Angebote mit Skonto.');
  await save.click();
  await expectHeldWrite(page, 'save-person-memory');
  await note(page).fill('Kurze Antworten, bitte.');

  await answerHeldWrite(page, null);
  await expect(save).toBeEnabled();
  await expect(note(page)).toHaveValue('Kurze Antworten, bitte.');
  await expect(changedNotice(page)).toHaveCount(0);
});
