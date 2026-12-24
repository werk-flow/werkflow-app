import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import {
  getCallerReportByDescription,
  getProblemReportByDescription,
} from '../../golden/support/db/problem-reports';
import {
  openOwnReportsFromReceipt,
  openOwnReportsFromProfile,
  openProblemReport,
  ownReport,
  ownReportStatus,
  fillSupportTriage,
  openSupportReport,
  supportTriageSaveButton,
  supportTriageSavedBanner,
  problemReportReceipt,
  redactScreenshotMiddle,
  sendProblemReport,
} from '../../golden/support/steps/problem-reports';
import { clockDock, clockInOnJob, runningClockLauncher } from '../../golden/support/steps/time-tracking';
import { createSupportPage } from '../../golden/support/support-session';
import { TEST_SUPPORT_USER } from '../../../lib/testing/support-user';
import { PROBLEM_REPORT_RESPONSE_MAX_LENGTH } from '../../../lib/problem-reports/types';
import type { TestRole, TestWorld } from '../../golden/support/world';

// Reporting a problem (docs/features/problem-reports.md, E6-F01 and E6-F02):
// from a page, with a redrawn and redacted screenshot, to the receipt and the
// report in „Meine Meldungen“. After the receipt the server writes the
// scrubbed copy (docs/technical/problem-report-scrubbing.md): the reporter's
// own name and a phone number in the description become placeholders. The
// boundary fixtures (lib/testing/fixtures/problem-report-boundaries.ts,
// problem-report-scrub-boundaries.ts) prove that no one else lists or
// extends a report and that the scrub stays inside its organization.

/** A made-up number in a phone number's shape. */
const CALLBACK_NUMBER = '0171 5550142';

async function reportFrom(
  page: Page,
  world: TestWorld,
  role: TestRole,
  { path, problem }: { path: string; problem: string },
): Promise<string> {
  const reporter = world.users[role];
  const description = `${problem}, Rückruf an ${reporter.firstName} ${reporter.lastName} unter ${CALLBACK_NUMBER}`;
  await test.step(`${role} reports a problem from ${path}`, async () => {
    await page.goto(path);
    const dialog = await openProblemReport(page);
    await redactScreenshotMiddle(dialog);
    await sendProblemReport(dialog, description);

    const stored = await getProblemReportByDescription(world.orgId, description);
    await expect(problemReportReceipt(page, stored.number)).toBeVisible();
    expect(stored.reporterId).toBe(world.users[role].id);
    expect(stored.description).toBe(description);
    expect(stored.status).toBe('eingegangen');
    expect(stored.fileKinds).toEqual(['screenshot']);
  });
  await test.step('the server scrubs the report after the receipt', async () => {
    await expect
      .poll(async () => (await getProblemReportByDescription(world.orgId, description)).scrubState)
      .toBe('bereinigt');
    const stored = await getProblemReportByDescription(world.orgId, description);
    expect(stored.description).toBe(description);
    // The test world's surnames share the run id, so the name is not always the first person of the text.
    expect(stored.scrubbedDescription).toMatch(/Rückruf an \[Person \d\] unter \[Telefon 1\]$/u);
    expect(stored.scrubbedDescription).not.toContain(reporter.firstName);
    expect(stored.scrubbedDescription).not.toContain(CALLBACK_NUMBER);
  });
  await test.step(`${role} finds the report in „Meine Meldungen“`, async () => {
    await openOwnReportsFromReceipt(page);
    await expect(ownReport(page, description)).toBeVisible();
    await expect(ownReportStatus(page, description, 'Eingegangen')).toBeVisible();
  });
  return description;
}

test.describe('Report a problem @AUDIT-SECURITY-PROBLEM-REPORT', () => {
  test('E6-F01 E6-F02 a field worker reports from a phone, redacts the screenshot and finds the report', async ({
    employeePage,
    browser,
    baseURL,
    world,
  }) => {
    await employeePage.setViewportSize({ width: 375, height: 812 });
    await clockInOnJob(employeePage);
    const description = await reportFrom(employeePage, world, 'employee', {
      path: '/auftraege',
      problem: `Der Auftrag lädt nicht ${world.runId}-handwerker`,
    });
    await test.step('the last line of a live reply clears the running clock', async () => {
      const { id } = await getCallerReportByDescription(world.orgId, description);
      const response = 'Bitte lade den Auftrag neu.'.padStart(PROBLEM_REPORT_RESPONSE_MAX_LENGTH, 'A');
      const support = await createSupportPage({ browser, baseUrl: baseURL });
      try {
        await openSupportReport(support.page, id);
        await fillSupportTriage(support.page, {
          status: 'Erledigt',
          bucket: 'Fehler',
          assignee: `${TEST_SUPPORT_USER.firstName} ${TEST_SUPPORT_USER.lastName}`,
          response,
        });
        await supportTriageSaveButton(support.page).click();
        await expect(supportTriageSavedBanner(support.page)).toBeVisible();
        const answer = ownReport(employeePage, response);
        await expect(answer).toBeVisible();
        await expect(runningClockLauncher(employeePage)).toBeVisible();
        const end = await answer.evaluate((text) => {
          text.scrollIntoView({ block: 'end' });
          const lines = text.getClientRects();
          const last = lines.item(lines.length - 1);
          return (
            last && {
              bottom: last.bottom,
              visible: document.elementFromPoint(last.x + 1, last.y + 1) === text,
            }
          );
        });
        expect(end?.visible).toBe(true);
        const dock = await clockDock(employeePage).evaluate((element) => element.getBoundingClientRect().top);
        expect(end?.bottom).toBeLessThanOrEqual(dock);

        await employeePage.setViewportSize({ width: 1280, height: 800 });
        await expect
          .poll(
            async () => {
              const [problem, reply] = await Promise.all([
                ownReport(employeePage, description).boundingBox(),
                answer.boundingBox(),
              ]);
              // Under a line's 20 px: a clamped block and an inline text differ by their font metrics.
              return problem && reply && Math.abs(problem.y - reply.y) < 4;
            },
            { message: 'the description starts beside the first line of a long reply' },
          )
          .toBe(true);
      } finally {
        await support.context.close();
      }
    });
  });

  test('E6-F01 E6-F02 the office reports from the desktop, redacts the screenshot and finds the report', async ({
    bueroPage,
    world,
  }) => {
    await bueroPage.setViewportSize({ width: 1280, height: 900 });
    const description = await reportFrom(bueroPage, world, 'buero', {
      path: '/kunden',
      problem: `Die Kundenliste bleibt leer ${world.runId}-buero`,
    });
    await bueroPage.goto('/kunden');
    await openOwnReportsFromProfile(bueroPage);
    await expect(ownReport(bueroPage, description)).toBeVisible();
  });
});
