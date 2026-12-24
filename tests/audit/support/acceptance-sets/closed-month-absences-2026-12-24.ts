import { expect, type Locator } from '@playwright/test';
import { addLocalDays, addLocalMonthsClamped, getLocalWeekday } from '@werkflow/domain/berlin';
import { previousTestBusinessMonth } from '../../../../lib/testing/runner/business-date';
import { formatGermanDate } from '../../../../lib/utils';
import { getEmployeeRecordStateByUser } from '../../../golden/support/db/personnel';
import { createAdminClient } from '../../../golden/support/db/shared';
import { getP123State } from '../../../golden/support/db/time-tracking';
import { openRolePage } from '../../../golden/support/streamed-content';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';
import { prepareClosedMonth } from '../company/month';
import { surfaceFixture } from '../surface-fixtures';

// werk-flow/werkflow-planning#1076: a month is closed, then a sickness is reported for two of its
// days. The month's page names the person and the days, to an Admin and to Büro.
const CARD = 'Abwesenheit weicht vom Abschluss ab';

const start = addLocalMonthsClamped(previousTestBusinessMonth().start, -1);
/** A Tuesday and a Wednesday of the month's second week. */
const secondWeek = addLocalDays(start, 7);
const tuesday = addLocalDays(secondWeek, (8 - getLocalWeekday(secondWeek)) % 7);
const wednesday = addLocalDays(tuesday, 1);

/** The month closed by the owner on the page, and then the report through the function the app calls. */
async function closedMonthWithLateSickness(scope: Locator, world: TestWorld): Promise<string> {
  return surfaceFixture(world, 'acceptance.closed-month-absences', async () => {
    const browser = scope.page().context().browser();
    if (!browser) throw new Error('The month needs a browser for the owner.');
    const owner = await openRolePage({
      browser,
      baseUrl: new URL(scope.page().url()).origin,
      world,
      role: 'admin',
    });
    await prepareClosedMonth(owner.page, world);
    // The closed month misses nothing yet.
    await expect(owner.page.getByRole('article', { name: CARD, exact: true })).toHaveCount(0);
    await owner.context.close();
    const { periods } = await getP123State(world.orgId);
    const period = periods.find((row) => row.period_start_date === start && row.state === 'closed');
    if (!period) throw new Error('The month was not closed.');
    const employee = await getEmployeeRecordStateByUser(world.orgId, world.users.employee.id);
    const { error } = await createAdminClient().rpc('create_sickness_report', {
      p_actor_id: world.users.buero.id,
      p_organization_id: world.orgId,
      p_employee_record_id: employee.id,
      p_absence_type: 'krankheit',
      p_start_date: tuesday,
      p_end_date: wednesday,
      p_day_portion: 'full',
      p_evidence_required: false,
      p_self_reported: false,
    });
    if (error) throw new Error(`The late sickness report failed: ${error.message}`);
    return period.id;
  });
}

/** Opens the closed month, whose card tells the role its `nextStep`. */
function openClosedMonth(nextStep: string) {
  return async (scope: Locator, world: TestWorld): Promise<void> => {
    const page = scope.page();
    const periodId = await closedMonthWithLateSickness(scope, world);
    await page.goto(`/zeiterfassung/perioden/${periodId}`);
    const card = page.getByRole('article', { name: CARD, exact: true });
    await expect(card).toContainText('1 Person');
    await expect(card).toContainText(`${formatGermanDate(tuesday)}, ${formatGermanDate(wednesday)}`);
    await expect(card).toContainText(nextStep);
  };
}

// The month has no address before the page closed it, so each capture starts on the list.
const month = {
  route: '/zeiterfassung/perioden/[periodId]',
  view: { kind: 'page' },
  widths: [1280, 375],
  schemes: ['light', 'dark'],
  destination: () => Promise.resolve({ route: '/zeiterfassung/perioden' }),
  reveal: 'Der Monat ist noch mit dem alten Stand dieser Tage abgeschlossen.',
} as const;

acceptanceSet({
  id: 'closed-month-absences-2026-12-24',
  captures: [
    { id: 'admin-periode', role: 'admin', act: openClosedMonth('bereite ihn neu vor'), ...month },
    { id: 'buero-periode', role: 'buero', act: openClosedMonth('Bitte einen Admin'), ...month },
  ],
  standalone: [],
});
