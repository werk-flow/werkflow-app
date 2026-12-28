import { expect, test, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, openContractFixture } from './open-fixture';

// „Alles Offene abrechnen“ (docs/features/commercial-and-finance.md): one
// press saves the step, then asks for its draft; the button stays pending
// through both. A failed draft names the saved step and the draft's reason,
// and the next press sends the same two keys, so the step is found again and
// only the draft is retried.

const button = (page: Page) => page.getByRole('button', { name: 'Alles Offene abrechnen', exact: true });
const writes = (page: Page) => page.evaluate(() => window.uiContractWrites.calls);

async function expectOpenWrite(page: Page, count: number, kind: string) {
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => ({
        kinds: window.uiContractWrites.calls.map((call) => call.kind),
        open: window.uiContractWrites.answer !== null,
      }));
      return state.open ? state.kinds.slice(-1).concat(String(state.kinds.length)) : [];
    })
    .toEqual([kind, String(count)]);
}

const openDraft = (page: Page) => page.getByRole('button', { name: 'Seite verlassen' }).click();
const backToJob = (page: Page) => page.getByRole('button', { name: 'Zurück zur Seite' }).click();
const missingTime = '3 Zeitbuchungen sind in dieser Rechnung nicht dabei: 1 ohne Ende, 2 noch ohne Freigabe.';

async function saveDraft(page: Page, number: number, draftDelayMs = 0) {
  await button(page).click();
  await expectOpenWrite(page, number * 2 - 1, 'saveRemainingBillingStep');
  await answerHeldWrite(page, null);
  await expectOpenWrite(page, number * 2, 'createInvoiceDraftFromStep');
  await expect.soft(page.getByRole('alert')).toHaveCount(0);
  if (draftDelayMs) await page.clock.fastForward(draftDelayMs);
  await answerHeldWrite(page, null);
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toHaveLength(number);
}

async function startWithOmissions(page: Page, draftDelayMs = 0) {
  await openContractFixture(page, 'work-invoice-from-remaining');
  await page.evaluate(() => {
    window.uiContractOmittedTime = {
      withoutEnd: 1,
      pending: 2,
      targetType: 'project',
      href: '/auftraege/projekt/PRJ-1',
    };
  });
  await saveDraft(page, 1, draftDelayMs);
}

test('the omission notice survives navigation across five seconds after the press', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-03-01T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-01T10:01:00Z'));
  await startWithOmissions(page, 4_800);
  await page.clock.fastForward(500);
  await expect(button(page)).toBeDisabled();
  await openDraft(page);
  await expect(page.getByRole('alert')).toContainText(missingTime);
});

test('the omission notice on draft A leaves no text or action on draft B without omissions', async ({
  page,
}) => {
  await startWithOmissions(page);
  await openDraft(page);
  await expect(page.getByRole('alert')).toContainText(missingTime);
  await backToJob(page);
  await page.evaluate(() => {
    window.uiContractOmittedTime = null;
  });
  await saveDraft(page, 2);
  await openDraft(page);
  expect(await page.evaluate(() => window.uiContractServices.navigation.at(-1))).toBe(
    '/rechnungen/95600000-0000-4000-8000-000000000502',
  );
  await expect(textInDom(page, missingTime)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Projekt ansehen' })).toHaveCount(0);
  await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);
});

test('an organization switch removes the omission notice even on the same draft path', async ({ page }) => {
  await startWithOmissions(page);
  await openDraft(page);
  await expect(page.getByRole('alert')).toContainText(missingTime);
  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  await expect(textInDom(page, missingTime)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('ordinary feedback replaces a hidden notice without showing its exit copy and survives navigation', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-03-01T10:00:00Z') });
  await startWithOmissions(page);
  await openDraft(page);
  await expect(page.getByRole('alert')).toContainText(missingTime);
  await backToJob(page);
  await page.clock.pauseAt(new Date('2026-03-01T10:01:00Z'));
  await page.getByRole('button', { name: 'Hinweis anzeigen' }).click();
  await expect(page.getByRole('alert')).toHaveText('Gespeichert');
  await expect(textInDom(page, missingTime)).toHaveCount(0);
  await openDraft(page);
  await expect(page.getByRole('alert')).toHaveText('Gespeichert');
  await expect(textInDom(page, missingTime)).toHaveCount(0);
});

test('the opened draft names omitted bookings and links back to the affected project', async ({ page }) => {
  await page.clock.install();
  await startWithOmissions(page);
  await expect(textInDom(page, missingTime)).toHaveCount(0);
  await openDraft(page);
  await expect(page.getByRole('alert')).toContainText(missingTime);
  await backToJob(page);
  await expect(textInDom(page, missingTime)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Projekt ansehen' })).toHaveCount(0);
  await openDraft(page);
  // An ordinary action banner would have disappeared by now.
  await page.clock.fastForward(60_000);
  const banner = page.getByRole('alert');
  await expect(banner).toContainText(missingTime);
  await banner.getByRole('button', { name: 'Projekt ansehen' }).click();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([
    '/rechnungen/95600000-0000-4000-8000-000000000501',
    '/auftraege/projekt/PRJ-1',
  ]);
});

test('a failed draft keeps the step, and the next press retries the draft under the same keys', async ({
  page,
}) => {
  await openContractFixture(page, 'work-invoice-from-remaining');
  await page.evaluate(() => {
    window.uiContractOmittedTime = { withoutEnd: 1, pending: 0, targetType: 'job', href: '/auftraege/AUF-1' };
  });
  await button(page).click();
  await expectOpenWrite(page, 1, 'saveRemainingBillingStep');
  await expect(button(page)).toBeDisabled();
  await answerHeldWrite(page, null);
  await expectOpenWrite(page, 2, 'createInvoiceDraftFromStep');
  await expect(button(page)).toBeDisabled();
  await answerHeldWrite(page, 'client_archived');
  await expect(
    visibleText(
      page,
      'Abrechnungsschritt 2 ist gespeichert. Der Kunde ist archiviert. Stelle ihn zuerst wieder her, dann versuche es erneut.',
    ),
  ).toBeVisible();
  await expect(button(page)).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Hinweis schließen' })).toHaveCount(0);

  await button(page).click();
  await expectOpenWrite(page, 3, 'saveRemainingBillingStep');
  await answerHeldWrite(page, null);
  await expectOpenWrite(page, 4, 'createInvoiceDraftFromStep');
  await answerHeldWrite(page, null);
  await expect
    .poll(() => page.evaluate(() => window.uiContractServices.navigation))
    .toEqual(['/rechnungen/95600000-0000-4000-8000-000000000501']);
  const [firstStep, firstDraft, secondStep, secondDraft] = await writes(page);
  expect(firstStep?.input).toMatchObject({ work: { targetType: 'job' } });
  expect(secondStep?.input).toEqual(firstStep?.input);
  expect(firstDraft?.input).toMatchObject({
    stepId: '95600000-0000-4000-8000-000000000402',
    kind: 'rechnung',
  });
  expect(secondDraft?.input).toEqual(firstDraft?.input);
  // Leaving for the draft, the button stays pending.
  await expect(button(page)).toBeDisabled();
  await openDraft(page);
  const banner = page.getByRole('alert');
  await expect(banner).toContainText(
    'Eine Zeitbuchung ist in dieser Rechnung nicht dabei: Sie hat noch kein Ende.',
  );
  await banner.getByRole('button', { name: 'Zeiten im Auftrag ansehen' }).press('Enter');
  expect(await page.evaluate(() => window.uiContractServices.navigation.at(-1))).toBe('/auftraege/AUF-1');
});

test('a refused step names its reason and asks for no draft', async ({ page }) => {
  await openContractFixture(page, 'work-invoice-from-remaining');
  await button(page).click();
  await expectOpenWrite(page, 1, 'saveRemainingBillingStep');
  await answerHeldWrite(page, 'nothing_to_bill');
  await expect(
    visibleText(
      page,
      'Es ist nichts mehr offen, das du abrechnen kannst. Eine schon angelegte Rechnung findest du unter „Rechnungen“, einen Schritt ohne Rechnung unter „Abrechnung prüfen“.',
    ),
  ).toBeVisible();
  expect((await writes(page)).map((call) => call.kind)).toEqual(['saveRemainingBillingStep']);
});

for (const failure of ['lost', 'unexpected_error', 'save_failed']) {
  test(`an ambiguous draft outcome (${failure}) keeps both keys when the same press asks again`, async ({
    page,
  }) => {
    await openContractFixture(page, 'work-invoice-from-remaining');
    await button(page).click();
    await expectOpenWrite(page, 1, 'saveRemainingBillingStep');
    await answerHeldWrite(page, null);
    await expectOpenWrite(page, 2, 'createInvoiceDraftFromStep');
    await answerHeldWrite(page, failure);
    await expect(
      visibleText(
        page,
        'Abrechnungsschritt 2 ist gespeichert. Ob die Rechnung angelegt wurde, ist unklar. Versuche es erneut.',
      ),
    ).toBeVisible();
    await button(page).click();
    await expectOpenWrite(page, 3, 'saveRemainingBillingStep');
    await answerHeldWrite(page, null);
    await expectOpenWrite(page, 4, 'createInvoiceDraftFromStep');
    const [firstStep, firstDraft, secondStep, secondDraft] = await writes(page);
    expect(secondStep?.input).toEqual(firstStep?.input);
    expect(secondDraft?.input).toEqual(firstDraft?.input);
  });
}

test('after its draft opened, a press after Back is a new press with new keys', async ({ page }) => {
  await openContractFixture(page, 'work-invoice-from-remaining');
  await button(page).click();
  await expectOpenWrite(page, 1, 'saveRemainingBillingStep');
  await answerHeldWrite(page, null);
  await expectOpenWrite(page, 2, 'createInvoiceDraftFromStep');
  await answerHeldWrite(page, null);
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toHaveLength(1);
  await openDraft(page);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await backToJob(page);

  await button(page).click();
  await expectOpenWrite(page, 3, 'saveRemainingBillingStep');
  await answerHeldWrite(page, null);
  await expectOpenWrite(page, 4, 'createInvoiceDraftFromStep');
  const keys = (await writes(page)).map(
    ({ input }) => JSON.stringify(input).match(/"attemptKey":"([^"]+)"/)?.[1],
  );
  expect(new Set(keys).size).toBe(4);
});

test('a step keeps its key after a lost answer and takes a new one once its draft opened', async ({
  page,
}) => {
  await openContractFixture(page, 'work-invoice-from-remaining');
  const press = () => page.getByRole('button', { name: 'Rechnung erstellen', exact: true }).click();
  await press();
  await expectOpenWrite(page, 1, 'createInvoiceDraftFromStep');
  await answerHeldWrite(page, 'lost');
  await press();
  await expectOpenWrite(page, 2, 'createInvoiceDraftFromStep');
  await answerHeldWrite(page, null);
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toHaveLength(1);
  await openDraft(page);
  await backToJob(page);

  // The draft may be deleted by now: its key would open it again and draft nothing.
  await press();
  await expectOpenWrite(page, 3, 'createInvoiceDraftFromStep');
  const [first, repeated, afterBack] = (await writes(page)).map(({ input }) => input);
  expect(repeated).toEqual(first);
  expect(afterBack).not.toEqual(first);
});
