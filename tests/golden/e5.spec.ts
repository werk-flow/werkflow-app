import { expect, test } from './support/fixtures';
import { kiJobFor, kiOrganizationFor } from './support/db/ki';
import { dismissDialog, pressKey } from './support/steps/interaction';
import { openPage, openRolePage } from './support/streamed-content';
import {
  KI_REPLAY,
  askKi,
  askKiPanel,
  kiComposer,
  kiFirstContact,
  kiLastMessage,
  kiMessages,
  kiPanel,
  kiSidebarLink,
  kiThreadLink,
  sendKi,
} from './support/steps/ki';

// E5 — WerkFlow KI (@E5): the chat page of werk-flow/werkflow-planning#530 in
// the checkout's released KI organization. The local test server has no model
// key, so every answer replays a recorded synthetic stream (lib/ai/replay.ts).
// lib/ui/ai-markdown.test.tsx owns the renderer corpus,
// lib/ui/ai-thread-reads.test.ts the reads' boundaries,
// tests/ui-contracts/ki-chat.spec.ts the frozen blocks and the composer, and
// lib/ai/live/ the live channel's follow logic and transfer budget.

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
        await expect(kiMessages(page)).toHaveText([question, KI_REPLAY.answer]);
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
        await expect(kiPanel(page).getByText(KI_REPLAY.panelTool)).toBeVisible();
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
});
