import { lieferscheinPdf } from '../../lib/testing/fixtures/lieferschein-files';
import { expect, test } from './support/fixtures';
import { kiOrganizationFor } from './support/db/ki';
import { openAufgaben } from './support/steps/attention';
import {
  KI_REPLAY,
  approveKiCard,
  askKi,
  attachKiFile,
  expectKiLieferscheinDraft,
  expectKiTurnEnded,
  expectNoKiApprovalTask,
  kiApprovalCard,
  kiApprovalTaskLink,
  kiComposer,
  kiCreatedRecordLink,
  kiFirstContact,
  kiFirstContactNote,
  kiHistoryMark,
  sendKi,
} from './support/steps/ki';
import { openRolePage } from './support/streamed-content';

// E5 — WerkFlow KI's beta journey (@E5, werk-flow/werkflow-planning#542): the office asks in the
// chat, has a synthetic Lieferschein read, and confirms the Anfrage WerkFlow KI proposed on its card,
// which waits in Aufgaben until then. The local test server has no model key, so every answer and the
// extraction replay recorded synthetic streams (lib/ai/replay.ts); `[replay:werkzeug]` makes the model
// call the tool the message names. lib/ui/ki-first-contact.test.ts owns each role's first-contact notes,
// lib/testing/fixtures/ai-approvals.ts the card's approve, deny, expiry and replay cases.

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

test.describe('E5 WerkFlow KI für die Beta @E5', () => {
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
      await test.step('Der neue Chat sagt dem Büro, wie weit es der KI trauen darf, und beantwortet eine Frage', async () => {
        await page.goto('/ki');
        await expect(kiFirstContact(page)).toBeVisible();
        await expect(kiFirstContactNote(page, 'officeContacts')).toBeVisible();
        await expect(kiFirstContactNote(page, 'noActionOnRequest')).toBeVisible();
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
        await expect(kiComposer(page), 'the card stands in for the composer').toBeHidden();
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
