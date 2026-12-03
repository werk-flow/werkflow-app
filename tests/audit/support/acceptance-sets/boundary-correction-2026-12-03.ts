import { createHash, randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import { z } from 'zod';
import { addLocalDays, getBusinessTodayIso, resolveBerlinWallTime } from '../../../../lib/date-time/berlin';
import type { TimeCorrectionSnapshot } from '../../../../lib/time-corrections/types';
import { uuidSchema } from '../../../../lib/validation/uuid';
import { getEmployeeRecordStateByUser } from '../../../golden/support/db/personnel';
import { createAdminClient } from '../../../golden/support/db/shared';
import {
  TIME_CORRECTION_COPY,
  timeCorrectionDialog,
  timeCorrectionReasonField,
  timeHistoryTab,
} from '../../../golden/support/steps/time-tracking';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

/**
 * werk-flow/werkflow-planning#629 (werk-flow/werkflow-app#774) of 2026-12-03:
 * a correction that names one boundary of approved time changes only its
 * time, so the dialog shows no „Korrektur“ choice. The employee opens it from
 * the Pause row's „Ende korrigieren“, the office from the break end's row of
 * the entry list. The images before the change come from the same set on
 * `main`.
 */

/** The approved time: work 07:00–10:00, Pause 10:00–10:30, work 10:30–12:00 two days ago. */
const FACTS = [
  ['clock_in', '07:00', 'work'],
  ['break_start', '10:00', 'break'],
  ['break_end', '10:30', 'work'],
  ['clock_out', '12:00', 'work'],
] as const;

const appliedResult = z.object({ status: z.literal('approved'), applicationId: uuidSchema });

/** The Büro applies the employee's added day with a break directly, as „Zeit nachtragen“ does. */
async function seedAppliedDayWithBreak(world: TestWorld): Promise<string> {
  const date = addLocalDays(getBusinessTodayIso(), -2);
  const subject = await getEmployeeRecordStateByUser(world.orgId, world.users.employee.id);
  const proposed: TimeCorrectionSnapshot = {
    schemaVersion: 1,
    facts: FACTS.map(([entryType, time, kind]) => {
      const instant = resolveBerlinWallTime(`${date}T${time}`);
      if (instant?.resolution !== 'exact') throw new Error('The capture day needs exact Berlin times.');
      return {
        factId: `boundary-${entryType}`,
        employeeRecordId: subject.id,
        userId: world.users.employee.id,
        entryType,
        timestamp: instant.instant.toISOString(),
        jobId: null,
        activityKind: kind,
        activity:
          kind === 'break'
            ? { kind, allocationKind: 'none' }
            : { kind, allocationKind: 'unallocated', jobId: null },
        isManual: true,
      };
    }),
  };
  const before: TimeCorrectionSnapshot = { schemaVersion: 1, facts: [] };
  const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const admin = createAdminClient();
  const revision = await admin
    .from('time_timeline_revisions')
    .select('revision')
    .eq('organization_id', world.orgId)
    .maybeSingle()
    .throwOnError();
  const { data } = await admin
    .rpc('create_time_correction_request', {
      p_organization_id: world.orgId,
      p_subject_employee_record_id: subject.id,
      p_actor_id: world.users.buero.id,
      p_operation_id: randomUUID(),
      p_kind: 'add',
      p_reason: `Tag mit Pause nachgetragen ${world.runId}`,
      p_source_scope_key: digest({ proposedFacts: proposed.facts, runId: world.runId }),
      p_source_fingerprint: digest({ beforeSnapshot: before, sources: [] }),
      p_before_snapshot: before,
      p_proposed_snapshot: proposed,
      p_sources: [],
      p_responsibility_snapshot: { timelineRevision: revision.data?.revision ?? 0 },
    })
    .throwOnError();
  return appliedResult.parse(data).applicationId;
}

const appliedDay = (world: TestWorld) =>
  surfaceFixture(world, 'time.applied-day-with-break', () => seedAppliedDayWithBreak(world));

async function zeiterfassung(world: TestWorld): Promise<SurfaceDestination> {
  await appliedDay(world);
  return { route: '/zeiterfassung' };
}

/**
 * Opens the correction of the entry a row action names, once: the act runs
 * per width on the same page, and the dialog stays open across widths.
 */
function openCorrection(action: (scope: Locator, applicationId: string) => Locator) {
  return async (scope: Locator, world: TestWorld): Promise<void> => {
    const page = scope.page();
    const dialog = timeCorrectionDialog(page);
    if (await dialog.isVisible()) return;
    const applicationId = await appliedDay(world);
    const tab = timeHistoryTab(page);
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await action(scope, applicationId).click();
    await expect(timeCorrectionReasonField(dialog)).toBeVisible();
  };
}

/** The employee's Pause row (from its break start) and its „Ende korrigieren“. */
const pauseEnd = openCorrection((scope, applicationId) =>
  scope
    .locator(`[data-time-entry="correction:${applicationId}:boundary-break_start"]`)
    .getByRole('button', { name: 'Ende korrigieren', exact: true }),
);

/** The office's entry row of the break end, on the table or the phone's cards, whichever shows. */
const breakEndRow = openCorrection((scope, applicationId) =>
  scope
    .locator(`[data-time-entry="correction:${applicationId}:boundary-break_end"]:visible`)
    .getByRole('button', { name: TIME_CORRECTION_COPY.correct, exact: true }),
);

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

acceptanceSet({
  id: 'boundary-correction-2026-12-03',
  captures: [
    {
      id: 'employee-pause-ende-korrigieren',
      role: 'employee',
      route: '/zeiterfassung',
      view: { kind: 'page' },
      destination: zeiterfassung,
      act: pauseEnd,
      ...both,
    },
    {
      id: 'buero-pausenende-korrigieren',
      role: 'buero',
      route: '/zeiterfassung',
      view: { kind: 'page' },
      destination: zeiterfassung,
      act: breakEndRow,
      ...both,
    },
  ],
  standalone: [],
});
