import { expect, test, type Locator, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The time-entry, change-request and correction approval cards leave with the
// click. Until the server answers, nothing claims success; a refusal brings
// the card back with the reason, an acceptance confirms only after the write.
test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'time-approvals');
});

test('a time-entry card leaves at once and confirms only after the server accepted it', async ({ page }) => {
  const approve = page.getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true });
  await expect(approve).toBeVisible();
  await approve.click();
  await expect(approve).toHaveCount(0);
  await expectHeldWrite(page, 'review-entries');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('Der Zeiteintrag wurde genehmigt.');
  // The follow-up read no longer carries the reviewed session.
  await expect(approve).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractTimeApprovals.sessions)).toEqual([]);
});

test('the details opened from a time-entry card name one working time, also with a break added there', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 8 Std.');
  await expect(dialog.getByText('8 Std.', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Datum des Arbeitsblocks' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Pause hinzufügen', exact: true }).click();
  await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 7 Std. 30 Min.');
  await expect(dialog.getByText('7 Std. 30 Min.', { exact: true })).toBeVisible();
  await dialog.getByRole('group', { name: 'Pausenbeginn' }).focus();
  for (const key of ['1', '2', 'ArrowRight', '0', '0']) await page.keyboard.press(key);
  await dialog.getByRole('group', { name: 'Pausenende' }).focus();
  for (const key of ['1', '2', 'ArrowRight', '3', '0']) await page.keyboard.press(key);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'save-entry-block');
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 7 Std. 30 Min.');
  await expect(dialog.getByRole('group', { name: 'Pausenbeginn' })).toHaveText('12:00');
  await expect(dialog.getByRole('group', { name: 'Pausenende' })).toHaveText('12:30');
});

test('a refused time-entry review comes back and says that nothing changed', async ({ page }) => {
  const approve = page.getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true });
  await expect(approve).toBeVisible();
  await approve.click();
  await expect(approve).toHaveCount(0);
  await expectHeldWrite(page, 'review-entries');

  await answerHeldWrite(page, 'entry_not_pending');
  await expect(approve).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText(
    'Ein Eintrag wurde bereits bearbeitet. Die Ansicht wurde aktualisiert. Es wurde nichts geändert.',
  );
  expect(await page.evaluate(() => window.uiContractTimeApprovals.sessions)).toHaveLength(1);
});

test('a review refused because the responsibility ended says so and never confirms', async ({ page }) => {
  const approve = page.getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true });
  await expect(approve).toBeVisible();
  await approve.click();
  await expectHeldWrite(page, 'review-entries');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, 'not_responsible');
  // The refusal is the only message: no confirmation banner beside it.
  await expect(page.getByRole('alert')).toHaveText(
    'Du bist für diese Freigabe nicht mehr verantwortlich. Die Ansicht wurde aktualisiert. Es wurde nichts geändert.',
  );
  await expect(page.getByRole('alert')).toHaveCount(1);
  // The refusal brings the card back while the session is still listed.
  await expect(approve).toBeVisible();

  // The responsibility ended: the next authoritative read no longer lists the session.
  await page.evaluate(() => {
    window.uiContractTimeApprovals.sessions = [];
  });
  await page.getByRole('button', { name: 'Anträge aktualisieren', exact: true }).click();
  await expect(approve).toHaveCount(0);
});

test('after a responsibility refusal the view refreshes by itself and drops the session', async ({
  page,
}) => {
  const approve = page.getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true });
  await expect(approve).toBeVisible();
  await approve.click();
  await expectHeldWrite(page, 'review-entries');

  // The responsibility ended: the read after the refusal no longer lists the session.
  await page.evaluate(() => {
    window.uiContractTimeApprovals.sessions = [];
  });
  await answerHeldWrite(page, 'not_responsible');
  await expect(page.getByRole('alert')).toHaveText(
    'Du bist für diese Freigabe nicht mehr verantwortlich. Die Ansicht wurde aktualisiert. Es wurde nichts geändert.',
  );
  // No refresh click: the view reads again by itself.
  await expect(approve).toHaveCount(0);
});

test('a refused change request comes back with the reason and never confirms', async ({ page }) => {
  const approve = page.getByTitle('Genehmigen - Änderung wird bestätigt', { exact: true });
  await expect(approve).toBeVisible();
  await approve.click();
  await expect(approve).toHaveCount(0);
  await expectHeldWrite(page, 'review-change-request');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, 'request_already_reviewed');
  await expect(approve).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('Der Antrag wurde bereits bearbeitet.');
  expect(await page.evaluate(() => window.uiContractTimeApprovals.changeRequests)).toHaveLength(1);
});

test('a refused correction comes back with the reason and never confirms', async ({ page }) => {
  const corrections = page.getByRole('region', { name: 'Zeitkorrekturen prüfen', exact: true });
  const release = corrections.getByRole('button', { name: 'Freigeben', exact: true });
  await expect(release).toBeVisible();
  await release.click();
  await expect(release).toHaveCount(0);
  await expectHeldWrite(page, 'review-time-correction');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, 'stale_revision');
  await expect(release).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveText('Die Entscheidung konnte nicht gespeichert werden.');
  expect(await page.evaluate(() => window.uiContractTimeApprovals.corrections)).toHaveLength(1);
});

/** A second pending session with entries of its own, so the bulk action exists. */
async function addSecondSession(page: Page) {
  await page.evaluate(() => {
    const state = window.uiContractTimeApprovals;
    const [session] = state.sessions;
    if (!session?.clockIn || !session.clockOut)
      throw new Error('The fixture starts with one pending session.');
    const entryIds = ['contract-second-in', 'contract-second-out'];
    const [startId = '', endId = ''] = entryIds;
    state.sessions = [
      session,
      {
        ...session,
        id: 'contract-second-session',
        clockIn: { ...session.clockIn, id: startId },
        clockOut: { ...session.clockOut, id: endId },
        entryIds,
      },
    ];
  });
  await page.getByRole('button', { name: 'Anträge aktualisieren', exact: true }).click();
}

const LIST_CHANGED =
  'Die Liste hat sich geändert. Prüfe die Zeiten und entscheide erneut. Es wurde nichts geändert.';

/** Somebody ends the first pending session at 15:00 instead of 16:00; the open list does not know it yet. */
async function shortenFirstSession(page: Page) {
  await page.evaluate(() => {
    const [session] = window.uiContractTimeApprovals.sessions;
    if (!session?.clockOut) throw new Error('Missing clock-out');
    session.clockOut = {
      ...session.clockOut,
      timestamp: '2026-10-01T13:00:00.000Z',
      updatedAt: '2026-10-02T08:00:00.000001+00:00',
    };
  });
}

// werk-flow/werkflow-planning#1531: the approval covered the ids alone, so 12 hours were approved where 8 were shown.
test('„Alle genehmigen“ never approves times that changed since it opened, and shows them before the next try', async ({
  page,
}) => {
  await addSecondSession(page);
  const first = page.getByTestId('pending-session-contract-session-in');
  await expect(first).toContainText('16:00');
  const approveAll = page.getByRole('button', { name: 'Alle genehmigen', exact: true });
  await approveAll.click();
  const confirmation = page.getByRole('alertdialog', { name: 'Alle Zeiteinträge genehmigen?', exact: true });
  await shortenFirstSession(page);
  await confirmation.getByRole('button', { name: 'Genehmigen', exact: true }).click();
  await expectHeldWrite(page, 'review-entries');
  await answerHeldWrite(page, null);

  // Nothing was approved. The confirmation makes way for the list, which gives the reason and the new time.
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveText(LIST_CHANGED);
  await expect(first).toContainText('15:00');
  expect(await page.evaluate(() => window.uiContractTimeApprovals.sessions)).toHaveLength(2);

  await approveAll.click();
  await confirmation.getByRole('button', { name: 'Genehmigen', exact: true }).click();
  await expectHeldWrite(page, 'review-entries', 'review-entries');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('2 Zeiteinträge wurden genehmigt.');
  expect(await page.evaluate(() => window.uiContractTimeApprovals.sessions)).toEqual([]);
});

for (const [name, title, confirmed] of [
  ['approval', 'Genehmigen - Eintrag bleibt erhalten', 'Der Zeiteintrag wurde genehmigt.'],
  ['rejection', 'Ablehnen - Eintrag wird entfernt', 'Der Zeiteintrag wurde abgelehnt.'],
] as const) {
  test(`a card's ${name} never covers a time that changed since, and the card comes back with it`, async ({
    page,
  }) => {
    const decide = page.getByTitle(title, { exact: true });
    const card = page.getByTestId('pending-session-contract-session-in');
    await expect(card).toContainText('16:00');
    await shortenFirstSession(page);
    await decide.click();
    await expectHeldWrite(page, 'review-entries');
    await answerHeldWrite(page, null);
    await expect(page.getByRole('alert')).toHaveText(LIST_CHANGED);
    await expect(card).toContainText('15:00');
    expect(await page.evaluate(() => window.uiContractTimeApprovals.sessions)).toHaveLength(1);

    await decide.click();
    await expectHeldWrite(page, 'review-entries', 'review-entries');
    await answerHeldWrite(page, null);
    await expect(page.getByRole('alert')).toContainText(confirmed);
    expect(await page.evaluate(() => window.uiContractTimeApprovals.sessions)).toEqual([]);
  });
}

test('a refused „Alle genehmigen“ keeps its confirmation open with the reason, even when the read leaves one session', async ({
  page,
}) => {
  await addSecondSession(page);
  await page.getByRole('button', { name: 'Alle genehmigen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Alle Zeiteinträge genehmigen?', exact: true });
  await confirmation.getByRole('button', { name: 'Genehmigen', exact: true }).click();
  await expectHeldWrite(page, 'review-entries');

  // Another session approved one of them meanwhile: the read after the refusal lists one session.
  await page.evaluate(() => {
    const state = window.uiContractTimeApprovals;
    state.sessions = state.sessions.slice(0, 1);
  });
  await answerHeldWrite(page, 'entry_not_pending');
  await expect(confirmation.getByRole('alert')).toHaveText(
    'Ein Eintrag wurde bereits bearbeitet. Die Ansicht wurde aktualisiert. Es wurde nichts geändert.',
  );
  await expect(page.getByRole('button', { name: 'Alle genehmigen', exact: true })).toHaveCount(0);
  await confirmation.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
});

test('a retried „Alle genehmigen“ sends the entries the person confirmed, never a session the read added since', async ({
  page,
}) => {
  await addSecondSession(page);
  const confirmed = await page.evaluate(() =>
    window.uiContractTimeApprovals.sessions.flatMap(({ clockIn, clockOut }) =>
      [clockIn, clockOut].map((entry) => ({ id: entry?.id, version: entry?.updatedAt })),
    ),
  );
  await page.getByRole('button', { name: 'Alle genehmigen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Alle Zeiteinträge genehmigen?', exact: true });
  const approve = confirmation.getByRole('button', { name: 'Genehmigen', exact: true });
  await approve.click();
  await expectHeldWrite(page, 'review-entries');

  // Meanwhile the first session was decided elsewhere and a third one arrived: the read after the
  // refusal lists the second and the new session.
  await page.evaluate(() => {
    const state = window.uiContractTimeApprovals;
    const [first, second] = state.sessions;
    if (!first || !second) throw new Error('Two sessions are pending.');
    state.sessions = [second, { ...first, id: 'contract-new-session', entryIds: ['contract-new-entry'] }];
  });
  await answerHeldWrite(page, 'entry_not_pending');
  await expect(confirmation.getByRole('alert')).toHaveText(
    'Ein Eintrag wurde bereits bearbeitet. Die Ansicht wurde aktualisiert. Es wurde nichts geändert.',
  );
  await expect(confirmation).toContainText('2 ausstehende Zeiteinträge werden genehmigt.');

  // The retry sends the confirmed snapshot; the server refuses it again rather than widening it.
  await approve.click();
  const sent = { entries: confirmed, decision: 'approved' };
  await expect
    .poll(() => page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input)))
    .toEqual([sent, sent]);
  await answerHeldWrite(page, 'entry_not_pending');
  await expect(confirmation.getByRole('alert')).toHaveText(
    'Ein Eintrag wurde bereits bearbeitet. Die Ansicht wurde aktualisiert. Es wurde nichts geändert.',
  );
  expect(
    await page.evaluate(() => window.uiContractTimeApprovals.sessions.map((session) => session.id)),
  ).toEqual(['contract-second-session', 'contract-new-session']);
});

/** Its clock-in, the start and the end of its break, and its clock-out. */
const BLOCK_WITH_BREAK = [1, 2, 3, 4].map((index) => `50000000-0000-4000-8000-00000000000${index}`);

/** Opens the form of a pending block from 08:00 to 16:00 with a break at noon from its card. */
async function openBlockWithBreak(page: Page, switchJobs = false): Promise<Locator> {
  const submission = { ids: BLOCK_WITH_BREAK, switchJobs };
  await page.evaluate(({ ids, switchJobs }) => {
    const state = window.uiContractTimeApprovals;
    const [session] = state.sessions;
    const [startId, breakStartId, breakEndId, endId] = ids;
    if (!session?.clockIn || !session.clockOut || !startId || !breakStartId || !breakEndId || !endId)
      throw new Error('The fixture starts with one pending session.');
    state.sessions = [
      {
        ...session,
        id: startId,
        clockIn: { ...session.clockIn, id: startId, jobId: switchJobs ? 'Bad' : null },
        breaks: [
          {
            ...session.clockIn,
            id: breakStartId,
            entryType: 'break_start',
            timestamp: '2026-10-01T10:00:00.000Z',
          },
          {
            ...session.clockIn,
            id: breakEndId,
            jobId: switchJobs ? 'Heizung' : null,
            entryType: 'break_end',
            timestamp: '2026-10-01T10:30:00.000Z',
          },
        ],
        clockOut: { ...session.clockOut, id: endId },
        entryIds: ids,
      },
    ];
  }, submission);
  await page.getByRole('button', { name: 'Anträge aktualisieren', exact: true }).click();
  await page
    .getByTestId(`pending-session-${BLOCK_WITH_BREAK[0]}`)
    .getByRole('button', { name: 'Bearbeiten', exact: true })
    .click();
  return page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
}

// Without its break the form counted the block too long, and the server refused to move it to another
// day, because the break it did not show would have stayed behind.
test('the form of a card shows the break of its block and moves it along to another day', async ({
  page,
}) => {
  const dialog = await openBlockWithBreak(page);
  const field = (name: string) => dialog.getByRole('group', { name, exact: true });
  await expect(field('Pausenbeginn')).toHaveText('12:00');
  await expect(field('Pausenende')).toHaveText('12:30');
  await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 7 Std. 30 Min.');

  await field('Datum des Arbeitsblocks').focus();
  await page.keyboard.press('ArrowUp');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-entry-block');
  const moved = ['06:00', '14:00', '10:00', '10:30'].map((time) => `2026-10-02T${time}:00.000Z`);
  const [startId, breakStartId, breakEndId, endId] = BLOCK_WITH_BREAK;
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    entries: BLOCK_WITH_BREAK.map((id) => ({ id })),
    changes: [startId, endId, breakStartId, breakEndId].map((id, index) => ({ id, timestamp: moved[index] })),
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});

test('a pending clock-out alone stays on the day it closes when typed at midnight and moved one day', async ({
  page,
}) => {
  const id = '50000000-0000-4000-8000-000000000004';
  await page.evaluate((id) => {
    const state = window.uiContractTimeApprovals;
    const [session] = state.sessions;
    if (!session?.clockOut) throw new Error('The fixture starts with a pending clock-out.');
    state.sessions = [
      {
        ...session,
        id,
        date: '2026-07-15',
        clockIn: null,
        clockOut: { ...session.clockOut, id, timestamp: '2026-07-15T21:30:00.000Z' },
        entryIds: [id],
      },
    ];
  }, id);
  await page.getByRole('button', { name: 'Anträge aktualisieren', exact: true }).click();
  await page.getByTestId(`pending-session-${id}`).getByRole('button', { name: 'Bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  const day = dialog.getByRole('group', { name: 'Datum des Arbeitsblocks' });
  const end = dialog.getByRole('group', { name: 'Arbeitsende' });
  await expect(end).toHaveText('23:30');
  await end.focus();
  for (const key of ['0', 'ArrowRight', '0']) await page.keyboard.press(key);
  await day.focus();
  await expect(end).toHaveText('00:00');
  await expect.soft(day).toHaveText('15.07.2026');
  await page.keyboard.press('ArrowUp');
  await expect.soft(day).toHaveText('16.07.2026');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-entry-block');
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractEntryTimes)).toEqual([[id, '2026-07-16T22:00:00.000Z']]);
});

for (const decision of ['approved', 'rejected']) {
  test(`two jobs open separately while the submitted entries are ${decision} together`, async ({ page }) => {
    const dialog = await openBlockWithBreak(page, true);
    const card = page.getByTestId(`pending-session-${BLOCK_WITH_BREAK[0]}`);
    const edit = card.getByRole('button', { name: 'Bearbeiten' });
    await card.getByRole('button', { name: /08:00.*12:30.*Bad/ }).click();
    await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 4 Std.');
    await expect(dialog.getByRole('button', { name: 'Entfernen' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(dialog.getByRole('button', { name: /Genehmigen|Ablehnen/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await edit.click();
    await card.getByRole('button', { name: /12:30.*16:00.*Heizung/ }).click();
    await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 3 Std. 30 Min.');
    await page.keyboard.press('Escape');
    await card.getByRole('button', { name: decision === 'approved' ? 'Genehmigen' : 'Ablehnen' }).click();
    await expectHeldWrite(page, 'review-entries');
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
      entries: BLOCK_WITH_BREAK.map((id) => ({ id, version: '2026-10-01T16:00:00.000Z' })),
      decision,
    });
    await answerHeldWrite(page, null);
  });
}

test('a failed detail read can be retried on its card', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Bearbeiten' })).toBeVisible();
  await page.getByRole('button', { name: 'Anträge aktualisieren' }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractTimeApprovals.sessionReads)).toBe(2);
  expect(await page.evaluate(() => window.uiContractTimeApprovals.detailReads)).toBe(0);
  await page.evaluate(() => {
    window.uiContractTimeApprovals.failDetails = true;
  });
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('dialog')).toHaveAccessibleDescription('Arbeitszeit: 8 Std.');
});

// Realtime events wait for a dialog to close. Drive a queue refresh that commits while it is open.
async function refreshQueue(page: Page) {
  await page
    .getByRole('button', { name: 'Anträge aktualisieren', includeHidden: true })
    .dispatchEvent('click');
}

async function changeClockOut(page: Page) {
  await page.evaluate(() => {
    const [session] = window.uiContractTimeApprovals.sessions;
    if (!session?.clockOut) throw new Error('Missing clock-out');
    session.clockOut = {
      ...session.clockOut,
      timestamp: '2026-10-01T13:00:00.000Z',
      updatedAt: '2026-10-02T08:00:00.000Z',
    };
  });
  await refreshQueue(page);
  await expect(page.getByTestId(/^pending-session-/)).toContainText('15:00');
}

test('open approval details follow a changed clock-out and a break outside the submission', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 8 Std.');
  await changeClockOut(page);
  await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 7 Std.');
  await page.evaluate(() => {
    window.uiContractTimeApprovals.savedBreaks = [
      { start: '2026-10-01T10:00:00.000Z', end: '2026-10-01T10:30:00.000Z' },
    ];
  });
  await refreshQueue(page);
  await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 6 Std. 30 Min.');
});

async function editEnd(page: Page) {
  const dialog = await openBlockWithBreak(page);
  const end = dialog.getByRole('group', { name: 'Arbeitsende' });
  await end.focus();
  for (const key of ['1', '7']) await page.keyboard.press(key);
  await expect(end).toHaveText('17:00');
  return { dialog, end };
}

async function refuseEditedEnd(page: Page, dialog: Locator) {
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'save-entry-block');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    entries: BLOCK_WITH_BREAK.map((id) => ({ id, version: '2026-10-01T16:00:00.000Z' })),
    changes: [{ id: BLOCK_WITH_BREAK[3], timestamp: '2026-10-01T15:00:00.000Z' }],
  });
  await answerHeldWrite(page, 'stale_version');
  await expect(dialog.getByRole('alert')).toContainText(
    'Dieser Eintrag wurde gerade von jemand anderem geändert.',
  );
  await expect(dialog.getByRole('group', { name: 'Arbeitsende' })).toHaveText('17:00');
}

test('open approval edits keep the typed time and the versions from opening across a refresh', async ({
  page,
}) => {
  const { dialog, end } = await editEnd(page);
  await changeClockOut(page);
  await expect.poll(() => page.evaluate(() => window.uiContractTimeApprovals.detailReads)).toBe(2);
  await expect(end).toHaveText('17:00');
  await refuseEditedEnd(page, dialog);
});

test('an edit survives a split into two jobs and sends the opening versions', async ({ page }) => {
  const { dialog, end } = await editEnd(page);
  await page.evaluate(() => {
    const [session] = window.uiContractTimeApprovals.sessions;
    const resume = session?.breaks[1];
    if (!session || !resume) throw new Error('Missing break end');
    session.breaks[1] = { ...resume, jobId: 'Heizung', updatedAt: '2026-10-02T08:00:00.000Z' };
  });
  await refreshQueue(page);
  await expect(page.getByTestId(/^pending-session-/)).toContainText('Heizung');
  await expect(end).toHaveText('17:00');
  await refuseEditedEnd(page, dialog);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /12:30.*16:00.*Heizung/ })).toBeVisible();
});

test('losing the clock-out during an edit never confirms an unsent end', async ({ page }) => {
  const { dialog } = await editEnd(page);
  await page.evaluate(() => {
    const [session] = window.uiContractTimeApprovals.sessions;
    if (!session) throw new Error('Missing session');
    session.clockOut = null;
    session.breaks = [];
    session.entryIds = [session.id];
  });
  await refreshQueue(page);
  await expect(page.getByTestId(/^pending-session-/)).toContainText('Einstempeln: 08:00');
  await expect.poll(() => page.evaluate(() => window.uiContractTimeApprovals.detailReads)).toBe(2);
  await refuseEditedEnd(page, dialog);
});

test('an empty queue keeps only the edit until cancellation', async ({ page }) => {
  const { dialog, end } = await editEnd(page);
  await page.evaluate(() => {
    window.uiContractTimeApprovals.sessions = [];
    window.uiContractTimeApprovals.changeRequests = [];
  });
  await refreshQueue(page);
  await expect(
    page
      .getByTestId('pending-approvals-panel')
      .getByText('Alle Anträge sind bearbeitet; neue erscheinen hier sofort.'),
  ).toBeVisible();
  await expect(page.getByTestId(/^pending-session-/)).toHaveCount(0);
  await expect(end).toHaveText('17:00');
  await refuseEditedEnd(page, dialog);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toHaveCount(0);
});

test('another session stays actionable after a removed submission finishes saving', async ({ page }) => {
  const { dialog, end } = await editEnd(page);
  await page.evaluate(() => {
    const state = window.uiContractTimeApprovals;
    const session = state.sessions[0];
    if (!session) throw new Error('Missing edited submission');
    state.changeRequests = [];
    state.sessions = [{ ...session, id: 'elsewhere', firstName: 'Alex', lastName: 'Test' }];
  });
  await refreshQueue(page);
  const card = page.getByTestId('pending-session-elsewhere');
  await expect(card).toContainText('Alex Test');
  await expect(page.getByTestId(/^pending-session-/)).toHaveCount(1);
  await expect(end).toHaveText('17:00');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'save-entry-block');
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Genehmigen' })).toBeEnabled();
  await expect(page.getByTestId(/^pending-session-/)).toHaveCount(1);
});
