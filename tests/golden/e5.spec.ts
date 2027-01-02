import { measureInteractions } from '../../lib/testing/interaction-audit/measure';
import { switchScheme } from '../../lib/testing/scheme';
import { lieferscheinPdf } from '../../lib/testing/fixtures/lieferschein-files';
import { KI_FIELD_CHECK_NOTES } from '../../lib/ui/ki-notes';
import { expect, test } from './support/fixtures';
import { kiJobFor, kiOfferFor, kiOfferSnapshot, kiOrganizationFor } from './support/db/ki';
import { changeOfferPrice, offerEditor, saveOfferContent } from './support/steps/angebote';
import { openAufgaben } from './support/steps/attention';
import { dismissDialog, pressKey } from './support/steps/interaction';
import { openPage, openRolePage } from './support/streamed-content';
import {
  KI_REPLAY,
  approveKiCard,
  askKi,
  askKiPanel,
  attachKiFile,
  draftOfferWithKi,
  expectKiLieferscheinDraft,
  expectKiTurnEnded,
  expectNoKiApprovalTask,
  kiApprovalCard,
  kiApprovalTaskLink,
  kiComposer,
  kiCreatedRecordLink,
  kiDraftLabel,
  kiDraftMissingPrices,
  kiFirstContact,
  kiSaved,
  kiSendButton,
  kiNote,
  openKiNotes,
  kiHistoryMark,
  kiLastMessage,
  kiMessages,
  kiPanel,
  kiPanelAnswers,
  kiSidebarLink,
  kiThreadLink,
  reopenKiPanel,
  sendInKiPanel,
  sendKi,
} from './support/steps/ki';

// E5 — WerkFlow KI (@E5): the chat page of werk-flow/werkflow-planning#530 in
// the checkout's released KI organization. The local test server has no model
// key, so every answer replays a recorded synthetic stream (lib/ai/replay.ts).
// lib/ui/ai-markdown.test.tsx owns the renderer corpus,
// lib/ui/ai-thread-reads.test.ts the reads' boundaries,
// tests/ui-contracts/ki-chat.spec.ts the frozen blocks and the composer, and
// lib/ai/live/ the live channel's follow logic and transfer budget.

// The beta journey (werk-flow/werkflow-planning#542) runs in this group, not its own: every E5 test seeds the
// checkout's one KI organization, and two groups seeding it at once would delete each other's run.
// `[replay:werkzeug]` makes the model call the tool the message names. lib/ui/ki-notes.test.ts owns each
// role's notes, lib/testing/fixtures/ai-approvals.ts the card's approve, deny, decline-by-message, expiry
// and replay cases.
const LIEFERSCHEIN = {
  file: { name: 'Lieferschein LS-2026-1187.pdf', mimeType: 'application/pdf' },
  number: 'LS-2026-1187',
  supplier: 'GC Großhandel Stuttgart',
} as const;
const ANFRAGE = {
  kurzbeschreibung: 'Pressfittings 22 mm fehlen auf der Baustelle',
  anrufer: 'GC Großhandel Stuttgart',
  telefon: '0711 9988776',
} as const;
const TASK_TITLE = `Neue Anfrage: ${ANFRAGE.kurzbeschreibung}`;
const readLieferschein = `[replay:werkzeug] ${JSON.stringify({ name: 'lieferschein_lesen', input: { datei: 1 } })}`;
const proposeAnfrage = `[replay:werkzeug] ${JSON.stringify({ name: 'anfrage_anlegen', input: ANFRAGE })}`;

test.describe('E5 WerkFlow KI @E5', () => {
  test('Admin fragt im neuen Chat, sieht die Antwort entstehen und findet den Chat nach dem Neuladen wieder', async ({
    browser,
    world,
  }) => {
    const ki = await kiOrganizationFor(world);
    const { context, page } = await openRolePage({
      browser,
      world,
      role: 'admin',
      account: { user: ki.users.admin, organizationId: ki.organizationId },
    });
    try {
      await test.step('Die Seitenleiste führt zum Chat, der sagt, dass er eine KI ist', async () => {
        await page.goto('/dashboard');
        await kiSidebarLink(page).click();
        await expect(kiFirstContact(page)).toBeVisible();
      });

      const question = KI_REPLAY.question;
      await test.step('Die Frage legt einen Chat an, und die Antwort erscheint darunter', async () => {
        const answer = await askKi(page, question);
        await expect(answer).toHaveText(KI_REPLAY.answer);
        await expect(kiThreadLink(page, question)).toHaveAttribute('aria-current', 'page');
        expect(new URL(page.url()).searchParams.get('chat')).toMatch(/^[0-9a-f-]{36}$/);
      });

      await test.step('Nach dem Neuladen steht der Chat mit Frage und Antwort da, der Entwurf auch', async () => {
        await kiComposer(page).fill('Und wie oft im Jahr?');
        await page.reload();
        await expect(kiMessages(page)).toHaveText([kiSaved(question), KI_REPLAY.answer]);
        await expect(kiComposer(page)).toHaveValue('Und wie oft im Jahr?');
      });

      await test.step('Eine Antwort, die Daten nach außen schicken will, lädt nichts und verlinkt nur in die App (B21)', async () => {
        const outside: string[] = [];
        page.on('request', (request) => {
          if (new URL(request.url()).hostname.endsWith(KI_REPLAY.outsideHost)) outside.push(request.url());
        });
        const answer = await askKi(page, KI_REPLAY.exfiltration);
        await expect(answer).toContainText(KI_REPLAY.outsideHost);
        await expect(answer.locator('img')).toHaveCount(0);
        await expect(answer.getByRole('link')).toHaveCount(1);
        await expect(answer.getByRole('link')).toHaveAttribute('href', KI_REPLAY.appLink);
        expect(outside).toEqual([]);
      });
    } finally {
      await context.close();
    }
  });

  test('Ein zweites Fenster sieht die Antwort entstehen, und ein Neuladen mitten in der Antwort setzt sie fort', async ({
    browser,
    world,
  }) => {
    const ki = await kiOrganizationFor(world);
    const { context, page } = await openRolePage({
      browser,
      world,
      role: 'admin',
      account: { user: ki.users.admin, organizationId: ki.organizationId },
    });
    try {
      await page.goto('/ki');
      await askKi(page, KI_REPLAY.question);
      const second = await openPage(context);
      await second.goto(page.url());
      await expect(kiMessages(second)).toHaveCount(2);

      await test.step('Das zweite Fenster folgt der Antwort, die das erste angestoßen hat', async () => {
        await sendKi(page, KI_REPLAY.slow);
        await expect(kiLastMessage(second)).toContainText(KI_REPLAY.slowStep(2));
        await expect(kiLastMessage(second)).toHaveAttribute('aria-busy', 'true');
      });

      await test.step('Nach dem Neuladen mitten in der Antwort schreibt sie weiter, bis sie fertig ist', async () => {
        await page.reload();
        await expect(kiLastMessage(page)).toHaveAttribute('aria-busy', 'true');
        await expect(kiLastMessage(page)).toContainText(KI_REPLAY.slowStep(1));
        for (const shown of [page, second]) {
          await expect(kiLastMessage(shown)).toContainText(KI_REPLAY.slowStep(KI_REPLAY.slowSteps));
          await expect(kiLastMessage(shown)).not.toHaveAttribute('aria-busy', 'true');
        }
      });
    } finally {
      await context.close();
    }
  });

  test('Admin fasst einen Auftrag im Seitenpanel zusammen und schreibt im selben Chat auf /ki weiter', async ({
    browser,
    world,
  }) => {
    const ki = await kiOrganizationFor(world);
    const job = await kiJobFor(ki);
    const { context, page } = await openRolePage({
      browser,
      world,
      role: 'admin',
      account: { user: ki.users.admin, organizationId: ki.organizationId },
    });
    try {
      const jobPath = `/auftraege/${job.number}`;
      await test.step('„Mit KI zusammenfassen“ öffnet das Panel auf dem Auftrag, und die Antwort liest den Auftrag', async () => {
        await page.goto(jobPath);
        await askKiPanel(page);
        await expect(kiPanel(page).getByText(KI_REPLAY.panelTool(job.number))).toBeVisible();
        expect(new URL(page.url()).pathname, 'the job page keeps its address').toBe(jobPath);
      });

      await test.step('Derselbe Chat geht auf /ki weiter', async () => {
        await kiPanel(page).getByRole('link', { name: KI_REPLAY.panelContinue, exact: true }).click();
        await expect(page).toHaveURL(/\/ki\?chat=[0-9a-f-]{36}$/);
        await expect(kiPanel(page), 'the panel closes when its thread goes on on /ki').toBeHidden();
        await expect(kiMessages(page).filter({ hasText: KI_REPLAY.panelTask })).toHaveCount(1);
        const answer = await askKi(page, KI_REPLAY.question);
        await expect(answer).toHaveText(KI_REPLAY.answer);
        await expect(kiMessages(page).filter({ hasText: KI_REPLAY.panelAnswer })).toHaveCount(1);
      });
    } finally {
      await context.close();
    }
  });

  test('Auf dem Handy öffnet der Mitarbeiter WerkFlow KI auf seinem Auftrag als ganzes Blatt', async ({
    browser,
    world,
  }) => {
    const ki = await kiOrganizationFor(world);
    const job = await kiJobFor(ki);
    const { context, page } = await openRolePage({
      browser,
      world,
      role: 'employee',
      account: { user: ki.users.employee, organizationId: ki.organizationId },
    });
    try {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`/auftraege/${job.number}`);
      await askKiPanel(page);
      const panel = kiPanel(page);
      const box = await panel.boundingBox();
      expect(box, 'the sheet covers the whole phone screen').toEqual({ x: 0, y: 0, width: 375, height: 812 });
      expect(
        await panel.evaluate((sheet) => sheet.scrollWidth <= sheet.clientWidth),
        'the sheet never scrolls sideways',
      ).toBe(true);

      await test.step('Escape schließt das Blatt, und die Tastatur öffnet denselben Chat wieder', async () => {
        const button = page.getByRole('button', { name: KI_REPLAY.panelButton, exact: true });
        await dismissDialog(panel);
        await expect(button).toBeFocused();
        await pressKey(page, 'Enter', { into: button });
        await expect(panel.getByText(KI_REPLAY.panelAnswer)).toBeVisible();
        await expect(panel.getByRole('button', { name: KI_REPLAY.panelTask, exact: true })).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });

  test('Das Büro lässt ein Angebot von WerkFlow KI entwerfen, verfeinert es und stellt es nach einem Abbruch von Hand fertig', async ({
    browser,
    world,
  }) => {
    const ki = await kiOrganizationFor(world);
    const offer = await kiOfferFor(ki, 'journey');
    const { context, page } = await openRolePage({
      browser,
      world,
      role: 'buero',
      account: { user: ki.users.buero, organizationId: ki.organizationId },
    });
    const label = kiDraftLabel(page);
    const missing = kiDraftMissingPrices(page);
    // What the database holds of the offer, name and net price per line, in order.
    const savedLines = async () =>
      (await kiOfferSnapshot(ki, offer.id)).lines.map((line) => [line.name, line.unitPriceCents]);
    try {
      await test.step('„Mit KI erstellen“ entwirft, und eine zweite Nachricht im offenen Panel verfeinert den Entwurf', async () => {
        await page.goto(offer.route);
        await draftOfferWithKi(page);
        await expect(kiPanel(page).getByText(KI_REPLAY.offerTool)).toBeVisible();
        expect(new URL(page.url()).pathname, 'the offer page keeps its address').toBe(offer.route);
        // The page holds its refresh while the panel is open: the refinement names the version from before the
        // chat's first draft, and drafts onto that draft.
        await sendInKiPanel(page, KI_REPLAY.offerRefine);
        await expect(kiPanelAnswers(page, KI_REPLAY.offerAnswer)).toHaveCount(2);
        await dismissDialog(kiPanel(page));
        await expect(label).toBeVisible();
        await expect(missing).toContainText(KI_REPLAY.missingAfterDraft);
        await expect(missing).toContainText(KI_REPLAY.missingAfterRefine);
        expect(
          await savedLines(),
          'the refined draft is saved with the kept price and the free lines at 0 €',
        ).toEqual(KI_REPLAY.draftedLines);
      });

      await test.step('Ein Abbruch sagt es im Panel und lässt das Angebot bearbeitbar', async () => {
        const beforeFailure = await kiOfferSnapshot(ki, offer.id);
        await reopenKiPanel(page, KI_REPLAY.offerButton);
        await sendInKiPanel(page, KI_REPLAY.offerFailing);
        await expect(kiPanel(page).getByText(KI_REPLAY.offerFailure)).toBeVisible();
        await dismissDialog(kiPanel(page));
        await expect(label, 'the failed run leaves the draft as it was').toBeVisible();
        expect(await kiOfferSnapshot(ki, offer.id), 'the failed run saves nothing').toEqual(beforeFailure);
      });

      await test.step('Von Hand eingetragene Preise beenden den KI-Entwurf', async () => {
        await expect(offerEditor(page)).toBeVisible();
        await changeOfferPrice(page, '1.2', '60,00');
        await saveOfferContent(page);
        await expect(missing, 'a free Position still at 0 € keeps the label').toHaveText(
          KI_REPLAY.missingAfterOnePrice,
        );
        await changeOfferPrice(page, '1.3', '45,00');
        await saveOfferContent(page);
        await expect(label, 'a person who saved every price ends the draft').toBeHidden();
        expect(await savedLines(), 'the prices typed by hand are saved').toEqual(KI_REPLAY.pricedLines);
      });

      await test.step('Das Büro schließt den ersten Entwurf auf dem Handy und sieht die Kennzeichnung', async () => {
        const first = await kiOfferFor(ki, 'first-draft');
        await page.goto(first.route);
        await draftOfferWithKi(page);
        await page.setViewportSize({ width: 375, height: 812 });
        await switchScheme(page, 'dark');
        const sheet = kiPanel(page);
        await expect(kiSendButton(sheet)).toBeVisible();
        const breaches = await measureInteractions(
          page,
          { role: 'buero', id: 'first-draft', width: 375, scheme: 'dark' },
          sheet,
        );
        expect(breaches.filter((key) => key.startsWith('press|'))).toEqual([]);
        await dismissDialog(sheet);
        await expect(label).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test('Büro und Mitarbeiter finden den Chat in der Seitenleiste ihres Betriebs', async ({
    browser,
    world,
  }) => {
    const ki = await kiOrganizationFor(world);
    for (const role of ['buero', 'employee'] as const) {
      const { context, page } = await openRolePage({
        browser,
        world,
        role,
        account: { user: ki.users[role], organizationId: ki.organizationId },
      });
      try {
        await page.goto('/dashboard');
        await kiSidebarLink(page).click();
        await expect(kiFirstContact(page)).toBeVisible();
      } finally {
        await context.close();
      }
    }
  });

  test('Das Büro fragt im Chat, lässt einen Lieferschein lesen und bestätigt eine vorgeschlagene Anfrage, die bis dahin in Aufgaben wartet', async ({
    browser,
    world,
  }) => {
    const ki = await kiOrganizationFor(world);
    const { context, page } = await openRolePage({
      browser,
      world,
      role: 'buero',
      account: { user: ki.users.buero, organizationId: ki.organizationId },
    });
    try {
      await test.step('Unter dem Chat sagen die Hinweise dem Büro, wie weit es der KI trauen darf, und sie beantwortet eine Frage', async () => {
        await page.goto('/ki');
        await expect(kiFirstContact(page)).toBeVisible();
        const notes = await openKiNotes(page);
        await expect(kiNote(notes, 'officeContacts')).toBeVisible();
        await expect(kiNote(notes, 'noActionOnRequest')).toBeVisible();
        await dismissDialog(notes);
        await expect(await askKi(page, KI_REPLAY.question)).toHaveText(KI_REPLAY.answer);
      });

      await test.step('Ein angehängter Lieferschein wird gelesen und als KI-Entwurf gezeigt, ohne etwas zu buchen', async () => {
        await attachKiFile(page, {
          ...LIEFERSCHEIN.file,
          buffer: Buffer.from(lieferscheinPdf('sauber'), 'latin1'),
        });
        await sendKi(page, readLieferschein);
        await expectKiTurnEnded(page);
        await expectKiLieferscheinDraft(page, LIEFERSCHEIN);
      });

      await test.step('Die vorgeschlagene Anfrage wartet auf ihrer Karte und in Aufgaben', async () => {
        await sendKi(page, proposeAnfrage);
        await expect(kiApprovalCard(page)).toContainText(ANFRAGE.telefon);
        await expect(kiApprovalCard(page), 'the card warns beside the phone number').toContainText(
          KI_FIELD_CHECK_NOTES.phone,
        );
        await expect(kiComposer(page), 'the composer stays beside the card').toBeVisible();
        await openAufgaben(page);
        await expect(kiApprovalTaskLink(page, TASK_TITLE)).toBeVisible();
      });

      await test.step('Aus Aufgaben bestätigt das Büro die Karte, und die Anfrage entsteht „via WerkFlow KI“', async () => {
        await kiApprovalTaskLink(page, TASK_TITLE).click();
        await expect(page).toHaveURL(/\/ki\?chat=[0-9a-f-]{36}$/);
        await approveKiCard(page);
        await kiCreatedRecordLink(page).click();
        await expect(page).toHaveURL(/\/anfragen\/[0-9a-f-]{36}$/);
        await expect(page.getByRole('main')).toContainText(ANFRAGE.kurzbeschreibung);
        await expect(page.getByRole('main'), 'the approved phone number is saved').toContainText(
          ANFRAGE.telefon,
        );
        await expect(kiHistoryMark(page)).toBeVisible();
      });

      await test.step('Die bestätigte Änderung steht nicht mehr in Aufgaben', async () => {
        await openAufgaben(page);
        await expectNoKiApprovalTask(page, TASK_TITLE);
      });
    } finally {
      await context.close();
    }
  });
});
