import type { Locator, Page } from '@playwright/test';
import type { DialogOpenerId } from '../../../../lib/testing/selection/dialog-inventory';
import {
  getEmployeeRecordStateByUser,
  seedEmploymentCondition,
  seedNoLoginPersonnelRecord,
  seedOrganizationInvite,
  seedPersonnelOnboardingPlan,
  seedWorkSchedule,
} from '../../../golden/support/db/personnel';
import { seedTeam } from '../../../golden/support/db/qualifications';
import { createAdminClient } from '../../../golden/support/db/shared';
import { seedRefusedClockStart } from '../../../golden/support/db/attention';
import { seedJob } from '../../../golden/support/db/work';
import { seedSicknessReport } from '../../../golden/support/db/sickness';
import { seedSchoolDay } from '../../../golden/support/db/school-days';
import { memberMenuItem, memberRowActionsButton } from '../../../golden/support/steps/organization';
import {
  addConditionButton,
  addWorkScheduleButton,
  createPersonnelRecordButton,
  lifecycleDialog,
  lifecycleDialogTrigger,
  memberInviteButton,
  peopleConfirmation,
  peopleDialog,
  personnelInviteButton,
  versionActionsButton,
  versionMenuItem,
} from '../../../golden/support/steps/personnel';
import { refusedPhoneWorkEntry } from '../../../golden/support/steps/attention';
import { handoverDialog, handoverTrigger } from '../../../golden/support/steps/personnel-handover';
import { teamDissolveButton, teamDissolveConfirmation } from '../../../golden/support/steps/qualifications';
import { confirmed, inPageTab, openMenuItem } from '../../../golden/support/steps/shared';
import { pressKey } from '../../../golden/support/steps/interaction';
import {
  recordSicknessButton,
  sicknessManagerDialog,
  sicknessReportActionsButton,
  sicknessReportMenuItem,
  sicknessReportRangeText,
} from '../../../golden/support/steps/sickness';
import {
  addSchoolDayButton,
  schoolDayActionsButton,
  schoolDayCancelConfirmation,
  schoolDayDialog,
  schoolDayMenuItem,
} from '../../../golden/support/steps/school-days';
import type { TestWorld } from '../../../golden/support/world';
import type { DialogOpener } from '../dialog-opener';
import { surfaceFixture, type SurfaceContext } from '../surface-fixtures';
import { openSurface } from '../surface-routes';
import { worldName } from '../../../../lib/testing/seed-world-plan';
import { describeSchoolDay } from '../../../../lib/personnel/school-days';

// The seeded versions and reports lie years ahead of the business date, so
// they change no current target, entitlement or absence of the employee.

function yearsAhead(businessDate: string, years: number): number {
  return Number(businessDate.slice(0, 4)) + years;
}

function employeeName(world: TestWorld): string {
  return `${world.users.employee.firstName} ${world.users.employee.lastName}`;
}

function inviteEmail(world: TestWorld, state: 'pending' | 'cancelled'): string {
  return `layout-einladung-${state}-${world.runId}@example.com`.toLowerCase();
}

/**
 * A member or an invitation with its actions menu: the table row, or on a phone
 * the group around the list row, where the menu stands beside the row's link.
 */
function personEntry(page: Page, nameOrEmail: string): Locator {
  return confirmed(
    page
      .getByRole('row')
      .filter({ hasText: nameOrEmail })
      .or(page.getByRole('group', { name: nameOrEmail, exact: true }))
      .filter({ visible: true }),
  );
}

function teamName(world: TestWorld): string {
  return worldName('Layout Team', world.runId);
}

/** The sickness report of the employee that the manager dialogs act on. */
function sicknessDates(businessDate: string): { startDate: string; endDate: string } {
  const year = yearsAhead(businessDate, 3);
  return { startDate: `${year}-03-09`, endDate: `${year}-03-11` };
}

async function employeeRecordId(world: TestWorld): Promise<string> {
  return surfaceFixture(
    world,
    'people.employee-record',
    async () => (await getEmployeeRecordStateByUser(world.orgId, world.users.employee.id)).id,
  );
}

/** Reloads the audited page after a seed, so it renders the new row. */
async function reloadSurface({ page, route }: SurfaceContext): Promise<void> {
  await openSurface(page, { route });
}

async function seedCondition({ world, businessDate }: SurfaceContext): Promise<string> {
  return surfaceFixture(world, 'people.condition', async () => {
    const validFrom = `${yearsAhead(businessDate, 5)}-01-01`;
    await seedEmploymentCondition({
      organizationId: world.orgId,
      employeeRecordId: await employeeRecordId(world),
      actorUserId: world.users.admin.id,
      validFrom,
      employmentType: 'vollzeit',
      weeklyHours: 40,
      vacationDaysPerYear: 30,
      note: `Layout Kondition ${world.runId}`,
    });
    return validFrom;
  });
}

async function seedSchedule({ world, businessDate }: SurfaceContext): Promise<string> {
  return surfaceFixture(world, 'people.schedule', async () => {
    const validFrom = `${yearsAhead(businessDate, 5)}-01-01`;
    await seedWorkSchedule({
      organizationId: world.orgId,
      employeeRecordId: await employeeRecordId(world),
      actorUserId: world.users.admin.id,
      validFrom,
      weekdayMinutes: 480,
      note: `Layout Wochenplan ${world.runId}`,
    });
    return validFrom;
  });
}

async function seedSickness({ world, businessDate }: SurfaceContext): Promise<string> {
  const { startDate, endDate } = sicknessDates(businessDate);
  await surfaceFixture(world, 'people.sickness-report', async () => {
    await seedSicknessReport({
      organizationId: world.orgId,
      employeeRecordId: await employeeRecordId(world),
      reportedBy: world.users.admin.id,
      startDate,
      endDate,
    });
    return startDate;
  });
  return sicknessReportRangeText(startDate, endDate);
}

/** A personnel record without a login, opened on its own detail page. */
async function openNoLoginRecord(
  context: SurfaceContext,
  name: `${string}.${string}`,
  lastName: string,
  prepare?: (recordId: string) => Promise<void>,
): Promise<void> {
  const { page, world, businessDate } = context;
  const recordId = await surfaceFixture(world, name, async () => {
    const id = await seedNoLoginPersonnelRecord({
      organizationId: world.orgId,
      actorUserId: world.users.admin.id,
      firstName: 'Layout',
      lastName: worldName(lastName, world.runId),
      entryDate: businessDate,
    });
    await prepare?.(id);
    return id;
  });
  await openSurface(page, { route: `/mitarbeiter/${recordId}` });
}

/** A job planned on the date, whose visit the personnel record holds alone. */
async function seedJobVisitForRecord(input: {
  orgId: string;
  actorId: string;
  jobNumber: string;
  title: string;
  plannedDate: string;
  employeeRecordId: string;
}): Promise<void> {
  const admin = createAdminClient();
  const jobId = await seedJob(input);
  const { data: visit } = await admin
    .from('planning_occurrences')
    .select('id')
    .eq('organization_id', input.orgId)
    .eq('legacy_source_job_id', jobId)
    .single()
    .throwOnError();
  await admin
    .from('planning_occurrence_assignments')
    .insert({
      organization_id: input.orgId,
      occurrence_id: visit.id,
      employee_record_id: input.employeeRecordId,
      assigned_by: input.actorId,
    })
    .throwOnError();
}

async function sicknessMenuItem(
  context: SurfaceContext,
  item: Parameters<typeof sicknessReportMenuItem>[1],
): Promise<Locator> {
  const range = await seedSickness(context);
  await reloadSurface(context);
  return openMenuItem(
    sicknessReportActionsButton(context.page, range),
    sicknessReportMenuItem(context.page, item),
  );
}

function sicknessMenuButton({ page, businessDate }: SurfaceContext): Locator {
  const { startDate, endDate } = sicknessDates(businessDate);
  return sicknessReportActionsButton(page, sicknessReportRangeText(startDate, endDate));
}

function sicknessOpener(
  item: Parameters<typeof sicknessReportMenuItem>[1],
  dialog: Parameters<typeof sicknessManagerDialog>[1],
): DialogOpener {
  return {
    trigger: (context) => sicknessMenuItem(context, item),
    layer: (page: Page) => sicknessManagerDialog(page, dialog),
    returnFocus: sicknessMenuButton,
  };
}

/** The weekly school rule of the audit apprentice, years ahead of the business date. */
function apprenticeSchoolRuleStart(businessDate: string): string {
  return `${yearsAhead(businessDate, 3)}-09-01`;
}

function apprenticeRuleText(businessDate: string): string {
  return describeSchoolDay({
    id: 'audit',
    employeeRecordId: 'audit',
    kind: 'weekday',
    weekday: 1,
    startDate: apprenticeSchoolRuleStart(businessDate),
    endDate: null,
    cancelledAt: null,
  });
}

/** An apprentice without a login, with a weekly school rule, opened on the detail page. */
async function openApprenticeRecord(context: SurfaceContext): Promise<void> {
  const { world, businessDate } = context;
  await openNoLoginRecord(context, 'people.apprentice-record', 'Azubi', async (recordId) => {
    await seedEmploymentCondition({
      organizationId: world.orgId,
      employeeRecordId: recordId,
      actorUserId: world.users.admin.id,
      validFrom: businessDate,
      employmentType: 'ausbildung',
      weeklyHours: 40,
      vacationDaysPerYear: 30,
      note: `Layout Ausbildung ${world.runId}`,
    });
    await seedSchoolDay({
      organizationId: world.orgId,
      employeeRecordId: recordId,
      actorUserId: world.users.admin.id,
      rule: { kind: 'weekday', weekday: 1, startDate: apprenticeSchoolRuleStart(businessDate) },
    });
  });
}

function schoolDayMenuOpener(
  item: Parameters<typeof schoolDayMenuItem>[1],
  layer: (page: Page) => Locator,
): DialogOpener {
  return {
    trigger: async (context: SurfaceContext) => {
      await openApprenticeRecord(context);
      return openMenuItem(
        schoolDayActionsButton(context.page, apprenticeRuleText(context.businessDate)),
        schoolDayMenuItem(context.page, item),
      );
    },
    layer,
    returnFocus: ({ page, businessDate }: SurfaceContext) =>
      schoolDayActionsButton(page, apprenticeRuleText(businessDate)),
  };
}

export const PEOPLE_OPENERS = {
  'people.school-day-add': {
    trigger: async (context) => {
      await openApprenticeRecord(context);
      return addSchoolDayButton(context.page);
    },
    layer: (page) => schoolDayDialog(page, 'add'),
  },
  'people.school-day-end': schoolDayMenuOpener('end', (page) => schoolDayDialog(page, 'end')),
  'people.school-day-cancel': schoolDayMenuOpener('cancel', schoolDayCancelConfirmation),
  'people.create-personnel': {
    trigger: async ({ page }) => createPersonnelRecordButton(page),
    layer: (page) => peopleDialog(page, 'createRecord'),
  },
  'people.invite': {
    trigger: async ({ page }) => memberInviteButton(page),
    layer: (page) => peopleDialog(page, 'invite'),
  },
  'people.invite-cancel': {
    mainView: { tab: 'invitations' },
    trigger: async (context) => {
      const { page, world } = context;
      await surfaceFixture(world, 'people.pending-invite', () =>
        seedOrganizationInvite({
          organizationId: world.orgId,
          email: inviteEmail(world, 'pending'),
          status: 'pending',
        }),
      );
      await reloadSurface(context);
      await inPageTab(page, 'invitations').click();
      const row = personEntry(page, inviteEmail(world, 'pending'));
      return openMenuItem(memberRowActionsButton(row), memberMenuItem(page, 'cancelInvitation'));
    },
    layer: (page) => peopleConfirmation(page, 'inviteCancel'),
    returnFocus: ({ page, world }) =>
      memberRowActionsButton(personEntry(page, inviteEmail(world, 'pending'))),
  },
  'people.invite-delete': {
    mainView: { tab: 'invitations' },
    trigger: async (context) => {
      const { page, world } = context;
      await surfaceFixture(world, 'people.cancelled-invite', () =>
        seedOrganizationInvite({
          organizationId: world.orgId,
          email: inviteEmail(world, 'cancelled'),
          status: 'cancelled',
        }),
      );
      await reloadSurface(context);
      await inPageTab(page, 'invitations').click();
      const row = personEntry(page, inviteEmail(world, 'cancelled'));
      return openMenuItem(memberRowActionsButton(row), versionMenuItem(page, 'delete'));
    },
    layer: (page) => peopleConfirmation(page, 'inviteDelete'),
    returnFocus: ({ page, world }) =>
      memberRowActionsButton(personEntry(page, inviteEmail(world, 'cancelled'))),
  },
  'people.member-remove': {
    trigger: async ({ page, world }) =>
      openMenuItem(
        memberRowActionsButton(personEntry(page, employeeName(world))),
        memberMenuItem(page, 'remove'),
      ),
    layer: (page) => peopleConfirmation(page, 'memberRemove'),
    returnFocus: ({ page, world }) => memberRowActionsButton(personEntry(page, employeeName(world))),
  },
  'people.member-role-escalation': {
    trigger: async ({ page, world }) => {
      const changeRole = await openMenuItem(
        memberRowActionsButton(personEntry(page, employeeName(world))),
        memberMenuItem(page, 'changeRole'),
      );
      await changeRole.focus();
      await pressKey(page, 'ArrowRight');
      return page.getByRole('menuitem', { name: 'Büro', exact: true });
    },
    layer: (page) => peopleConfirmation(page, 'roleEscalation'),
    returnFocus: ({ page, world }) => memberRowActionsButton(personEntry(page, employeeName(world))),
  },
  'people.team-dissolve': {
    mainView: { tab: 'teams' },
    trigger: async (context) => {
      const { page, world } = context;
      await surfaceFixture(world, 'people.team', () =>
        seedTeam({
          organizationId: world.orgId,
          actorUserId: world.users.admin.id,
          name: teamName(world),
          description: 'Team für den Layout-Audit',
        }),
      );
      await reloadSurface(context);
      await inPageTab(page, 'teams').click();
      return teamDissolveButton(page, teamName(world));
    },
    layer: teamDissolveConfirmation,
  },
  'people.personnel-invite': {
    trigger: async (context) => {
      await openNoLoginRecord(context, 'people.no-login-record', 'Zugang');
      return personnelInviteButton(context.page);
    },
    layer: (page) => peopleDialog(page, 'personnelInvite'),
  },
  'people.condition': {
    trigger: async ({ page }) => addConditionButton(page),
    layer: (page) => peopleDialog(page, 'addCondition'),
  },
  'people.condition-delete': {
    trigger: async (context) => {
      const validFrom = await seedCondition(context);
      await reloadSurface(context);
      return openMenuItem(
        versionActionsButton(context.page, 'condition', validFrom),
        versionMenuItem(context.page, 'delete'),
      );
    },
    layer: (page) => peopleConfirmation(page, 'conditionDelete'),
    returnFocus: ({ page, businessDate }) =>
      versionActionsButton(page, 'condition', `${yearsAhead(businessDate, 5)}-01-01`),
  },
  'people.schedule': {
    trigger: async ({ page }) => addWorkScheduleButton(page),
    layer: (page) => peopleDialog(page, 'addSchedule'),
  },
  'people.schedule-delete': {
    trigger: async (context) => {
      const validFrom = await seedSchedule(context);
      await reloadSurface(context);
      return openMenuItem(
        versionActionsButton(context.page, 'schedule', validFrom),
        versionMenuItem(context.page, 'delete'),
      );
    },
    layer: (page) => peopleConfirmation(page, 'scheduleDelete'),
    returnFocus: ({ page, businessDate }) =>
      versionActionsButton(page, 'schedule', `${yearsAhead(businessDate, 5)}-01-01`),
  },
  'people.sickness-record': {
    trigger: async ({ page }) => recordSicknessButton(page),
    layer: (page) => sicknessManagerDialog(page, 'record'),
  },
  'people.sickness-end': sicknessOpener('changeEnd', 'end'),
  'people.sickness-correct': sicknessOpener('correct', 'correct'),
  'people.sickness-evidence': sicknessOpener('evidence', 'evidence'),
  'people.sickness-cancel': sicknessOpener('cancel', 'cancel'),
  'people.lifecycle-access': {
    trigger: async ({ page }) => lifecycleDialogTrigger(page, 'access'),
    layer: (page) => lifecycleDialog(page, 'access'),
  },
  'people.lifecycle-transition': {
    trigger: async ({ page }) => lifecycleDialogTrigger(page, 'transition'),
    layer: (page) => lifecycleDialog(page, 'transition'),
  },
  'people.lifecycle-handover': {
    // The handover lists open work: a record without a login holds a visit
    // years ahead, so no other surface of the world shows it.
    trigger: async (context) => {
      const { world, businessDate } = context;
      await openNoLoginRecord(context, 'people.lifecycle-handover', 'Übergabe', async (recordId) => {
        await seedJobVisitForRecord({
          orgId: world.orgId,
          actorId: world.users.admin.id,
          jobNumber: `LAYOUT-UEB-${world.runId}`,
          title: worldName('Layout Übergabe', world.runId),
          plannedDate: `${yearsAhead(businessDate, 5)}-03-02`,
          employeeRecordId: recordId,
        });
      });
      return handoverTrigger(context.page);
    },
    layer: (page) => handoverDialog(page),
  },
  'people.refused-phone-work': {
    trigger: async (context) => {
      const { page, world } = context;
      await surfaceFixture(world, 'people.refused-phone-work', () =>
        seedRefusedClockStart(world, world.users.employee),
      );
      await reloadSurface(context);
      return refusedPhoneWorkEntry(page, 'Stempelzeit', employeeName(world));
    },
    layer: (page) => page.getByRole('dialog', { name: /^Stempelzeit von / }),
  },
  'people.lifecycle-document': {
    trigger: async ({ page }) => lifecycleDialogTrigger(page, 'document'),
    layer: (page) => lifecycleDialog(page, 'document'),
  },
  'people.onboarding-plan': {
    trigger: async ({ page }) => lifecycleDialogTrigger(page, 'plan'),
    layer: (page) => lifecycleDialog(page, 'plan'),
  },
  'people.onboarding-requirement': {
    // The employee keeps no plan for people.onboarding-plan, so the plan
    // lives on its own record without a login.
    trigger: async (context) => {
      const { world } = context;
      await openNoLoginRecord(context, 'people.onboarding-record', 'Onboarding', async (recordId) => {
        await seedPersonnelOnboardingPlan({
          organizationId: world.orgId,
          employeeRecordId: recordId,
          actorUserId: world.users.admin.id,
          name: worldName('Layout Onboarding', world.runId),
          templateVersionId: null,
          targetStartDate: null,
        });
      });
      return lifecycleDialogTrigger(context.page, 'requirement');
    },
    layer: (page) => lifecycleDialog(page, 'requirement'),
  },
} satisfies Partial<Record<DialogOpenerId, DialogOpener>>;
