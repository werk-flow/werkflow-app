import { expect, test, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Was WerkFlow KI sich merkt“ (werk-flow/werkflow-planning#538): a save shows
// in its first frame, and text typed while it is held stays once the saved note
// arrives. A note saved elsewhere replaces a draft nobody touched, and leaves a
// draft being edited with a notice that the note changed.
const note = (page: Page) => page.getByRole('textbox', { name: 'Deine Notiz' });
const changedNotice = (page: Page) => visibleText(page, 'Die Notiz wurde inzwischen anders gespeichert.');

/** The note as stored, apart from the editor's draft. */
const storedNote = (page: Page) =>
  page.evaluate(() => [window.uiContractMemory.content, window.uiContractMemory.version]);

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
  await openContractFixture(page, 'ki-memory');
  const save = page.getByRole('button', { name: 'Speichern' });
  await note(page).fill('Kurze Antworten, bitte.\nAngebote mit Skonto.');
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expectHeldWrite(page, 'save-person-memory');
  await note(page).fill('Kurze Antworten, bitte.\nAngebote mit Skonto.\nIch bin Monteur.');

  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Aktuell', true)).toBeVisible();
  expect(await storedNote(page)).toEqual(['Kurze Antworten, bitte.\nAngebote mit Skonto.', 2]);
  await expect(note(page)).toHaveValue('Kurze Antworten, bitte.\nAngebote mit Skonto.\nIch bin Monteur.');
  await expect(changedNotice(page)).toHaveCount(0);
  await expect(save).toBeEnabled();
});

test('a note saved elsewhere replaces an untouched draft and keeps an edited one with its notice', async ({
  page,
}) => {
  await openContractFixture(page, 'ki-memory');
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
  // Loading the saved note is no save: the first write is the person's own, of the loaded text.
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'save-person-memory');
  expect(await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input))).toEqual([
    {
      organizationId: '00000000-0000-4000-8000-0000000000a1',
      expectedVersion: 3,
      content: 'Noch einmal anders.',
    },
  ]);
});

test('a save answered before its note arrives stays busy, then keeps the saved text', async ({ page }) => {
  await openContractFixture(page, 'ki-memory');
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
  expect(await storedNote(page)).toEqual(['Angebote mit Skonto.', 2]);
  await expect(visibleText(page, 'Aktuell', true)).toBeVisible();
  await expect(changedNotice(page)).toHaveCount(0);
});

test('a draft typed back to the old text while the save is held stays after the saved note arrives', async ({
  page,
}) => {
  await openContractFixture(page, 'ki-memory');
  const save = page.getByRole('button', { name: 'Speichern' });
  await note(page).fill('Angebote mit Skonto.');
  await save.click();
  await expectHeldWrite(page, 'save-person-memory');
  await note(page).fill('Kurze Antworten, bitte.');

  await answerHeldWrite(page, null);
  await expect(save).toBeEnabled();
  expect(await storedNote(page)).toEqual(['Angebote mit Skonto.', 2]);
  await expect(note(page)).toHaveValue('Kurze Antworten, bitte.');
  await expect(changedNotice(page)).toHaveCount(0);
});

test('a refused save keeps the typed text, also when it matches the saved note, and a note saved elsewhere leaves it', async ({
  page,
}) => {
  await openContractFixture(page, 'ki-memory');
  const save = page.getByRole('button', { name: 'Speichern' });
  await note(page).fill('Angebote mit Skonto.');
  await save.click();
  await expectHeldWrite(page, 'save-person-memory');
  await note(page).fill('Kurze Antworten, bitte.');
  await answerHeldWrite(page, 'update_failed');
  await expect(page.getByRole('alert')).toContainText('Die Notiz konnte nicht gespeichert werden.');
  expect(await storedNote(page)).toEqual(['Kurze Antworten, bitte.', 1]);

  await savedElsewhere(page, 'Von einem anderen Gerät.');
  await expect(note(page)).toHaveValue('Kurze Antworten, bitte.');
  await expect(changedNotice(page)).toBeVisible();
});

test('a refresh whose read fails keeps the draft and marks the note as possibly outdated', async ({
  page,
}) => {
  await openContractFixture(page, 'ki-memory');
  await note(page).fill('Meine Änderung');
  await page.evaluate(() => {
    window.uiContractMemoryReadFails = true;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(visibleText(page, 'Diese Angaben konnten nicht aktualisiert werden')).toBeVisible();
  const stale = page.getByRole('main').locator('[data-stale] [inert]');
  await expect(stale.locator('[data-pattern-region="actions"]')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'WerkFlow KI' })).toHaveAttribute('href', '/ki');
  await expect(stale.locator('textarea')).toHaveValue('Meine Änderung');

  await page.evaluate(() => {
    window.uiContractMemoryReadFails = false;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(textInDom(page, 'Diese Angaben konnten nicht aktualisiert werden')).toHaveCount(0);
  await expect(note(page)).toHaveValue('Meine Änderung');
});

test('the personal form has one way back and Save as its only form action', async ({ page }) => {
  await openContractFixture(page, 'ki-memory');
  const root = page.getByRole('main').locator('[data-pattern="form"]');
  await expect(root).toHaveCount(1);
  await expect(root.getByRole('link', { name: 'WerkFlow KI' })).toHaveAttribute('href', '/ki');
  const actions = root.locator('[data-pattern-region="actions"]');
  await expect(actions.getByRole('button')).toHaveText(['Speichern']);
  await expect(actions.getByRole('link')).toHaveCount(0);
});

test('restoring a version never submits or discards a draft', async ({ page }) => {
  await openContractFixture(page, 'ki-memory');
  await savedElsewhere(page, 'Meine zweite Fassung.');
  await expect(note(page)).toHaveValue('Meine zweite Fassung.');
  const restore = page.getByRole('button', { name: 'Zurückholen' });
  await note(page).fill('Dieser Entwurf darf nicht als neue Fassung gespeichert werden.');
  await expect(restore).toHaveAttribute('type', 'button');
  await restore.click();
  await expectHeldWrite(page, 'save-person-memory');
  await answerHeldWrite(page, null);
  await expect(changedNotice(page)).toBeVisible();
  await expect(note(page)).toHaveValue('Dieser Entwurf darf nicht als neue Fassung gespeichert werden.');
  expect(await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input))).toEqual([
    { organizationId: '00000000-0000-4000-8000-0000000000a1', expectedVersion: 2, restoreVersion: 1 },
  ]);
  expect(await storedNote(page)).toEqual(['Kurze Antworten, bitte.', 3]);
  await expect(page.getByRole('button', { name: 'Speichern' })).toBeEnabled();
});

test('an empty memory explains how to start and leaves the note editable', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractMemory = { content: '', version: 0, versions: [] };
  });
  await openContractFixture(page, 'ki-memory');
  await expect(visibleText(page, 'Noch keine Notiz', true)).toBeVisible();
  await expect(note(page)).toHaveValue('');
  await expect(note(page)).toBeEditable();
  await expect(page.getByRole('button', { name: 'Zurückholen' })).toHaveCount(0);
});

test('a failed first read keeps Back and Retry without presenting a blank editable note', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractMemoryReadFails = true;
  });
  await openContractFixture(page, 'ki-memory');
  await expect(page.getByRole('link', { name: 'WerkFlow KI' })).toHaveAttribute('href', '/ki');
  await expect(page.getByRole('alert')).toContainText('Die Notiz konnte nicht geladen werden');
  await expect(note(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Speichern' })).toHaveCount(0);
  await page.evaluate(() => {
    window.uiContractMemoryReadFails = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(note(page)).toHaveValue('Kurze Antworten, bitte.');
});
