import { monthDragOffsets } from '../../../lib/testing/spec-support/run-day-dates';
import { expect, test } from '../support/fixtures';
import {
  createPlannedCalendarEntry,
  dragPlanningMonthEvent,
  manualEntrySavedConfirmation,
  showPlanningMonth,
  submitJobFromCalendar,
  submitManualEntryFromCalendar,
  timeEntryDetailsDialog,
} from '../../golden/support/steps/calendar';
import {
  fillParkingContext,
  parkingContextDialog,
  parkingContextLine,
  parkingContextSave,
} from '../../golden/support/steps/dispatch';
import { dismissDialog } from '../../golden/support/steps/interaction';
import {
  expectGone,
  planningWarningDialog,
  textInDom,
  visibleText,
  confirmPlanningWarning,
  planningWarningReason,
  planningWarningSave,
} from '../../golden/support/steps/shared';
import { createOwnManualTimeEntry } from '../../golden/support/steps/time-tracking';
import {
  calendarConfirmation,
  calendarLayerToggle,
  openCalendarFilters,
  closeCalendarFilters,
  calendarRefreshButton,
  calendarViewTab,
  dayCard,
  dayRow,
  dayTimeline,
  dayViewCards,
  dropParkedCard,
  dragHandleBy,
  memberFilterBulkAction,
  memberFilterButton,
  memberFilterPicker,
  memberFilterPopover,
  memberFilterSummary,
  monthCards,
  monthDay,
  monthDayNumber,
  monthDayShowing,
  monthMoreButton,
  parkplatzButton,
  parkplatzCardOf,
  reassignedConfirmation,
  scheduledFromParkplatzConfirmation,
  trailingResizeHandle,
  visibleCalendarLayerToggle,
} from '../../golden/support/plantafel';
import {
  berlinDateAtOffset,
  ownedBerlinDateAtOffset,
  ownedBerlinWorkdayAtOffset,
} from '../../golden/support/date-ownership';
import { moveCalendarBlockToMember, visibleCalendarTimeBlock } from '../support/a1-steps';

test.describe('A1 Kalender @AUDIT-W1-A1', () => {
  test('A1-21/A1-24: Kalenderansichten und getrennte Plan-/Arbeitszeitfilter', async ({
    adminPage,
    employeePage,
    world,
  }) => {
    const planningDate = ownedBerlinDateAtOffset('a1-kalender', 24);
    const title = `A1 Kalender ${world.runId}`;
    const otherEmployeeTitle = `A1 Kalender Bruno ${world.runId}`;
    await createPlannedCalendarEntry(adminPage, {
      kind: 'internal',
      internalTitle: title,
      date: planningDate,
      time: '06:00',
      durationHours: 1,
      employeeNames: ['Emil'],
      overrideReason: 'A1 Audit ohne hinterlegten Wochenplan',
    });
    await createPlannedCalendarEntry(adminPage, {
      kind: 'internal',
      internalTitle: otherEmployeeTitle,
      date: planningDate,
      time: '08:00',
      durationHours: 1,
      employeeNames: ['Bruno'],
      overrideReason: 'A1 Organisationssicht ohne hinterlegten Wochenplan',
    });
    await adminPage.goto('/kalender');
    for (const view of ['day', 'board', 'month'] as const) {
      await calendarViewTab(adminPage, view).click();
      await expect(calendarViewTab(adminPage, view)).toHaveAttribute('data-state', 'active');
    }
    await showPlanningMonth(adminPage, planningDate);
    await openCalendarFilters(adminPage);
    await calendarRefreshButton(adminPage).click();
    await closeCalendarFilters(adminPage);
    const targetDay = monthDay(adminPage, planningDate);
    const calendarEvent = monthCards(targetDay, title);
    await expect(calendarEvent).toHaveCount(1);
    const calendarTitle = visibleText(adminPage, title);
    // The month shows three items per day; the fourth waits behind „+n mehr".
    const otherCalendarTitle = visibleText(adminPage, otherEmployeeTitle);
    if (!(await calendarTitle.isVisible()) || !(await otherCalendarTitle.isVisible())) {
      await monthMoreButton(targetDay).click({ timeout: 5_000 });
    }
    await expect(calendarTitle).toBeVisible();
    await expect(otherCalendarTitle).toBeVisible();
    await openCalendarFilters(adminPage);
    await expect(calendarLayerToggle(adminPage, 'work')).toBeVisible();
    await expect(calendarLayerToggle(adminPage, 'planned')).toBeVisible();
    await calendarLayerToggle(adminPage, 'planned').click();
    await expect(textInDom(adminPage, title)).toHaveCount(0);
    await calendarLayerToggle(adminPage, 'planned').click();
    await expect(visibleText(adminPage, title)).toBeVisible();
    await closeCalendarFilters(adminPage);
    await memberFilterButton(adminPage).click();
    await memberFilterBulkAction(adminPage, 'none').click();
    await memberFilterPicker(adminPage).fill(world.users.employee.firstName);
    await memberFilterPopover(adminPage)
      .getByRole('checkbox', { name: world.users.employee.firstName })
      .check();
    await dismissDialog(memberFilterPopover(adminPage));
    await expect(visibleText(adminPage, title)).toBeVisible();
    await expect(textInDom(adminPage, otherEmployeeTitle)).toHaveCount(0);
    // The member filter persists per user (P1-24a); leave every row selected.
    await memberFilterButton(adminPage).click();
    await memberFilterBulkAction(adminPage, 'all').click();
    await dismissDialog(memberFilterPopover(adminPage));
    await expect(memberFilterSummary(adminPage)).toBeVisible();

    await showPlanningMonth(employeePage, planningDate);
    await expect(visibleText(employeePage, title)).toBeVisible();
    await expect(textInDom(employeePage, otherEmployeeTitle)).toHaveCount(0);
    for (const view of ['day', 'week', 'month'] as const) {
      await calendarViewTab(employeePage, view).click();
      await expect(calendarViewTab(employeePage, view)).toHaveAttribute('data-state', 'active');
    }
  });

  test('A1-22: Kalender-Drag verschiebt Planung erst nach bestätigtem Warnpfad', async ({
    adminPage,
    world,
  }) => {
    const [sourceOffset, targetOffset] = monthDragOffsets(berlinDateAtOffset(0), 23);
    const sourceDate = ownedBerlinDateAtOffset('a1-kalender', sourceOffset);
    const targetDate = ownedBerlinDateAtOffset('a1-kalender', targetOffset);
    const title = `A1 Drag ${world.runId}`;
    await createPlannedCalendarEntry(adminPage, {
      kind: 'internal',
      internalTitle: title,
      date: sourceDate,
      time: '06:00',
      durationHours: 1,
      employeeNames: ['Emil'],
      overrideReason: 'A1 Ausgangsplanung ohne Wochenplan',
    });
    await adminPage.reload();
    await showPlanningMonth(adminPage, sourceDate);
    await dragPlanningMonthEvent(adminPage, { title, sourceDate, targetDate });
    const warning = planningWarningDialog(adminPage);
    await expect(warning).toBeVisible();
    await planningWarningReason(warning).fill('A1 Drag bewusst bestätigt');
    await planningWarningSave(warning).click();
    await expect(warning).toHaveCount(0);
    await showPlanningMonth(adminPage, targetDate);
    await expect(monthDayShowing(adminPage, targetDate, title)).toBeVisible();
  });

  test('A1-23: Kalender erstellt, skaliert, hängt um und parkt per Drag & Drop [BASE-CALENDAR-F02]', async ({
    adminPage,
    world,
  }) => {
    const plannedDate = ownedBerlinWorkdayAtOffset('a1-kalender', 147);
    const jobNumber = `A1-CAL-J-${world.runId}`;
    const title = `A1 Kalenderauftrag ${world.runId}`;
    const bueroName = `${world.users.buero.firstName} ${world.users.buero.lastName}`;
    const createDialog = await submitJobFromCalendar(adminPage, {
      jobNumber,
      title,
      date: plannedDate,
      time: '09:00',
      durationHours: 1,
      employeeName: world.users.employee.firstName,
    });
    await confirmPlanningWarning(adminPage, 'A1 Kalenderauftrag bewusst geplant', false);
    await expect(createDialog).toHaveCount(0);

    await showPlanningMonth(adminPage, plannedDate);
    await monthDayNumber(adminPage, plannedDate).click();
    await expect(calendarViewTab(adminPage, 'day')).toHaveAttribute('data-state', 'active');
    const jobBlock = dayViewCards(adminPage, title);
    await expect(jobBlock).toBeVisible();
    const widthBefore = (await jobBlock.boundingBox())?.width ?? 0;
    await dragHandleBy(adminPage, trailingResizeHandle(jobBlock), 60);
    await confirmPlanningWarning(adminPage, 'A1 Dauer bewusst verlängert');
    await expect
      .poll(async () => (await jobBlock.boundingBox())?.width ?? 0)
      .toBeGreaterThan(widthBefore + 30);

    await moveCalendarBlockToMember(adminPage, jobBlock, bueroName);
    await confirmPlanningWarning(adminPage, 'A1 Umplanung zu Bruno bewusst bestätigt');
    // The day drop snaps the start as well, so the sentence may name the new time.
    await expect(reassignedConfirmation(adminPage, bueroName)).toBeVisible();

    const blockBox = await jobBlock.boundingBox();
    const parkplatzBox = await parkplatzButton(adminPage).boundingBox();
    if (!blockBox || !parkplatzBox) throw new Error('A1-23 park drag targets are unavailable');
    await adminPage.mouse.move(blockBox.x + blockBox.width / 2, blockBox.y + blockBox.height / 2);
    await adminPage.mouse.down();
    await adminPage.mouse.move(
      parkplatzBox.x + parkplatzBox.width / 2,
      parkplatzBox.y + parkplatzBox.height / 2,
      {
        steps: 15,
      },
    );
    await adminPage.mouse.up();
    const parkingDialog = parkingContextDialog(adminPage);
    await expect(parkingDialog).toBeVisible();
    await fillParkingContext(adminPage, parkingDialog, {
      reason: 'capacity',
      note: 'A1 Auftrag wird bis zur neuen Kapazitätsplanung geparkt.',
      responsibleName: world.users.admin.firstName,
      reviewDate: berlinDateAtOffset(7),
    });
    await parkingContextSave(parkingDialog).click();
    await expect(parkingDialog).toHaveCount(0);
    await expect(calendarConfirmation(adminPage, 'parked')).toBeVisible();
    await adminPage.reload();
    await showPlanningMonth(adminPage, plannedDate);
    await monthDayNumber(adminPage, plannedDate).click();
    await parkplatzButton(adminPage).click();
    const parkedPill = parkplatzCardOf(adminPage, title);
    await expect(parkedPill).toBeVisible();
    await expect(parkingContextLine(parkedPill)).toHaveAttribute('data-parking-context', 'set');
    await dropParkedCard(adminPage, parkedPill, dayTimeline(dayRow(adminPage, world.users.employee.id)), {
      orgId: world.orgId,
      jobNumber,
      reason: 'A1 Auftrag aus Parkplatz eingeplant',
    });
    await expect(scheduledFromParkplatzConfirmation(adminPage)).toBeVisible();
    await expectGone(parkedPill);
    // The visit kept Bruno and gained Emil: the card sits in both rows; the drop row is the proof.
    // The saved plan proves it, not the placement the grid shows before the answer: reload first.
    await adminPage.reload();
    await showPlanningMonth(adminPage, plannedDate);
    await monthDayNumber(adminPage, plannedDate).click();
    await expect(dayCard(dayRow(adminPage, world.users.employee.id), title)).toBeVisible();
  });

  test('A1-24/A1-25: Kalender-Zeiteintrag, Blocktrennung, Pending-Dialog, Filter und Realtime [BASE-CALENDAR-F03/F04]', async ({
    adminPage,
    bueroPage,
    businessDate,
    employeePage,
    world,
  }) => {
    const plannedTitle = `A1 Kalender Planarbeit ${world.runId}`;
    // A pending own entry in the past of the business date (the runner starts no group 23:40-00:10).
    await createOwnManualTimeEntry(employeePage, {
      dateDigits: businessDate.split('-').reverse().join(''),
      clockInDigits: '0000',
      clockOutDigits: '0005',
    });
    await createPlannedCalendarEntry(adminPage, {
      kind: 'internal',
      internalTitle: plannedTitle,
      date: businessDate,
      time: '10:00',
      durationHours: 1,
      employeeNames: ['Bruno'],
      overrideReason: 'A1 heutige Planarbeit für Kalendertrennung',
    });

    const manualDialog = await submitManualEntryFromCalendar(adminPage, {
      memberName: world.users.buero.firstName,
      clockInDigits: '0006',
      clockOutDigits: '0009',
    });
    await expect(manualEntrySavedConfirmation(adminPage)).toBeVisible();
    await expect(manualDialog).toHaveCount(0, { timeout: 10_000 });

    await calendarViewTab(adminPage, 'day').click();
    await openCalendarFilters(adminPage);
    const refreshButton = calendarRefreshButton(adminPage);
    await refreshButton.click();
    await expect(refreshButton).toBeDisabled();
    await expect(refreshButton).toBeEnabled();
    await visibleCalendarLayerToggle(adminPage, 'work').click();
    const plannedBlock = dayViewCards(adminPage, plannedTitle);
    const workBlock = visibleCalendarTimeBlock(adminPage, /00:06.*00:09/);
    await expect(plannedBlock).toBeVisible();
    await expect(workBlock).toBeVisible();
    await calendarLayerToggle(adminPage, 'planned').click();
    await expectGone(plannedBlock);
    await expect(workBlock).toBeVisible();
    await calendarLayerToggle(adminPage, 'planned').click();
    await visibleCalendarLayerToggle(adminPage, 'work').click();
    // eslint-disable-next-line playwright-spec/visible-page-lookup -- an absence holds for every DOM node, a hidden copy included
    await expect(adminPage.getByTitle(/00:06.*00:09/)).toHaveCount(0);
    await expect(dayViewCards(adminPage, plannedTitle)).toBeVisible();
    await visibleCalendarLayerToggle(adminPage, 'work').click();

    await closeCalendarFilters(adminPage);
    const pendingBlock = visibleCalendarTimeBlock(adminPage, /00:00.*00:05/);
    await expect(pendingBlock).toBeVisible();
    await expect(pendingBlock).toHaveClass(/bg-warning/);
    await pendingBlock.click();
    const detailsDialog = timeEntryDetailsDialog(adminPage);
    await expect(detailsDialog).toBeVisible();
    await dismissDialog(detailsDialog);

    await showPlanningMonth(adminPage, businessDate);
    const liveTitle = `A1 Kalender Live ${world.runId}`;
    await createPlannedCalendarEntry(bueroPage, {
      kind: 'internal',
      internalTitle: liveTitle,
      date: businessDate,
      time: '12:00',
      durationHours: 1,
      employeeNames: ['Bruno'],
      overrideReason: 'A1 Kalender-Realtime',
    });
    await expect(visibleText(adminPage, liveTitle)).toBeVisible();
  });
});
