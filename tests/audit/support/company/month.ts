import { expect, type Page } from '@playwright/test';
import { previousTestBusinessMonth } from '../../../../lib/testing/runner/business-date';
import { kiOrganizationFor } from '../../../golden/support/db/ki';
import { addLocalMonthsClamped } from '@werkflow/domain/berlin';
import { PERIOD_STATE_LABELS } from '../../../../lib/time-accounts/presentation';
import {
  openRemainingP123Accounts,
  prepareP123PersonnelPrerequisites,
} from '../../../golden/support/db/personnel';
import { confirmP123DefaultPolicy, getP123State } from '../../../golden/support/db/time-tracking';
import { visibleText } from '../../../golden/support/steps/shared';
import { timeAccountSettings } from '../../../golden/support/steps/time-area';
import {
  approveFindingButton,
  closeMonthButton,
  confirmDefaultMappingButton,
  createPayrollExportButton,
  currentMappingText,
  expectNoApproveFindingButton,
  payrollExportText,
  preparePeriodMonth,
} from '../../../golden/support/steps/time-periods';
import { openRolePage } from '../../../golden/support/streamed-content';
import type { TestWorld } from '../../../golden/support/world';
import { surfaceFixture } from '../surface-fixtures';

/**
 * Last month's prepared period. Only the page can calculate a month, so the
 * owner prepares it there, in a session of their own, the first time a screen
 * needs it.
 */
export async function prepareMonth(page: Page, world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'company.month', async () => {
    const browser = page.context().browser();
    if (!browser) throw new Error('The month needs a browser for the owner.');
    const { organizationId, users } = await kiOrganizationFor(world);
    const owner = await openRolePage({
      browser,
      baseUrl: new URL(page.url()).origin,
      world,
      role: 'admin',
      account: { user: users.admin, organizationId },
    });
    await preparePeriodMonth(owner.page, previousTestBusinessMonth().month);
    await expect(owner.page).toHaveURL(/\/zeiterfassung\/perioden\/[0-9a-f-]{36}$/);
    await owner.context.close();
    return 'prepared';
  });
}

// The main company deliberately has an employee without an account and no confirmed payroll mapping.
// Close and export a different organization's month so those two setup gaps remain visible.
export async function prepareClosedMonth(page: Page, world: TestWorld): Promise<void> {
  const start = addLocalMonthsClamped(previousTestBusinessMonth().start, -1);
  const owner = { organizationId: world.orgId, actorUserId: world.users.admin.id };
  await prepareP123PersonnelPrerequisites({ ...owner, validFrom: start });
  await confirmP123DefaultPolicy({ ...owner, effectiveFrom: start });
  await openRemainingP123Accounts({ ...owner, openedOn: start });
  await page.goto('/zeiterfassung/einstellungen');
  const settings = timeAccountSettings(page);
  await confirmDefaultMappingButton(settings).click();
  await expect(settings.getByText(currentMappingText(1))).toBeVisible();
  await preparePeriodMonth(page, start.slice(0, 7));
  await expect(page).toHaveURL(/\/zeiterfassung\/perioden\/[0-9a-f-]{36}$/);
  const state = await getP123State(world.orgId);
  const period = state.periods.find((row) => row.period_start_date === start);
  if (!period) throw new Error('The payroll month was not prepared.');
  for (const finding of state.findings) {
    if (finding.calculation_id !== period.current_calculation_id || finding.severity !== 'approval_required')
      continue;
    await approveFindingButton(page, finding.id).click();
    await expectNoApproveFindingButton(page, finding.id);
  }
  await closeMonthButton(page).click();
  await expect(visibleText(page, PERIOD_STATE_LABELS.closed)).toBeVisible();
  await createPayrollExportButton(page).click();
  await expect(visibleText(page, payrollExportText(1, 'ready'))).toBeVisible();
}
