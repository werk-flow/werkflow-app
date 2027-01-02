import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Page } from '@playwright/test';
import { z } from '@/lib/zod';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Abrechnung prüfen“ (docs/features/jobs-and-projects.md): the step form
// saves what each row shows, also a row a refresh added; a running save holds
// the corrections; a correction and a step another person saved keep the
// draft, and only the own accepted step starts the form afresh. A refresh that
// fails keeps the page and the draft, and nothing open writes meanwhile. After
// a lost answer the page asks under the same key until the server names the
// saved step, so nothing is billed twice.

const row = (page: Page, title: string) => page.getByRole('group', { name: title, exact: true });

async function decide(page: Page, title: string, choice: string) {
  await row(page, title).getByRole('combobox', { name: 'Entscheidung' }).click();
  await page.getByRole('option', { name: choice, exact: true }).click();
}

const READ_FAILED = 'Die Daten konnten gerade nicht geladen werden. Versuche es in einem Moment erneut.';
const UNCLEAR =
  'Ob der Schritt gespeichert ist, ist unklar. Versuche es erneut: Doppelt gespeichert wird er nicht.';

const writes = (page: Page) => page.evaluate(() => window.uiContractWrites.calls);
const save = (page: Page) => page.getByRole('button', { name: 'Schritt speichern', exact: true });
const createInvoice = (page: Page) => page.getByRole('button', { name: 'Rechnung erstellen', exact: true });
const createInstalment = (page: Page) =>
  page.getByRole('button', { name: 'Abschlagsrechnung erstellen', exact: true });
const finalInvoice = (page: Page) =>
  page
    .getByRole('region', { name: 'Abrechnungsschritte' })
    .getByRole('button', { name: 'Schlussrechnung über alle Schritte', exact: true });

test('the time warning precedes the empty state and disappears when all time is approved', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  const section = page.getByRole('region', { name: 'Arbeitszeit und Fahrtzeit' });
  const link = section.getByRole('link', { name: 'Zeiten im Auftrag ansehen' });
  await expect(section).toHaveText(
    /2 Zeitbuchungen sind hier nicht dabei: 1 ohne Ende, 1 noch ohne Freigabe\.[\s\S]*Noch keine freigegebene Zeit\./,
  );
  await expect(link).toHaveAttribute('href', '/auftraege/AUF-2026-031');
  await page.getByRole('button', { name: 'Zeitkorrektur laden', exact: true }).click();
  await expect(section.getByRole('group')).toBeVisible();
  await expect(section).not.toContainText('Zeitbuchung');
  await expect(link).toHaveCount(0);
});

for (const [label, warning] of [
  ['Ohne Ende', 'Eine Zeitbuchung ist hier nicht dabei: Sie hat noch kein Ende.'],
  ['Ohne Freigabe', 'Eine Zeitbuchung ist hier nicht dabei: Sie wartet noch auf Freigabe.'],
  ['Beides und eine Stunde', '2 Zeitbuchungen sind hier nicht dabei: 1 ohne Ende, 1 noch ohne Freigabe.'],
] as const) {
  test(`a half-billed Festpreis keeps the time section for ${label}`, async ({ page }) => {
    await openContractFixture(page, 'billing-review');
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(row(page, 'Festpreis: Spülkasten tauschen')).toContainText('Offen 240,00 €');
    const time = page.getByRole('region', { name: 'Arbeitszeit und Fahrtzeit' });
    await expect(time).toBeVisible();
    await expect(time.getByText(warning)).toBeVisible();
    const link = time.getByRole('link', { name: 'Zeiten im Auftrag ansehen' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', '/auftraege/AUF-2026-031');
    if (label === 'Beides und eine Stunde') {
      const approved = time.getByRole('group', { name: 'Arbeitszeit · Lena Monteurin' });
      await expect(approved.getByText(/Freigegeben 1 Std\b/)).toBeVisible();
    }
    await expect(page.getByRole('main').locator('[data-slot="section-error"]')).toHaveCount(0);
  });
}

test('a first Festpreis step shows the balance and focuses an excessive amount', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Festpreis öffnen', exact: true }).click();
  const title = 'Festpreis: Spülkasten tauschen';
  const group = row(page, title);
  await expect(group.getByText('Offen 480,00 €', { exact: true })).toBeVisible();
  await decide(page, title, 'Abrechenbar');
  const amount = group.getByRole('textbox', { name: 'Betrag netto' });
  await amount.fill('500,00');
  await save(page).click();
  await expect(group.getByText('Gib einen Betrag bis 480,00 € an.')).toBeVisible();
  await expect(amount).toBeFocused();
});

test('a project order superseding an empty job review shows where du record new steps', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Projektauftrag laden', exact: true }).click();
  await expect(visibleText(page, 'Neue Schritte erfasst du im Projekt')).toBeVisible();
  await expect(textInDom(page, 'Noch kein Auftragsumfang')).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
});

test('a job billed by effort shows its basis before anything is used or worked', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Aufwand ohne Verbrauch', exact: true }).click();
  await expect(page.getByRole('main').getByText(/^Fassung 1: nach Aufwand\./)).toBeVisible();
  await expect(visibleText(page, 'Noch kein Material verbraucht.')).toBeVisible();
  await expect(visibleText(page, 'Noch keine freigegebene Zeit.')).toBeVisible();
  await expect(textInDom(page, 'Noch kein Auftragsumfang')).toHaveCount(0);
});

test('a pristine billing form adopts the refreshed basis version and price before the first edit', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Grundlage öffnen', exact: true }).click();
  await expect(page.getByRole('main').getByText(/^Fassung 1: nach Aufwand\./)).toBeVisible();
  await expect(visibleText(page, 'Noch keine freigegebene Zeit.', true)).toBeVisible();
  await page.getByRole('button', { name: 'Grundlage aktualisieren', exact: true }).click();
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  expect((await writes(page))[0]?.input).toMatchObject({
    expectedBasisVersion: 2,
    positions: [{ sourceKind: 'material', unitPriceCents: 1600 }],
  });
});

test('an edited billing form keeps its reviewed version and the existing refusal after a refresh', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Grundlage öffnen', exact: true }).click();
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await page.getByRole('button', { name: 'Grundlage aktualisieren', exact: true }).click();
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  expect((await writes(page))[0]?.input).toMatchObject({
    expectedBasisVersion: 1,
    positions: [{ sourceKind: 'material', unitPriceCents: 1500 }],
  });
  await answerHeldWrite(page, 'basis_changed');
  await expect(
    visibleText(page, 'Inzwischen wurde die Abrechnungsgrundlage geändert. Lade die Seite neu.'),
  ).toBeVisible();
});

test('a used fitting a refresh adds saves as the exclusion its row shows', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Verbrauch aktualisieren', exact: true }).click();
  const fitting = row(page, 'Pressfitting 15 mm');
  await expect(fitting.getByRole('combobox', { name: 'Entscheidung' })).toHaveText('Ausschließen');
  await expect(fitting.getByRole('textbox', { name: 'Grund' })).toHaveValue('Im Auftragsumfang enthalten');
  await decide(page, '2.1 Montagepauschale', 'Abrechenbar');
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  expect((await writes(page))[0]?.input).toMatchObject({
    expectedSteps: 1,
    correction: null,
    positions: [
      { sourceKind: 'auftragsumfang', quantity: '8', decision: 'billable' },
      { sourceKind: 'material', quantity: '4', decision: 'excluded', reason: 'Im Auftragsumfang enthalten' },
    ],
  });
});

test('a released Nachtrag’s line saves at its own price, which the office cannot change', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Nachtrag freigeben', exact: true }).click();
  const section = page.getByRole('region', {
    name: 'Nachtrag aus ANG-2026-022: Zusätzlicher Heizkörper Bad',
  });
  await expect(section.getByRole('group')).toHaveCount(2);
  const radiator = row(page, '1.1 Heizkörper 600 x 1000');
  await expect(radiator.getByText('Offen 2 Stk.', { exact: true })).toBeVisible();
  // A credit line of the change is open as a credit, never a Zeitkorrektur's.
  const credit = row(page, '1.2 Gutschrift Altgerät');
  await expect(credit.getByText('Gutschrift 1 Stk.', { exact: true })).toBeVisible();
  await expect(credit.getByText(/Zeitkorrektur/)).toHaveCount(0);
  await decide(page, '1.1 Heizkörper 600 x 1000', 'Abrechenbar');
  await expect(radiator.getByRole('textbox', { name: /^Preis/ })).toHaveCount(0);
  await expect(visibleText(page, 'Netto abrechenbar in diesem Schritt: 900,00 €')).toBeVisible();
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  expect((await writes(page))[0]?.input).toMatchObject({
    positions: [
      {
        sourceKind: 'nachtrag',
        sourceId: '95500000-0000-4000-8000-000000000911',
        quantity: '2',
        decision: 'billable',
        unitPriceCents: 45000,
      },
    ],
  });
});

test('a running save holds the corrections, and a failed one keeps the entries', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await decide(page, '2.1 Montagepauschale', 'Abrechenbar');
  await row(page, '2.1 Montagepauschale').getByRole('textbox', { name: 'Menge (Std.)' }).fill('6,5');
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  const correct = page.getByRole('button', { name: 'Korrektur erfassen', exact: true });
  await expect(correct).toBeDisabled();
  await answerHeldWrite(page, 'save_failed');
  // The database call broke, so whether it saved is unknown.
  await expect(visibleText(page, UNCLEAR)).toBeVisible();
  await expect(correct).toBeEnabled();
  await expect(row(page, '2.1 Montagepauschale').getByRole('textbox', { name: 'Menge (Std.)' })).toHaveValue(
    '6,5',
  );
});

test('the open step keeps what the office typed while a correction opens, closes and saves', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await decide(page, 'Kupferrohr 15 mm', 'Ausschließen');
  const pipe = row(page, 'Kupferrohr 15 mm');
  await pipe.getByRole('textbox', { name: 'Menge (m)' }).fill('5,5');
  await pipe.getByRole('textbox', { name: 'Grund' }).fill('Gewährleistung');
  const expectTyped = async () => {
    await expect(pipe.getByRole('combobox', { name: 'Entscheidung' })).toHaveText('Ausschließen');
    await expect(pipe.getByRole('textbox', { name: 'Menge (m)' })).toHaveValue('5,5');
    await expect(pipe.getByRole('textbox', { name: 'Grund' })).toHaveValue('Gewährleistung');
  };
  const correct = page.getByRole('button', { name: 'Korrektur erfassen', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Korrektur zu Schritt 1', exact: true });
  const handBack = dialog.getByRole('textbox', { name: 'Zurücknehmen (Std.)' });
  await correct.click();
  await handBack.fill('0,5');
  await discardDialogEdits(page);
  await expect(dialog).toHaveCount(0);
  await expect(correct).toBeFocused();
  await expectTyped();

  // Each opening starts empty. A refused correction names its reason in the dialog alone.
  await correct.click();
  await expect(handBack).toHaveValue('');
  await dialog.getByRole('button', { name: 'Korrektur speichern', exact: true }).click();
  await expect(dialog.getByText('Gib an, was du zurücknimmst.')).toBeVisible();
  await handBack.fill('1');
  await dialog.getByRole('button', { name: 'Korrektur speichern', exact: true }).click();
  await expectHeldWrite(page, 'saveBillingStep');
  expect((await writes(page))[0]?.input).toMatchObject({
    expectedSteps: 1,
    positions: [],
    correction: {
      stepId: '95500000-0000-4000-8000-000000000401',
      handBack: [{ positionId: '95500000-0000-4000-8000-000000000501', quantity: '-1' }],
    },
  });
  await answerHeldWrite(page, 'save_failed');
  await expect(dialog.getByText(UNCLEAR)).toBeVisible();
  await expect(textInDom(page, UNCLEAR)).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Korrektur speichern', exact: true }).click();
  await expectHeldWrite(page, 'saveBillingStep', 'saveBillingStep');
  await answerHeldWrite(page, null);
  // The page behind the dialog is inert: the button stands in for the route's refresh.
  await page
    .getByRole('button', { name: 'Alles zurücknehmen', exact: true, includeHidden: true })
    .dispatchEvent('click');
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, 'Abrechnungsschritt 2 ist gespeichert.')).toBeVisible();
  // The saved step is a correction: it names the step it corrects and takes none itself.
  await expect(visibleText(page, 'Max Mustermann · korrigiert Schritt 1', true)).toBeVisible();
  await expect(correct).toHaveCount(1);
  await expectTyped();
});

// Without its invoices a step would offer a draft the server refuses: their read counts as the page's.
for (const failure of ['Abruf scheitern lassen', 'Rechnungsabruf scheitern lassen'])
  test(`a refresh that fails keeps the page and the typed step, which saves once a read succeeds: ${failure}`, async ({
    page,
  }) => {
    await openContractFixture(page, 'billing-review');
    await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
    const quantity = row(page, 'Kupferrohr 15 mm').getByRole('textbox', { name: 'Menge (m)' });
    await quantity.fill('5');
    await page.getByRole('button', { name: failure, exact: true }).click();
    await expect(
      visibleText(
        page,
        'Diese Angaben konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell.',
      ),
    ).toBeVisible();
    await expect(textInDom(page, 'Die Abrechnung konnte nicht geladen werden')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Kunde' })).toBeVisible();
    // Nothing acts on data that may be out of date: the step is inert, a saved step's buttons are off.
    await quantity.focus();
    await expect(quantity).not.toBeFocused();
    await expect(page.getByRole('button', { name: 'Korrektur erfassen', exact: true })).toBeDisabled();
    await expect(finalInvoice(page)).toBeDisabled();
    await expect(createInvoice(page)).toBeDisabled();
    await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await expect(quantity).toHaveValue('5');
    await save(page).click();
    await expectHeldWrite(page, 'saveBillingStep');
    expect((await writes(page))[0]?.input).toMatchObject({
      positions: [{ sourceKind: 'material', quantity: '5', decision: 'billable' }],
    });
  });

const sentStep = z.object({
  attemptKey: z.string(),
  expectedSteps: z.number(),
  positions: z.array(z.object({ quantity: z.string() })),
});
const sentSteps = async (page: Page) =>
  z.array(sentStep).parse((await writes(page)).map((call) => call.input));

const pipeQuantity = (page: Page) =>
  row(page, 'Kupferrohr 15 mm').getByRole('textbox', { name: 'Menge (m)' });
const refreshWithStep = (page: Page) =>
  page.getByRole('button', { name: 'Gespeicherten Schritt laden', exact: true }).click();

/** Bills `metres` of the 12,5 m pipe; the step commits, its answer is lost, and a refresh brings it in. */
async function loseAnswer(page: Page, metres: string) {
  await openContractFixture(page, 'billing-review');
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await row(page, 'Kupferrohr 15 mm').getByRole('textbox', { name: 'Menge (m)' }).fill(metres);
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  await answerHeldWrite(page, 'answer_lost');
  await expect(visibleText(page, UNCLEAR)).toBeVisible();
  await refreshWithStep(page);
  await expect(visibleText(page, 'Schritt 2', true)).toBeVisible();
}

// 4 m fit into what remains after the step, 8 m do not: the retry asks for the first step either way.
for (const metres of ['4', '8'])
  test(`a partial save of ${metres} m whose answer was lost is one step after the retry`, async ({
    page,
  }) => {
    await loseAnswer(page, metres);
    await save(page).click();
    await expectHeldWrite(page, 'saveBillingStep', 'saveBillingStep');
    const [first, retry] = await sentSteps(page);
    expect(retry?.attemptKey).toBe(first?.attemptKey);
    expect(retry?.positions).toEqual([expect.objectContaining({ quantity: metres })]);
    await answerHeldWrite(page, null);
    await expect(visibleText(page, 'Abrechnungsschritt 2 ist gespeichert.')).toBeVisible();
    await expect(textInDom(page, 'Schritt 3')).toHaveCount(0);
    await expect(row(page, 'Kupferrohr 15 mm').getByRole('combobox', { name: 'Entscheidung' })).toHaveText(
      'Nicht in diesem Schritt',
    );
  });

/** Presses again, answers `answer` and expects the key of the first press. */
async function pressAgain(page: Page, answer: string | null) {
  const before = (await writes(page)).length;
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep', ...Array.from({ length: before }, () => 'saveBillingStep'));
  const sent = await sentSteps(page);
  expect(sent.at(-1)?.attemptKey).toBe(sent[0]?.attemptKey);
  await answerHeldWrite(page, answer);
  await expect(save(page)).toBeEnabled();
}

/** The page names the saved step, claims nothing about the last entries, and leaves none to bill again. */
async function expectStepToCheck(page: Page) {
  await expect(
    visibleText(
      page,
      'Schritt 2 ist schon gespeichert, vielleicht ohne deine letzte Änderung. Prüfe ihn unter „Abrechnungsschritte“ und erfasse nur, was dort fehlt.',
    ),
  ).toBeVisible();
  await expect(textInDom(page, 'Abrechnungsschritt 2 ist gespeichert.')).toHaveCount(0);
  await expect(textInDom(page, 'Schritt 3')).toHaveCount(0);
  await expect(row(page, 'Kupferrohr 15 mm').getByRole('combobox', { name: 'Entscheidung' })).toHaveText(
    'Nicht in diesem Schritt',
  );
}

test('entries changed after a lost answer never save beside the step it saved', async ({ page }) => {
  await loseAnswer(page, '8');
  await pipeQuantity(page).fill('3');
  await pressAgain(page, null);
  await expectStepToCheck(page);
  // The next step is a new press with a key of its own.
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await pipeQuantity(page).fill('3');
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep', 'saveBillingStep', 'saveBillingStep');
  const [first, , next] = await sentSteps(page);
  expect(next?.attemptKey).not.toBe(first?.attemptKey);
  expect(next).toMatchObject({ expectedSteps: 2, positions: [{ quantity: '3' }] });
});

test('a changed press that saved itself and lost its answer is not billed again', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await pipeQuantity(page).fill('3');
  await pressAgain(page, 'load_failed');
  await pipeQuantity(page).fill('4');
  await pressAgain(page, 'answer_lost');
  await refreshWithStep(page);
  await pressAgain(page, null);
  await expectStepToCheck(page);
});

test('entries changed back after a lost answer are not billed again', async ({ page }) => {
  await loseAnswer(page, '4');
  await pipeQuantity(page).fill('3');
  await pressAgain(page, 'load_failed');
  // The failed read says nothing about the first press.
  await expect(visibleText(page, UNCLEAR)).toBeVisible();
  await pipeQuantity(page).fill('4');
  await pressAgain(page, null);
  await expectStepToCheck(page);
});

test('failed reads before any save never call the step unclear', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await pressAgain(page, 'load_failed');
  await expect(visibleText(page, READ_FAILED)).toBeVisible();
  await pressAgain(page, 'load_failed');
  // Both presses ended before the write, so nothing can be saved.
  await expect(visibleText(page, READ_FAILED)).toBeVisible();
  await expect(textInDom(page, UNCLEAR)).toHaveCount(0);
});

test('a refused retry keeps the key of a first press that may still arrive', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await pipeQuantity(page).fill('4');
  await pressAgain(page, 'answer_lost');
  await page.getByRole('button', { name: 'Zeitkorrektur laden', exact: true }).click();
  await pressAgain(page, 'time_changed');
  await refreshWithStep(page);
  await pressAgain(page, null);
  await expectStepToCheck(page);
});

test('a credit a refresh prefilled after a lost answer is not reported as saved', async ({ page }) => {
  await loseAnswer(page, '4');
  await page.getByRole('button', { name: 'Zeitkorrektur laden', exact: true }).click();
  await pressAgain(page, null);
  await expectStepToCheck(page);
  await expect(
    row(page, 'Arbeitszeit · Lena Monteurin').getByRole('textbox', { name: 'Menge (Std)' }),
  ).toHaveValue('-0,5');
});

test('a retry without a change is the saved step, although used-up rows left the form', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Verbrauch aktualisieren', exact: true }).click();
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await pipeQuantity(page).fill('4');
  await pressAgain(page, 'answer_lost');
  // The step used up the fitting it excluded, so the retry holds the pipe alone.
  await refreshWithStep(page);
  await pressAgain(page, null);
  expect((await sentSteps(page)).map(({ positions }) => positions.length)).toEqual([2, 1]);
  await expect(visibleText(page, 'Abrechnungsschritt 2 ist gespeichert.')).toBeVisible();
  await expect(textInDom(page, 'vielleicht ohne deine letzte Änderung')).toHaveCount(0);
});

test('nothing saves while a saved step is not in the list yet', async ({ page }) => {
  await page.clock.install();
  await openContractFixture(page, 'billing-review');
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await pipeQuantity(page).fill('4');
  await pressAgain(page, 'answer_lost');
  await pipeQuantity(page).fill('5');
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep', 'saveBillingStep');
  await answerHeldWrite(page, null);
  // No refresh lands: the wait for it ends.
  await page.clock.runFor(16_000);
  const notice = visibleText(
    page,
    'Schritt 2 ist schon gespeichert, aber hier noch nicht zu sehen. Lade die Seite neu, bevor du weiter erfasst.',
  );
  await expect(notice).toBeVisible();
  const decision = row(page, 'Kupferrohr 15 mm').getByRole('combobox', { name: 'Entscheidung' });
  await expect(decision).toHaveText('Nicht in diesem Schritt');
  await decision.focus();
  await expect(decision).not.toBeFocused();
  await expect(page.getByRole('button', { name: 'Korrektur erfassen', exact: true })).toBeDisabled();
  await expect(createInvoice(page)).toBeDisabled();
  await expect(finalInvoice(page)).toBeDisabled();

  await refreshWithStep(page);
  await expect(visibleText(page, 'Schritt 2', true)).toBeVisible();
  await expect(notice).toHaveCount(0);
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await expect(save(page)).toBeEnabled();
});

test('a saved correction that is not in the list yet holds the open step, which keeps its entries', async ({
  page,
}) => {
  await page.clock.install();
  await openContractFixture(page, 'billing-review');
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await pipeQuantity(page).fill('4');
  await page.getByRole('button', { name: 'Korrektur erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Korrektur zu Schritt 1', exact: true });
  await dialog.getByRole('textbox', { name: 'Zurücknehmen (Std.)' }).fill('0,5');
  await dialog.getByRole('button', { name: 'Korrektur speichern', exact: true }).click();
  await expectHeldWrite(page, 'saveBillingStep');
  await answerHeldWrite(page, null);
  await page.clock.runFor(16_000);
  await expect(dialog).toHaveCount(0);
  await expect(
    visibleText(page, 'Schritt 2 ist schon gespeichert, aber hier noch nicht zu sehen.'),
  ).toBeVisible();
  await pipeQuantity(page).focus();
  await expect(pipeQuantity(page)).not.toBeFocused();
  await page.getByRole('button', { name: 'Hälfte zurücknehmen', exact: true }).click();
  await expect(pipeQuantity(page)).toHaveValue('4');
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep', 'saveBillingStep');
});

test('a correction open while a refresh fails keeps its entry and saves once a read succeeds', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Korrektur erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Korrektur zu Schritt 1', exact: true });
  const handBack = dialog.getByRole('textbox', { name: 'Zurücknehmen (Std.)' });
  const submit = dialog.getByRole('button', { name: 'Korrektur speichern', exact: true });
  await handBack.fill('0,5');
  // The page behind the dialog is inert: the button stands in for the route's refresh.
  await page
    .getByRole('button', { name: 'Abruf scheitern lassen', exact: true, includeHidden: true })
    .dispatchEvent('click');
  await expect(submit).toBeDisabled();
  await expect(
    dialog.getByText('Du kannst die Korrektur speichern, sobald die Angaben wieder aktuell sind.'),
  ).toBeVisible();
  expect(await writes(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(handBack).toHaveValue('0,5');
  await submit.click();
  await expectHeldWrite(page, 'saveBillingStep');
});

test('an invoice menu open while a refresh fails creates no invoice', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Rechnung erstellen', exact: true }).click();
  const items = page.getByRole('menuitem');
  await expect(items).toHaveCount(2);
  await page
    .getByRole('button', { name: 'Abruf scheitern lassen', exact: true, includeHidden: true })
    .dispatchEvent('click');
  for (const item of await items.all()) await expect(item).toBeDisabled();
});

test('a correction whose answer was lost is one step, also from a dialog opened again', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  const correct = page.getByRole('button', { name: 'Korrektur erfassen', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Korrektur zu Schritt 1', exact: true });
  const press = async () => {
    await correct.click();
    await dialog.getByRole('textbox', { name: 'Zurücknehmen (Std.)' }).fill('0,5');
    await dialog.getByRole('button', { name: 'Korrektur speichern', exact: true }).click();
  };
  await press();
  await expectHeldWrite(page, 'saveBillingStep');
  await answerHeldWrite(page, 'answer_lost');
  await expect(dialog.getByText(UNCLEAR)).toBeVisible();
  await discardDialogEdits(page);
  await page.getByRole('button', { name: 'Hälfte zurücknehmen', exact: true }).click();
  await correct.click();
  await page.keyboard.press('Escape');
  await press();
  await expectHeldWrite(page, 'saveBillingStep', 'saveBillingStep');
  const [first, retry] = await sentSteps(page);
  expect(retry?.attemptKey).toBe(first?.attemptKey);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Abrechnungsschritt 2 ist gespeichert.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

const nextStep = (page: Page, step: number) =>
  page.getByRole('heading', {
    name: `Nächster Schritt: Rechnung aus Schritt ${step} erstellen`,
    exact: true,
  });

test('a step names its invoices, and the page the newest step without one', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await expect(nextStep(page, 1)).toBeVisible();
  await page.getByRole('link', { name: 'Zu Schritt 1', exact: true }).click();
  const steps = page.getByRole('region', { name: 'Abrechnungsschritte' });
  await expect(steps.getByText('Schritt 1', { exact: true })).toBeInViewport();
  await createInvoice(page).click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Rechnung aus diesem Schritt',
    'Abschlagsrechnung aus diesem Schritt',
  ]);
  await page.keyboard.press('Escape');

  // Only the Schlussrechnung may still take the step: it deducts the Abschlagsrechnung.
  await page.getByRole('button', { name: 'Abschlag laden', exact: true }).click();
  const abschlag = page.getByRole('link', { name: 'Abschlagsrechnung RE-2026-041', exact: true });
  await expect(abschlag).toHaveAttribute('href', '/rechnungen/95500000-0000-4000-8000-000000001001');
  await expect(steps.getByText('Ausgestellt', { exact: true })).toBeVisible();
  await expect(textInDom(page, 'Er steht noch auf keiner Rechnung.')).toHaveCount(0);
  await expect(createInvoice(page)).toHaveCount(0);
  await expect(finalInvoice(page)).toBeEnabled();

  await page.getByRole('button', { name: 'Schluss laden', exact: true }).click();
  await expect(abschlag).toBeVisible();
  await expect(page.getByRole('link', { name: 'Schlussrechnung ohne Nummer', exact: true })).toBeVisible();
  await expect(createInvoice(page)).toHaveCount(0);
  await expect(finalInvoice(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Fremden Schritt laden', exact: true }).click();
  await expect(nextStep(page, 2)).toBeVisible();
  await expect(createInvoice(page)).toHaveCount(1);
  await expect(finalInvoice(page)).toHaveCount(1);
});

test('beside an issued Schlussrechnung the button drafts the plain Rechnung without a menu', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Schlussrechnung ausstellen', exact: true }).click();
  await expect(finalInvoice(page)).toHaveCount(0);
  await expect(createInvoice(page)).not.toHaveAttribute('aria-haspopup');
  await createInvoice(page).press('Enter');
  await expectHeldWrite(page, 'createInvoiceDraftFromStep');
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await expect(createInvoice(page)).toBeDisabled();
  await answerHeldWrite(page, 'lost');
  await expect(
    visibleText(page, 'Die Rechnung konnte nicht angelegt werden. Bitte versuche es erneut.'),
  ).toBeVisible();
  await expect(createInvoice(page)).toBeEnabled();
  // The same press again carries its key.
  await createInvoice(page).click();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep', 'createInvoiceDraftFromStep');
  const [first, second] = (await writes(page)).map(({ input }) => input);
  expect(first).toMatchObject({ stepId: '95500000-0000-4000-8000-000000000401', kind: 'rechnung' });
  expect(second).toEqual(first);
  await answerHeldWrite(page, null);
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toHaveLength(1);
});

test('an Abschlagsrechnung from a page older than the issued Schlussrechnung is refused in words', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await createInvoice(page).click();
  await page.getByRole('menuitem', { name: 'Abschlagsrechnung aus diesem Schritt', exact: true }).click();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep');
  await answerHeldWrite(page, 'invoice_final_issued');
  await expect(
    visibleText(
      page,
      'Für diesen Auftrag oder dieses Projekt steht schon eine Schlussrechnung. Erstelle aus dem Schritt eine normale Rechnung oder storniere zuerst die Schlussrechnung.',
    ),
  ).toBeVisible();
});

test('once the Schlussrechnung is cancelled, the step offers every kind again', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Schlussrechnung ausstellen', exact: true }).click();
  await expect(finalInvoice(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Schlussrechnung stornieren', exact: true }).click();
  await expect(finalInvoice(page)).toBeEnabled();
  await createInvoice(page).click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Rechnung aus diesem Schritt',
    'Abschlagsrechnung aus diesem Schritt',
  ]);
});

test('the only kind left on a Schlussrechnung’s draft is drafted without a menu', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Eine Position offen lassen', exact: true }).click();
  await createInstalment(page).click();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep');
  expect((await writes(page))[0]?.input).toMatchObject({ kind: 'abschlagsrechnung' });
});

test('an invoice submitted for its release reads „Zur Freigabe“ on its step', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  const steps = page.getByRole('region', { name: 'Abrechnungsschritte' });
  await page.getByRole('button', { name: 'Schluss laden', exact: true }).click();
  await expect(steps.getByText('Entwurf', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Schluss vorlegen', exact: true }).click();
  await expect(steps.getByText('Zur Freigabe', { exact: true })).toBeVisible();
  await expect(textInDom(page, 'Entwurf')).toHaveCount(0);
  await expect(steps.getByText('Ausgestellt', { exact: true })).toBeVisible();
  // It holds its positions as before.
  await expect(createInvoice(page)).toHaveCount(0);
  await expect(finalInvoice(page)).toHaveCount(0);
});

test('the Schlussrechnung stands once beside the steps, waits for a save and names its refusal there', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Fremden Schritt laden', exact: true }).click();
  await decide(page, '2.1 Montagepauschale', 'Abrechenbar');
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  await expect(finalInvoice(page)).toBeDisabled();
  await answerHeldWrite(page, 'save_failed');
  await finalInvoice(page).click();
  await expectHeldWrite(page, 'saveBillingStep', 'createInvoiceDraftFromStep');
  expect((await writes(page))[1]?.input).toMatchObject({
    stepId: '95500000-0000-4000-8000-000000000401',
    kind: 'schlussrechnung',
  });
  await answerHeldWrite(page, 'billing_changed');
  await expect(
    page
      .getByRole('region', { name: 'Abrechnungsschritte' })
      .getByText('Die abrechenbaren Positionen haben sich inzwischen geändert. Versuche es erneut.'),
  ).toBeVisible();
  await expect(finalInvoice(page)).toBeEnabled();
});

for (const { kind, press, arrives, link } of [
  {
    kind: 'schlussrechnung',
    press: (page: Page) => finalInvoice(page).click(),
    arrives: 'Schluss laden',
    link: 'Schlussrechnung ohne Nummer',
  },
  {
    kind: 'abschlagsrechnung',
    press: async (page: Page) => {
      await createInvoice(page).click();
      await page.getByRole('menuitem', { name: 'Abschlagsrechnung aus diesem Schritt' }).click();
    },
    arrives: 'Abschlag laden',
    link: 'Abschlagsrechnung RE-2026-041',
  },
])
  test(`a lost answer leaves no failure beside the invoice that arrived: ${kind}`, async ({ page }) => {
    await openContractFixture(page, 'billing-review');
    const failure = 'Die Rechnung konnte nicht angelegt werden. Bitte versuche es erneut.';
    await press(page);
    await expectHeldWrite(page, 'createInvoiceDraftFromStep');
    await answerHeldWrite(page, 'lost');
    await expect(visibleText(page, failure)).toBeVisible();
    await page.getByRole('button', { name: arrives, exact: true }).click();
    await expect(page.getByRole('link', { name: link, exact: true })).toBeVisible();
    await expect(textInDom(page, failure)).toHaveCount(0);
    // The invoice is gone again, for example deleted: the button starts anew.
    await page.getByRole('button', { name: 'Rechnungen entfernen', exact: true }).click();
    await expect(finalInvoice(page)).toBeEnabled();
    await expect(textInDom(page, failure)).toHaveCount(0);
    await press(page);
    await expectHeldWrite(page, 'createInvoiceDraftFromStep', 'createInvoiceDraftFromStep');
    const [first, second] = (await writes(page)).map(({ input }) =>
      z.object({ attemptKey: z.string() }).parse(input),
    );
    expect(second?.attemptKey).not.toBe(first?.attemptKey);
  });

test('a lost answer leaves no failure beside its Schlussrechnung while another step keeps the button', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Fremden Schritt laden', exact: true }).click();
  const failure = 'Die Rechnung konnte nicht angelegt werden. Bitte versuche es erneut.';
  await finalInvoice(page).click();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep');
  await answerHeldWrite(page, 'lost');
  await expect(visibleText(page, failure)).toBeVisible();
  // A refresh without the invoice says nothing about the press: the failure and its key stay.
  await page.getByRole('button', { name: 'Abschlag laden', exact: true }).click();
  await expect(visibleText(page, failure)).toBeVisible();
  await page.getByRole('button', { name: 'Schluss laden', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Schlussrechnung ohne Nummer', exact: true })).toBeVisible();
  await expect(finalInvoice(page)).toBeEnabled();
  await expect(textInDom(page, failure)).toHaveCount(0);

  // The next press bills the other step under a key of its own, and its failure stays beside the first draft.
  await finalInvoice(page).click();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep', 'createInvoiceDraftFromStep');
  const [first, second] = (await writes(page)).map(({ input }) =>
    z.object({ attemptKey: z.string() }).parse(input),
  );
  expect(second?.attemptKey).not.toBe(first?.attemptKey);
  await answerHeldWrite(page, 'lost');
  await expect(visibleText(page, failure)).toBeVisible();
});

test('a lost answer leaves no failure beside its Rechnung while an Abschlagsrechnung keeps the button', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  const load = (label: string) => page.getByRole('button', { name: label, exact: true }).click();
  const invoices = page.getByRole('link', { name: 'Rechnung ohne Nummer', exact: true });
  const failure = 'Die Rechnung konnte nicht angelegt werden. Bitte versuche es erneut.';
  const press = async () => {
    await createInvoice(page).click();
    await page.getByRole('menuitem', { name: 'Rechnung aus diesem Schritt', exact: true }).click();
  };
  await load('Drei Positionen laden');
  await load('Eine Position offen lassen');
  await press();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep');
  await answerHeldWrite(page, 'lost');
  // Neither the step's invoice from before the press nor another step's says anything about the press.
  await expect(invoices).toHaveCount(1);
  await expect(visibleText(page, failure)).toBeVisible();
  await load('Fremden Schritt laden');
  await load('Rechnung an Schritt 2 laden');
  await expect(invoices).toHaveCount(2);
  await expect(visibleText(page, failure)).toBeVisible();

  await load('Letzte Position laden');
  await expect(invoices).toHaveCount(3);
  await expect(createInstalment(page)).toBeEnabled();
  await expect(textInDom(page, failure)).toHaveCount(0);

  // The invoice was deleted: the first press drafts a new one instead of opening the deleted one.
  await load('Rechnung an Schritt 2 laden');
  await press();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep', 'createInvoiceDraftFromStep');
  const [first, second] = (await writes(page)).map(({ input }) =>
    z.object({ attemptKey: z.string() }).parse(input),
  );
  expect(second?.attemptKey).not.toBe(first?.attemptKey);
});

test('an invoice seen and deleted while its press runs leaves neither the failure nor the key', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  const load = (label: string) => page.getByRole('button', { name: label, exact: true }).click();
  const invoices = page.getByRole('link', { name: 'Rechnung ohne Nummer', exact: true });
  const press = async () => {
    await createInvoice(page).click();
    await page.getByRole('menuitem', { name: 'Rechnung aus diesem Schritt', exact: true }).click();
  };
  await load('Drei Positionen laden');
  await load('Fremden Schritt laden');
  await load('Rechnung an Schritt 2 laden');
  await press();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep');
  await load('Letzte Position laden');
  await expect(invoices).toHaveCount(3);
  await expect(createInstalment(page)).toBeDisabled();
  await load('Rechnung an Schritt 2 laden');
  await expect(invoices).toHaveCount(2);
  await answerHeldWrite(page, 'lost');
  await expect(createInvoice(page)).toBeEnabled();
  await expect(
    textInDom(page, 'Die Rechnung konnte nicht angelegt werden. Bitte versuche es erneut.'),
  ).toHaveCount(0);
  await press();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep', 'createInvoiceDraftFromStep');
  const [first, second] = (await writes(page)).map(({ input }) =>
    z.object({ attemptKey: z.string() }).parse(input),
  );
  expect(second?.attemptKey).not.toBe(first?.attemptKey);
});

test('after its draft was deleted, Back offers the Schlussrechnung again as a new press', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await finalInvoice(page).click();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep');
  await answerHeldWrite(page, null);
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toHaveLength(1);
  await expect(finalInvoice(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Schluss laden', exact: true }).click();
  await page.getByRole('button', { name: 'Seite verlassen', exact: true }).click();
  await page.getByRole('button', { name: 'Rechnungen entfernen', exact: true }).click();
  await page.getByRole('button', { name: 'Zurück zur Seite', exact: true }).click();
  await expect(finalInvoice(page)).toBeEnabled();
  await finalInvoice(page).click();
  await expectHeldWrite(page, 'createInvoiceDraftFromStep', 'createInvoiceDraftFromStep');
  const [first, second] = (await writes(page)).map(({ input }) =>
    z.object({ attemptKey: z.string() }).parse(input),
  );
  expect(second?.attemptKey).not.toBe(first?.attemptKey);
});

test('a step whose positions are all handed back offers no invoice and no correction to save', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Alles zurücknehmen', exact: true }).click();
  await expect(createInvoice(page)).toHaveCount(0);
  await expect(finalInvoice(page)).toHaveCount(0);
  await expect(textInDom(page, 'Er steht noch auf keiner Rechnung.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Korrektur erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Korrektur zu Schritt 1', exact: true });
  await expect(dialog.getByText('Keine Position mehr zum Zurücknehmen.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Korrektur speichern' })).toHaveCount(0);
});

test('a step another person saved keeps the draft; the own accepted step starts afresh', async ({ page }) => {
  await openContractFixture(page, 'billing-review');
  await decide(page, 'Kupferrohr 15 mm', 'Abrechenbar');
  await pipeQuantity(page).fill('5');
  const montage = row(page, '2.1 Montagepauschale');
  await expect(montage.getByText('Offen 8 Std.', { exact: true })).toBeVisible();
  // New review data with another person's step of order lines alone shows what remains and keeps
  // the draft. The button stands in for the route's refresh; supabase/tests/billing_steps.sql proves
  // the database signal a step writes, not its delivery to a browser.
  await page.getByRole('button', { name: 'Fremden Schritt laden', exact: true }).click();
  await expect(visibleText(page, 'Schritt 2', true)).toBeVisible();
  await expect(montage.getByText('Offen 6 Std.', { exact: true })).toBeVisible();
  await expect(pipeQuantity(page)).toHaveValue('5');

  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  expect((await writes(page))[0]?.input).toMatchObject({
    expectedSteps: 2,
    positions: [{ sourceKind: 'material', quantity: '5', decision: 'billable' }],
  });
  await answerHeldWrite(page, null);
  await page.getByRole('button', { name: 'Gespeicherten Schritt laden', exact: true }).click();
  await expect(visibleText(page, 'Abrechnungsschritt 3 ist gespeichert.')).toBeVisible();
  await expect(row(page, 'Kupferrohr 15 mm').getByRole('combobox', { name: 'Entscheidung' })).toHaveText(
    'Nicht in diesem Schritt',
  );
});

test('approved time a Zeitkorrektur lowered saves its credit at the billed price; a time change asks for a new press', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-review');
  await page.getByRole('button', { name: 'Zeitkorrektur laden', exact: true }).click();
  const lena = row(page, 'Arbeitszeit · Lena Monteurin');
  await expect(lena.getByText('Gutschrift 0,5 Std', { exact: true })).toBeVisible();
  await expect(lena.getByRole('combobox', { name: 'Entscheidung' })).toHaveText('Abrechenbar');
  await expect(lena.getByRole('textbox', { name: 'Menge (Std)' })).toHaveValue('-0,5');
  await expect(lena.getByRole('textbox', { name: 'Preis netto je Std' })).toHaveValue('72,00');
  await save(page).click();
  await expectHeldWrite(page, 'saveBillingStep');
  expect((await writes(page))[0]?.input).toMatchObject({
    positions: [
      {
        sourceKind: 'time',
        sourceId: '95500000-0000-4000-8000-000000000201:95500000-0000-4000-8000-000000000701',
        quantity: '-0.5',
        decision: 'billable',
        unitPriceCents: 7200,
      },
    ],
  });
  await answerHeldWrite(page, 'time_changed');
  await expect(
    visibleText(page, 'Gerade wurde Zeit erfasst oder korrigiert. Speichere den Schritt noch einmal.'),
  ).toBeVisible();
  await expect(save(page)).toBeEnabled();
});
