import { expect, test } from '../support/fixtures';
import { countJourneyClicks } from '../../../lib/testing/journey-clicks';
import { clockStateTarget } from '../../golden/support/browser-observation';
import { getTimeCaptureState } from '../../golden/support/db/time-tracking';
import {
  beginWorkArtifact,
  closeWorkArtifactDialog,
  workArtifactAction,
  workArtifactEntry,
  workArtifactField,
  workArtifactVersion,
} from '../../golden/support/spec-helpers/work-artifact-dialog';
import { openFieldWorkPack } from '../../golden/support/steps/work-field-pack';
import { jobInstructionItem, jobInstructionToggle } from '../../golden/support/steps/work-instructions';
import {
  checklistPointDone,
  enabledControl,
  fieldWorkPackReady,
  jobListEntry,
  jobListReady,
  seedChecklistPoints,
} from '../support/lab-journeys';
import { expectAtRest, expectEndlessAnimationCounted } from '../support/frames-at-rest';
import { idleFrames, openLabSession, recordLabStep } from '../support/lab-recorder';
import { ensureTypicalProfile, MEASURED_VISIT_TITLE } from '../support/performance-profile';
import {
  clockSheetAction,
  openClockSheet,
  settleLiveShell,
  usableListCount,
} from '../support/performance-steps';

// Lab counts of the field worker's journeys (lib/testing/journeys.ts), on the
// typical profile at a phone width with a four-times slower CPU. Each step id
// is registered in lib/testing/lab-steps.ts; the runner compares every record
// with lib/testing/lab-count-references.json.

/**
 * The lab step whose role, viewport and CPU profile LAB-F5 opens. It is named
 * here because a test that names a step id is part of that step's measured code.
 */
const RESTING_PROFILE = 'lab.field.clock-in';

test.describe('Lab counts of the field worker @AUDIT-LAB-FIELD', () => {
  test("LAB-F1 the field worker opens today's job from the job list @AUDIT-LAB-F1", async ({
    browser,
    baseURL,
    world,
  }) => {
    await ensureTypicalProfile(world);
    const lab = await openLabSession({ browser, baseURL, world, profileStep: 'lab.field.cold-start' });
    try {
      await recordLabStep(lab, 'lab.field.cold-start', {
        navigateTo: '/auftraege',
        usable: jobListReady(lab.page),
        rows: () => usableListCount(lab.page, 'auftraege'),
      });
      const clicks = await countJourneyClicks(lab.page, 'field.job.open');
      await recordLabStep(lab, 'lab.field.job-open', {
        trigger: () => jobListEntry(lab.page, MEASURED_VISIT_TITLE).click(),
        usable: fieldWorkPackReady(lab.page),
      });
      await expect(lab.page).toHaveURL(/\/auftraege\/PERF-[^/]+$/);
      await clicks.finish();
    } finally {
      await lab.dispose();
    }
  });

  test('LAB-F2 the field worker ticks a checklist point done @AUDIT-LAB-F2', async ({
    browser,
    baseURL,
    world,
  }) => {
    const { assignedJobNumber } = await ensureTypicalProfile(world);
    const point = `Prüfpunkt ${world.runId}`;
    await seedChecklistPoints({ world, jobNumber: assignedJobNumber, contents: [point] });
    const lab = await openLabSession({ browser, baseURL, world, profileStep: 'lab.field.checklist-tick' });
    try {
      await openFieldWorkPack(lab.page, assignedJobNumber);
      const item = jobInstructionItem(lab.page, point);
      await expect(jobInstructionToggle(item, 'done')).toBeEnabled();
      const clicks = await countJourneyClicks(lab.page, 'field.checklist.tick');
      await recordLabStep(lab, 'lab.field.checklist-tick', {
        trigger: () => jobInstructionToggle(item, 'done').click(),
        usable: enabledControl(jobInstructionToggle(item, 'open')),
      });
      await clicks.finish();
      expect(await checklistPointDone({ world, jobNumber: assignedJobNumber, content: point })).toBe(true);
    } finally {
      await lab.dispose();
    }
  });

  test('LAB-F3 the field worker saves a new Arbeitsnachweis @AUDIT-LAB-F3', async ({
    browser,
    baseURL,
    world,
  }) => {
    const { assignedJobNumber } = await ensureTypicalProfile(world);
    const title = `Bautagebuch ${world.runId}`;
    const lab = await openLabSession({ browser, baseURL, world, profileStep: 'lab.field.evidence-add' });
    try {
      await openFieldWorkPack(lab.page, assignedJobNumber);
      // The artifact dialog suspends every live view: the Realtime join's catch-up must land before it opens.
      await settleLiveShell(lab.page);
      const clicks = await countJourneyClicks(lab.page, 'field.evidence.add');
      const dialog = await beginWorkArtifact(lab.page, {
        kind: 'site_diary',
        title,
        summary: 'Leitungen im Bad freigelegt.',
      });
      await workArtifactField(dialog, 'progress').fill('Rohinstallation zur Hälfte fertig.');
      await recordLabStep(lab, 'lab.field.evidence-add', {
        trigger: () => workArtifactAction(dialog, 'saveDraft').click(),
        usable: workArtifactVersion(dialog, 1),
      });
      await closeWorkArtifactDialog(dialog);
      await expect(workArtifactEntry(lab.page, title)).toBeVisible();
      await clicks.finish();
    } finally {
      await lab.dispose();
    }
  });

  test('LAB-F4 the field worker clocks in, stays idle, and clocks out @AUDIT-LAB-F4', async ({
    browser,
    baseURL,
    world,
  }) => {
    await ensureTypicalProfile(world);
    const employee = world.users.employee;
    const sessionsBefore = (await getTimeCaptureState(world.orgId, employee.id)).sessions.length;
    const lab = await openLabSession({ browser, baseURL, world, profileStep: 'lab.field.clock-in' });
    try {
      await lab.page.goto('/dashboard');
      await expect(clockStateTarget(lab.page, 'out').locator).toBeVisible();
      // The clock dialog suspends every live view: the Realtime join's catch-up must land before it opens.
      await settleLiveShell(lab.page);
      const clicks = await countJourneyClicks(lab.page, 'field.clock');
      await openClockSheet(lab.page, false);
      await recordLabStep(lab, 'lab.field.clock-in', {
        trigger: () => clockSheetAction(lab.page, 'Arbeit starten').click(),
        usable: clockStateTarget(lab.page, 'in').locator,
      });
      await recordLabStep(lab, 'lab.field.idle-clocked-in', {
        trigger: () => idleFrames(lab.page),
        usable: clockStateTarget(lab.page, 'in').locator,
      });
      await openClockSheet(lab.page, true);
      await recordLabStep(lab, 'lab.field.clock-out', {
        trigger: () => clockSheetAction(lab.page, 'Erfassung beenden').click(),
        usable: clockStateTarget(lab.page, 'out').locator,
      });
      await clicks.finish();
    } finally {
      await lab.dispose();
    }
    const { sessions } = await getTimeCaptureState(world.orgId, employee.id);
    expect(sessions.length).toBe(sessionsBefore + 1);
    expect(sessions.every((session) => session.ended_at !== null)).toBe(true);
  });

  // No lab step: frames are no exact count, so the test holds each page to one limit itself.
  test("LAB-F5 the field worker's pages rest while the clock runs @AUDIT-LAB-F5", async ({
    browser,
    baseURL,
    world,
  }) => {
    const { assignedJobNumber } = await ensureTypicalProfile(world);
    const lab = await openLabSession({ browser, baseURL, world, profileStep: RESTING_PROFILE });
    try {
      const { page } = lab;
      await page.goto('/dashboard');
      await expect(clockStateTarget(page, 'out').locator).toBeVisible();
      await settleLiveShell(page);
      await openClockSheet(page, false);
      await clockSheetAction(page, 'Arbeit starten').click();
      await expect(clockStateTarget(page, 'in').locator).toBeVisible();
      for (const path of ['/dashboard', '/zeiterfassung', '/auftraege', `/auftraege/${assignedJobNumber}`]) {
        await page.goto(path);
        await expectAtRest(browser, page, `employee ${path}, clock running`);
      }
      await openClockSheet(page, true);
      await clockSheetAction(page, 'Erfassung beenden').click();
      await expect(clockStateTarget(page, 'out').locator).toBeVisible();
      await expectEndlessAnimationCounted(browser, page);
    } finally {
      await lab.dispose();
    }
  });
});
