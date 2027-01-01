import { expect, test } from '../support/fixtures';
import { submitOwnPastTime } from '../support/time-corrections';
import {
  calendarClosure,
  calendarCorrectionBlock,
  calendarReady,
  correctionRequestCard,
  realtimeSubscribed,
  settleLiveShell,
} from '../support/performance-steps';
import {
  calendarViewTab,
  calendarWorkTimeBlock,
  dayRow,
  enableWorkingHours,
} from '../../golden/support/plantafel';
import { seedJob, seedJobAssignment } from '../../golden/support/db/work';
import {
  clockInConfirmationButton,
  clockInLauncher,
  clockOut,
  runningClockLauncher,
} from '../../golden/support/steps/time-clock';
import { switchClockJob } from '../../golden/support/steps/time-activities';
import { showPlanningMonth } from '../../golden/support/steps/calendar';
import { withdrawCorrectionButton } from '../../golden/support/steps/time-corrections';
import { addClosureDayViaSettings, removeClosureDayViaSettings } from '../../golden/support/steps/personnel';
import { expectCalendarChangeWithin } from '../support/calendar-live';
import { ownedBerlinDateAtOffset } from '../../golden/support/date-ownership';
import { getTimeCorrectionState } from '../../golden/support/db/time-tracking';

const closureDate = ownedBerlinDateAtOffset('performance-calendar-live', 130);
// Worked-time projections deliberately exclude future timestamps.
const correctionDate = ownedBerlinDateAtOffset('performance-calendar-live', -7);

test.describe('Already-open calendar updates @AUDIT-PERFORMANCE-LIVE', () => {
  test('both office dashboards show a colleague starting work without rereading planning lists, clock or active jobs @FRESHNESS @AUDIT-PERFORMANCE-LIVE-CLOCK', async ({
    adminPage,
    bueroPage,
    employeePage,
    world,
  }) => {
    const userId = world.users.employee.id;
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    const title = `Kalender Zeitwechsel ${world.runId}`;
    const jobId = await seedJob({ ...actor, title, jobNumber: `LIVE-${world.runId}` });
    await seedJobAssignment({ ...actor, jobId, userId });
    const offices = [adminPage, bueroPage];
    await Promise.all(
      offices.map(async (page) => {
        await page.goto('/dashboard');
        await calendarViewTab(page, 'day').click();
        await enableWorkingHours(page);
        await expect(dayRow(page, userId)).toBeVisible();
        await settleLiveShell(page);
      }),
    );
    await employeePage.goto('/dashboard');
    await clockInLauncher(employeePage).click();
    const start = clockInConfirmationButton(employeePage);
    await expect(start).toBeEnabled();

    const reads: string[] = [];
    for (const page of offices) {
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.pathname === '/api/calendar-board') reads.push('board');
        // One parked-jobs GET carries both parked and undated jobs.
        if (url.pathname === '/api/background-read' && url.searchParams.get('kind') === 'parked-jobs')
          reads.push('parked-jobs');
        if (url.pathname === '/api/time-tracking-state')
          reads.push(url.searchParams.get('kind') ?? 'unknown');
      });
    }
    // Both observations must be armed before the one clock-in.
    let ready = 0;
    await Promise.all(
      offices.map((page) =>
        expectCalendarChangeWithin(calendarWorkTimeBlock(dayRow(page, userId), '\\d{2}:\\d{2}', 'jetzt'), {
          state: 'visible',
          receiverReady: calendarReady(page, 'day'),
          label: `colleague starts work on the open ${page === adminPage ? 'Admin' : 'Büro'} dashboard`,
          mutation: async (beforeSubmit) => {
            await beforeSubmit();
            if (++ready === offices.length) await start.click();
          },
        }),
      ),
    );
    await expect(runningClockLauncher(employeePage)).toBeVisible();
    await Promise.all(offices.map(settleLiveShell));
    expect(reads).toEqual([]);

    await Promise.all([
      ...offices.map(async (page) => {
        const response = await page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            url.pathname === '/api/time-tracking-state' && url.searchParams.get('kind') === 'active-jobs'
          );
        });
        expect(await response.json()).toMatchObject({ activeJobIds: expect.arrayContaining([jobId]) });
      }),
      switchClockJob(employeePage, title),
    ]);
    await clockOut(employeePage);
  });

  test('closure creation and removal reach the already-open calendar @FRESHNESS @AUDIT-PERFORMANCE-LIVE-CLOSURE', async ({
    adminPage,
    bueroPage,
    world,
  }) => {
    const label = `Betriebsruhe Aktualisierung ${world.runId}`;
    const [year, month, day] = closureDate.split('-');
    await showPlanningMonth(bueroPage, closureDate);
    await expect(calendarReady(bueroPage, 'month')).toBeVisible();
    await expect(realtimeSubscribed(bueroPage)).toBeAttached();
    const visibleClosure = calendarClosure(bueroPage, label);
    await expect(visibleClosure).toHaveCount(0);
    await expectCalendarChangeWithin(visibleClosure, {
      state: 'visible',
      receiverReady: calendarReady(bueroPage, 'month'),
      label: 'calendar closure appears in the already-open office month',
      mutation: (beforeSubmit) =>
        addClosureDayViaSettings(adminPage, { dateDigits: `${day}${month}${year}`, label, beforeSubmit }),
    });
    await expectCalendarChangeWithin(visibleClosure, {
      state: 'absent',
      label: 'calendar closure disappears from the already-open office month',
      receiverReady: calendarReady(bueroPage, 'month'),
      mutation: (beforeSubmit) =>
        removeClosureDayViaSettings(adminPage, `${day}.${month}.${year}`, beforeSubmit),
    });
    await expect(visibleClosure).toHaveCount(0);
  });

  test('a provisional correction appears and withdrawal removes it without receiver navigation @FRESHNESS @READINESS @AUDIT-PERFORMANCE-LIVE-CORRECTION', async ({
    adminPage,
    employeePage,
    world,
  }) => {
    const reason = `Kalender-Korrektur Aktualisierung ${world.runId}`;
    const personName = world.users.employee.firstName;
    await showPlanningMonth(adminPage, correctionDate);
    await enableWorkingHours(adminPage);
    await expect(calendarReady(adminPage, 'month')).toBeVisible();
    await expect(realtimeSubscribed(adminPage)).toBeAttached();
    const block = calendarCorrectionBlock(adminPage, correctionDate, personName);
    await expect(block).toHaveCount(0);
    await expectCalendarChangeWithin(block, {
      state: 'visible',
      receiverReady: calendarReady(adminPage, 'month'),
      label: 'provisional correction appears in the already-open manager month',
      mutation: (beforeSubmit) =>
        submitOwnPastTime(employeePage, { date: correctionDate, reason, beforeSubmit }),
    });
    const submitted = await getTimeCorrectionState(world.orgId);
    const revision = submitted.revisions.find((entry) => entry.reason === reason);
    const request = submitted.requests.find((entry) => entry.id === revision?.request_id);
    expect(request?.status).toBe('submitted');
    if (!request) throw new Error('The measured correction must have its exact persisted request.');
    const withdraw = withdrawCorrectionButton(correctionRequestCard(employeePage, request.id));
    await expect(withdraw).toBeVisible();
    await expect(withdraw).toBeEnabled();
    await expectCalendarChangeWithin(block, {
      state: 'absent',
      label: 'withdrawn correction disappears from the already-open manager month',
      receiverReady: calendarReady(adminPage, 'month'),
      mutation: async (beforeSubmit) => {
        await beforeSubmit();
        await withdraw.click();
      },
    });
    const withdrawn = await getTimeCorrectionState(world.orgId);
    expect(withdrawn.requests.find((entry) => entry.id === request.id)?.status).toBe('withdrawn');
    expect(withdrawn.applications.filter((entry) => entry.request_id === request.id)).toHaveLength(0);
    await expect(block).toHaveCount(0);
  });
});
