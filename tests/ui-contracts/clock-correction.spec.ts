import { expect, test, type Locator, type Page } from '@playwright/test';
import { MAX_TIMELINE_ROWS } from '@/lib/time-corrections/timeline';
import {
  CLOCKED_OUT_STATE,
  keepLateChain,
  mountClock,
  openStoppedChain,
  unsentOnDevice,
  unsentSection,
  type KeptStep,
} from './clock-unsent-support';
import { answerHeldWrite, expectHeldWrite } from './open-fixture';

// „Korrektur beantragen“ with the app's own form: it starts from everything the phone kept of the
// session, and the kept events leave only when the filed request still holds the activity that came
// from the kept start (werk-flow/werkflow-planning#1560 and #1561).
test.use({ timezoneId: 'Europe/Berlin' });
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-11-11T12:00:00Z')));

const JOB_A = '40000000-0000-4000-8000-00000000000a';
const JOB_B = '40000000-0000-4000-8000-00000000000b';
const workOn = (jobId: string) => ({ kind: 'work', allocationKind: 'job', jobId }) as const;

/** Monday 07:00 to 16:00 in Berlin, with a break from 12:00 to 12:30. */
const DAY_WITH_BREAK: KeptStep[] = [
  ['start', '2026-11-09T06:00:00.000Z'],
  ['switch', '2026-11-09T11:00:00.000Z'],
  ['return', '2026-11-09T11:30:00.000Z'],
  ['end', '2026-11-09T15:00:00.000Z'],
];

/** Monday's start at 07:00 whose end never reached the phone, and a second session from 13:00 to 14:00. */
const START_WITHOUT_END: KeptStep[] = [
  ['start', '2026-11-09T06:00:00.000Z'],
  ['start', '2026-11-09T12:00:00.000Z'],
  ['end', '2026-11-09T13:00:00.000Z'],
];

const showEmployeesForm = (): void => {
  window.uiContractFixture = 'clock-correction';
};
const showAdminsForm = (): void => {
  window.uiContractFixture = 'clock-correction';
  window.contractRole = 'admin';
};

/** The form „Korrektur beantragen“ opens for a chain the server refuses to record by itself. */
async function openCorrection(page: Page, role: 'employee' | 'admin', chain: KeptStep[]): Promise<Locator> {
  await mountClock(page, CLOCKED_OUT_STATE, role === 'admin' ? showAdminsForm : showEmployeesForm, {
    outcome: 'conflict',
    code: 'correction_required',
  });
  await keepLateChain(page, CLOCKED_OUT_STATE, chain);
  await openStoppedChain(page);
  await unsentSection(page).getByRole('button', { name: 'Korrektur beantragen', exact: true }).click();
  const form = page.getByRole('dialog', {
    name: role === 'admin' ? 'Manuelle Eintragung' : 'Zeit nachtragen',
    exact: true,
  });
  await expect(form).toBeVisible();
  return form;
}

const activity = (form: Locator, number: number): Locator =>
  form
    .getByRole('region', { name: 'Ablauf des Tages' })
    .getByRole('listitem')
    .filter({ has: form.page().getByText(`Tätigkeit ${number}`, { exact: true }) });

/** The timeline shows exactly these activities, each with its kind and times; an empty time shows its colon alone. */
async function expectActivities(form: Locator, ...rows: [kind: string, from: string, to: string][]) {
  await expect(form.getByRole('region', { name: 'Ablauf des Tages' }).getByRole('listitem')).toHaveCount(
    rows.length,
  );
  for (const [index, [kind, from, to]] of rows.entries()) {
    const row = activity(form, index + 1);
    await expect(row.getByRole('combobox', { name: 'Art' })).toHaveText(kind);
    await expect(row.getByRole('group', { name: 'Von' })).toHaveText(from);
    await expect(row.getByRole('group', { name: 'Bis' })).toHaveText(to);
  }
}

async function typeTime(row: Locator, field: 'Von' | 'Bis', digits: string): Promise<void> {
  await row.getByRole('group', { name: field }).focus();
  await row.page().keyboard.type(digits);
}

/** Files the timeline with a reason; the server accepts it. Answers what the request proposed. */
async function file(page: Page, form: Locator): Promise<unknown> {
  await form.getByRole('textbox', { name: 'Grund' }).fill('Ohne Empfang im Keller gearbeitet');
  await form.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.calendarWriteContract.calls.length)).toBe(1);
  const input = await page.evaluate(() => window.calendarWriteContract.calls[0]?.input);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect(form).toHaveCount(0);
  return input;
}

const fact = (entryType: string, timestamp: string, activityKind: string, jobId: string | null = null) =>
  expect.objectContaining({ entryType, timestamp, activityKind, jobId });

for (const role of ['employee', 'admin'] as const) {
  test(`a kept session with a break opens as its timeline and is filed with the break: ${role}`, async ({
    page,
  }) => {
    const form = await openCorrection(page, role, DAY_WITH_BREAK);
    await expectActivities(
      form,
      ['Arbeit', '07:00', '12:00'],
      ['Pause', '12:00', '12:30'],
      ['Arbeit', '12:30', '16:00'],
    );
    // The kept time is the person's own, so nobody else can be chosen.
    await expect(form.getByRole('combobox', { name: /^Mitarbeiter/ })).toHaveCount(0);
    expect(await file(page, form)).toMatchObject({
      kind: 'add',
      source: null,
      proposedFacts: [
        fact('clock_in', '2026-11-09T06:00:00.000Z', 'work'),
        fact('break_start', '2026-11-09T11:00:00.000Z', 'break'),
        fact('break_end', '2026-11-09T11:30:00.000Z', 'work'),
        fact('clock_out', '2026-11-09T15:00:00.000Z', 'work'),
      ],
    });
    expect(await unsentOnDevice(page)).toEqual([]);
  });
}

test('a kept day that ended during its break is filed unchanged, with that break last', async ({ page }) => {
  const form = await openCorrection(page, 'employee', [
    ['start', '2026-11-09T06:00:00.000Z'],
    ['switch', '2026-11-09T11:00:00.000Z'],
    ['end', '2026-11-09T11:30:00.000Z'],
  ]);
  await expectActivities(form, ['Arbeit', '07:00', '12:00'], ['Pause', '12:00', '12:30']);
  expect(await file(page, form)).toMatchObject({
    proposedFacts: [
      fact('clock_in', '2026-11-09T06:00:00.000Z', 'work'),
      fact('break_start', '2026-11-09T11:00:00.000Z', 'break'),
      fact('clock_out', '2026-11-09T11:30:00.000Z', 'break'),
    ],
  });
  expect(await unsentOnDevice(page)).toEqual([]);
});

test('a kept change of job keeps both jobs', async ({ page }) => {
  const form = await openCorrection(page, 'admin', [
    ['start', '2026-11-09T06:00:00.000Z', workOn(JOB_A)],
    ['switch', '2026-11-09T09:00:00.000Z', workOn(JOB_B)],
    ['end', '2026-11-09T15:00:00.000Z'],
  ]);
  await expectActivities(form, ['Arbeit', '07:00', '10:00'], ['Arbeit', '10:00', '16:00']);
  expect(await file(page, form)).toMatchObject({
    proposedFacts: [
      fact('clock_in', '2026-11-09T06:00:00.000Z', 'work', JOB_A),
      fact('clock_out', '2026-11-09T09:00:00.000Z', 'work', JOB_A),
      fact('clock_in', '2026-11-09T09:00:00.000Z', 'work', JOB_B),
      fact('clock_out', '2026-11-09T15:00:00.000Z', 'work', JOB_B),
    ],
  });
  expect(await unsentOnDevice(page)).toEqual([]);
});

test('a kept session of today with a break opens as its timeline, and its reason names no past day', async ({
  page,
}) => {
  const form = await openCorrection(page, 'employee', [
    ['start', '2026-11-11T06:00:00.000Z'],
    ['switch', '2026-11-11T08:00:00.000Z'],
    ['return', '2026-11-11T08:30:00.000Z'],
    ['end', '2026-11-11T10:00:00.000Z'],
  ]);
  await expectActivities(
    form,
    ['Arbeit', '07:00', '09:00'],
    ['Pause', '09:00', '09:30'],
    ['Arbeit', '09:30', '11:00'],
  );
  await expect(form.getByText('vergangenen Tag')).toHaveCount(0);
  await file(page, form);
  expect(await unsentOnDevice(page)).toEqual([]);
});

test('a start without an end stays the first activity whatever is planned that day, and leaves once it is filed, its time corrected', async ({
  page,
}) => {
  const form = await openCorrection(page, 'employee', START_WITHOUT_END);
  await expectActivities(form, ['Arbeit', '07:00', ':']);
  // No planned visit is asked for, so none can take the kept start's place.
  expect(await page.evaluate(() => window.uiContractPlannedVisits.calls)).toEqual([]);

  await typeTime(activity(form, 1), 'Von', '0645');
  await typeTime(activity(form, 1), 'Bis', '1200');
  expect(await file(page, form)).toMatchObject({
    proposedFacts: [
      fact('clock_in', '2026-11-09T05:45:00.000Z', 'work'),
      fact('clock_out', '2026-11-09T11:00:00.000Z', 'work'),
    ],
  });
  // The second session was never in this form.
  expect((await unsentOnDevice(page)).map(({ action }) => action)).toEqual(['start', 'end']);
});

test('a request for other hours of the day leaves the kept start on the phone', async ({ page }) => {
  const form = await openCorrection(page, 'employee', START_WITHOUT_END);
  await form.getByRole('button', { name: 'Tätigkeit hinzufügen', exact: true }).click();
  await typeTime(activity(form, 2), 'Von', '1300');
  await typeTime(activity(form, 2), 'Bis', '1400');
  await form.getByRole('button', { name: 'Tätigkeit 1 entfernen', exact: true }).click();
  await expectActivities(form, ['Arbeit', '13:00', '14:00']);
  await file(page, form);
  await expect(unsentSection(page)).toBeVisible();
  expect(await unsentOnDevice(page)).toHaveLength(START_WITHOUT_END.length);
});

test('a session with a break whose first activity the person removed stays on the phone', async ({
  page,
}) => {
  const form = await openCorrection(page, 'admin', DAY_WITH_BREAK);
  await form.getByRole('button', { name: 'Tätigkeit 1 entfernen', exact: true }).click();
  await form.getByRole('button', { name: 'Tätigkeit 1 entfernen', exact: true }).click();
  await expectActivities(form, ['Arbeit', '12:30', '16:00']);
  await file(page, form);
  await expect(unsentSection(page)).toBeVisible();
  expect(await unsentOnDevice(page)).toHaveLength(DAY_WITH_BREAK.length);
});

test('a session with more activities than a timeline holds opens an empty one and stays on the phone', async ({
  page,
}) => {
  const quarterHours = Array.from({ length: MAX_TIMELINE_ROWS + 1 }, (_, index) =>
    new Date(Date.parse('2026-11-09T06:00:00.000Z') + index * 15 * 60_000).toISOString(),
  );
  const chain = quarterHours.map(
    (capturedAt, index): KeptStep =>
      index === 0
        ? ['start', capturedAt, workOn(JOB_A)]
        : ['switch', capturedAt, workOn(index % 2 ? JOB_B : JOB_A)],
  );
  const form = await openCorrection(page, 'employee', [...chain, ['end', '2026-11-09T15:00:00.000Z']]);
  await expectActivities(form, ['Arbeit', ':', ':']);
  await typeTime(activity(form, 1), 'Von', '0700');
  await typeTime(activity(form, 1), 'Bis', '1600');
  await file(page, form);
  await expect(unsentSection(page)).toBeVisible();
  expect(await unsentOnDevice(page)).toHaveLength(chain.length + 1);
});

test('a session with only a start and an end opens the plain form for an Admin', async ({ page }) => {
  const form = await openCorrection(page, 'admin', [
    ['start', '2026-11-09T06:00:00.000Z'],
    ['end', '2026-11-09T15:00:00.000Z'],
  ]);
  await expect(form.getByRole('group', { name: 'Einstempeln' })).toHaveText('07:00');
  await expect(form.getByRole('group', { name: 'Ausstempeln' })).toHaveText('16:00');
  await expect(form.getByRole('combobox', { name: /^Mitarbeiter/ })).toContainText('Erika Muster');
  await expect(form.getByRole('region', { name: 'Ablauf des Tages' })).toHaveCount(0);
  await form.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'manual-entry');
  await answerHeldWrite(page, null);
  await expect(form).toHaveCount(0);
  expect(await unsentOnDevice(page)).toEqual([]);
});
