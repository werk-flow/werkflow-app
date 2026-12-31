import { REALTIME_DEBOUNCE_MS } from '@/lib/realtime/events';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { answerHeldWrite, expectHeldWrite, openContractFixture, loadContractBundle } from './open-fixture';

for (const pauseBeforeSettle of [false, true]) {
  test(`events during a pending route render queue one follow-up${pauseBeforeSettle ? ' after re-enabling' : ''}`, async ({
    page,
  }) => {
    assertWorkspaceTestLock();
    await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
    await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
    const url = 'http://localhost/ui-contracts';
    await page.route(url, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<html lang="de"><body><div id="root"></div></body></html>',
      }),
    );
    await page.goto(url);
    await page.evaluate(() => {
      window.uiContractFixture = 'route-refresh';
    });
    await loadContractBundle(page);
    await expect(page.getByLabel('Serverstand')).toHaveText('vorher');
    await page.evaluate(() =>
      window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }),
    );
    await page.clock.runFor(151);
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
    await page.evaluate(() => {
      window.calendarContract.emit('clients');
      window.calendarContract.emit('clients');
    });
    await page.clock.runFor(500);
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
    await expect(page.getByLabel('Serverstand')).toHaveText('vorher');
    if (pauseBeforeSettle) await page.getByRole('button', { name: 'Aktualisierung pausieren' }).click();
    await page.evaluate(() => window.routeRefreshContract.complete(0, 'erster neuer Stand'));
    await expect(page.getByLabel('Serverstand')).toHaveText('erster neuer Stand');
    if (pauseBeforeSettle) {
      await page.clock.runFor(1_100);
      expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
      await page.getByRole('button', { name: 'Aktualisierung fortsetzen' }).click();
    }
    await page.clock.runFor(151);
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh', 'refresh']);
    await page.evaluate(() => window.routeRefreshContract.complete(1, 'nach allen Änderungen'));
    await expect(page.getByLabel('Serverstand')).toHaveText('nach allen Änderungen');
    await page.clock.runFor(1_100);
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh', 'refresh']);
  });
}

// realtime-and-caching.md, "Feedback and stability": another person's change never moves what
// the user types. The route refresh waits while the user types and runs once after.
test('a colleague’s change waits while the user types and refreshes once the field loses focus', async ({
  page,
}) => {
  assertWorkspaceTestLock();
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'route-refresh';
  });
  await loadContractBundle(page);
  await expect(page.getByLabel('Serverstand')).toHaveText('vorher');
  await page.getByLabel('Notiz').fill('Rückruf vereinbart');
  await page.evaluate(() => window.calendarContract.emit('clients'));
  await page.clock.runFor(1_100);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  await page.getByLabel('Notiz').blur();
  await page.clock.runFor(151);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
  await page.clock.runFor(1_100);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
});

test('the echo of a save that arrives before its response refreshes nothing', async ({ page }) => {
  assertWorkspaceTestLock();
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'route-refresh';
  });
  await loadContractBundle(page);
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  await page.evaluate(() => window.routeRefreshContract.complete(0, 'erster Stand'));
  await expect(page.getByLabel('Serverstand')).toHaveText('erster Stand');
  const navigation = () => page.evaluate(() => window.uiContractServices.navigation);
  expect(await navigation()).toEqual(['refresh']);

  const stamp = '2026-09-08T10:00:01.123456+00:00';
  await page.evaluate((updatedAt) => {
    window.routeRefreshContract.startSave();
    window.calendarContract.emit('clients', { id: 'client-1', updated_at: updatedAt });
  }, stamp);
  await page.clock.runFor(500);
  expect(await navigation()).toEqual(['refresh']);
  await page.evaluate(
    (updatedAt) =>
      window.routeRefreshContract.finishSave({ success: true, client: { id: 'client-1', updatedAt } }),
    stamp,
  );
  await page.clock.runFor(1_100);
  expect(await navigation()).toEqual(['refresh']);

  // Another writer's change still refreshes the route.
  await page.evaluate(() =>
    window.calendarContract.emit('clients', {
      id: 'client-2',
      updated_at: '2026-09-08T10:00:02.000001+00:00',
    }),
  );
  await page.clock.runFor(151);
  expect(await navigation()).toEqual(['refresh', 'refresh']);
  await page.evaluate(() => window.routeRefreshContract.complete(1, 'zweiter Stand'));
  await expect(page.getByLabel('Serverstand')).toHaveText('zweiter Stand');

  // A task that never settles, such as one that leaves the page, holds another writer's change for the bound only.
  await page.evaluate(() => {
    window.routeRefreshContract.startSave();
    window.calendarContract.emit('clients', {
      id: 'client-3',
      updated_at: '2026-09-08T10:00:03.000001+00:00',
    });
  });
  await page.clock.runFor(1_000 + 151);
  expect(await navigation()).toEqual(['refresh', 'refresh', 'refresh']);
});

test('a colleague’s change late in a long own save refreshes once the save’s hold ends, within the live target', async ({
  page,
}) => {
  assertWorkspaceTestLock();
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'route-refresh';
  });
  await loadContractBundle(page);
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  await page.evaluate(() => window.routeRefreshContract.complete(0, 'erster Stand'));
  await expect(page.getByLabel('Serverstand')).toHaveText('erster Stand');
  const navigation = () => page.evaluate(() => window.uiContractServices.navigation);
  expect(await navigation()).toEqual(['refresh']);

  // This tab's save runs past the one-second hold; the colleague's change arrives 900 ms into it.
  await page.evaluate(() => window.routeRefreshContract.startSave());
  await page.clock.runFor(900);
  await page.evaluate(() =>
    window.calendarContract.emit('clients', {
      id: 'client-colleague',
      updated_at: '2026-09-08T10:00:01.900001+00:00',
    }),
  );
  // The hold ends one second after the save started, 100 ms after the change; the refresh follows
  // its 150 ms debounce, so the change shows within the two-second live target.
  await page.clock.runFor(100 + 151);
  expect(await navigation()).toEqual(['refresh', 'refresh']);
  await page.evaluate(() => window.routeRefreshContract.complete(1, 'Stand der Kollegin'));
  await expect(page.getByLabel('Serverstand')).toHaveText('Stand der Kollegin');
  await page.evaluate(() => window.routeRefreshContract.finishSave({ success: true }));
});

test('a no-event deadline waits for the dialog to close and catches up exactly once', async ({ page }) => {
  assertWorkspaceTestLock();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'route-refresh';
  });
  await loadContractBundle(page);
  await expect(page.getByLabel('Serverstand')).toHaveText('vorher');
  await page.getByRole('button', { name: 'Dialog öffnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Aktualisierung zurückhalten' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Frist erreicht' }).click();
  await dialog.getByRole('button', { name: 'Frist erreicht' }).click();
  expect(errors).toEqual([]);
  await page.clock.runFor(1_100);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-live-read-held'))).toBe(
    'true',
  );
  await dialog.getByRole('button', { name: 'Dialog schließen' }).click();
  await expect(dialog).toHaveCount(0);
  await page.clock.runFor(151);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
  await page.evaluate(() => window.routeRefreshContract.complete(0, 'nach der Frist'));
  await expect(page.getByLabel('Serverstand')).toHaveText('nach der Frist');
  await page.clock.runFor(1_100);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-live-read-held'))).toBeNull();
  expect(errors).toEqual([]);
});

test('the office’s job page refreshes for its own customer, site or contact, never for another job’s', async ({
  page,
}) => {
  assertWorkspaceTestLock();
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'office-job-refresh';
  });
  await loadContractBundle(page);
  await expect(page.getByRole('heading', { name: 'Auftrag im Büro' })).toBeVisible();
  const refreshes = () => page.evaluate(() => window.uiContractServices.navigation.length);
  const relations = [
    { table: 'clients', own: 'client-1' },
    { table: 'client_sites', own: 'site-1' },
    { table: 'client_contacts', own: 'contact-1' },
  ] as const;

  for (const { table } of relations) {
    await page.evaluate((name) => window.calendarContract.emit(name, { id: 'another-row' }), table);
  }
  await page.clock.runFor(1_100);
  expect(await refreshes(), 'another job’s customer, site and contact').toBe(0);

  for (const [index, { table, own }] of relations.entries()) {
    await page.evaluate(({ name, id }) => window.calendarContract.emit(name, { id }), {
      name: table,
      id: own,
    });
    await page.clock.runFor(1_100);
    expect(await refreshes(), `this job’s row in ${table}`).toBe(index + 1);
  }
});

// At 1,650 ms the response wins the tie with the debounce. Register it before
// the hold ends at 1,500 ms and starts the scheduler's timer.
async function answerAtFlush(page: Page) {
  await page.evaluate(() => {
    const answer = window.uiContractWrites.answer;
    if (!answer) throw new Error('No write is held open.');
    setTimeout(() => answer(null), 1_150);
  });
  await page.clock.runFor(1_150);
  expect(await page.evaluate(() => window.uiContractWrites.answer === null)).toBe(true);
}

// A tick's answer holds its saved row and no page (tick-without-page.spec.ts); a material plan's answer
// renders the job. Neither may be followed by a read of the page.
for (const save of ['checklist tick', 'material plan'] as const) {
  test(`a slow ${save} is followed by no read of the job page`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
    await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
    await openContractFixture(page, 'office-job-refresh', { heading: 'Auftrag im Büro' });
    if (save === 'checklist tick') {
      await page.getByRole('checkbox', { name: 'Absperrventil prüfen' }).click();
      await expectHeldWrite(page, 'toggleJobInstructionItemCompletion');
    } else {
      await page.getByRole('button', { name: 'Material planen', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Material planen' });
      await dialog.getByRole('button', { name: /^Kupferrohr 15 mm/ }).click();
      await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
      await expectHeldWrite(page, 'create-job-material-line');
      await expect(dialog).toHaveCount(0);
    }
    await page.clock.runFor(500);
    await page.evaluate((kind) => {
      if (kind === 'checklist tick') {
        window.calendarContract.emit('job_instruction_items', {
          id: 'item-1',
          updated_at: '2026-10-04T08:00:00.000Z',
        });
      } else {
        window.calendarContract.emit(
          'job_material_lines',
          {
            id: 'contract-line-1',
            job_id: 'contract-job',
            item_id: 'contract-item',
            updated_at: '2026-10-04T08:00:00.000Z',
          },
          undefined,
          'INSERT',
        );
      }
    }, save);
    await answerAtFlush(page);
    await page.clock.runFor(1_200);
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
    // Positive control: this view really does refresh for another writer on the row.
    await page.evaluate((kind) => {
      const tick = kind === 'checklist tick';
      window.calendarContract.emit(tick ? 'job_instruction_items' : 'job_material_lines', {
        id: tick ? 'item-1' : 'contract-line-1',
        updated_at: '2026-10-04T08:00:00.000001Z',
      });
    }, save);
    await page.clock.runFor(151);
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
  });
}

test('a hung tick leaves another job free and releases its own step at the event bound', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  await openContractFixture(page, 'office-job-refresh', { heading: 'Auftrag im Büro' });
  await page.getByRole('checkbox', { name: 'Absperrventil prüfen' }).click();
  await expectHeldWrite(page, 'toggleJobInstructionItemCompletion');
  await page.clock.runFor(900);
  await page.evaluate(() => {
    window.calendarContract.emit('jobs', { id: 'other-job', updated_at: '2026-10-04T08:00:01Z' });
    window.calendarContract.emit('job_instruction_items', {
      id: 'item-1',
      updated_at: '2026-10-04T08:00:02Z',
    });
  });
  const reads = () => page.evaluate(() => window.uiContractServices.navigation);
  // A tick holds nothing but its own row, so the other job waits for the shared debounce only.
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await reads()).toEqual(['refresh']);
  // One second from the same item's event, then the same debounce.
  await page.clock.runFor(1_000);
  expect(await reads()).toEqual(['refresh', 'refresh']);
  await page.clock.runFor(1_000);
  expect(await reads()).toEqual(['refresh', 'refresh']);
});

async function startJob(page: Page) {
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  await openContractFixture(page, 'office-job-transition', { heading: 'Auftrag im Büro' });
  await page.getByRole('button', { name: 'Ausführung starten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ausführung starten' });
  await dialog.getByRole('button', { name: 'Änderung speichern' }).click();
  await expectHeldWrite(page, 'transitionWorkExecution');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status', { name: 'Arbeitsstand wird gespeichert' })).toBeVisible();
  await page.clock.runFor(500);
  await page.evaluate(() => {
    window.calendarContract.emit('jobs', {
      id: 'contract-job',
      updated_at: '2026-10-04 10:00:00.123456+02',
    });
  });
  return () =>
    page.evaluate(() =>
      window.uiContractServices.navigation.filter((entry) => entry !== 'read-work-lifecycle'),
    );
}

test('starting a job reads the page once even when the answer settles before the route commits', async ({
  page,
}) => {
  const renders = await startJob(page);
  await answerAtFlush(page);
  expect(await renders()).toEqual(['action-render']);
  await expect(page.getByRole('alert')).toContainText('Arbeitsstand wurde aktualisiert.');
  const status = page.getByRole('status', { name: 'Auftragsstatus' });
  await expect(status).toHaveText(WORK_EXECUTION_LABELS.not_started);
  await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
  await expect(status).toHaveText(WORK_EXECUTION_LABELS.in_progress);
  await page.clock.runFor(1_200);
  expect(await renders()).toEqual(['action-render']);
  // Another transaction can start earlier and commit later.
  await page.evaluate(() =>
    window.calendarContract.emit('jobs', {
      id: 'contract-job',
      updated_at: '2026-10-04T08:00:00.123455Z',
    }),
  );
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await renders()).toEqual(['action-render', 'refresh']);
});

test('a hung status save leaves another job free and releases this job within the live target', async ({
  page,
}) => {
  const renders = await startJob(page);
  await page.evaluate(() =>
    window.calendarContract.emit('jobs', {
      id: 'another-job',
      updated_at: '2026-10-04T08:00:00.123456Z',
    }),
  );
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await renders()).toEqual(['refresh']);
  await page.clock.runFor(1_000);
  expect(await renders()).toEqual(['refresh', 'refresh']);
});

test('a version conflict releases the other session’s job change immediately', async ({ page }) => {
  const renders = await startJob(page);
  await page.evaluate(() => {
    const { snapshot } = window.uiContractLifecycle;
    window.uiContractLifecycle.snapshot = { ...snapshot, executionState: 'in_progress', executionVersion: 1 };
  });
  await answerHeldWrite(page, null);
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await renders()).toEqual(['refresh']);
  await expect(page.getByRole('status', { name: 'Auftragsstatus' })).toHaveText(
    WORK_EXECUTION_LABELS.in_progress,
  );
});

test('a refused status save still refreshes the job for a concurrent edit', async ({ page }) => {
  const renders = await startJob(page);
  await page.clock.runFor(1_100);
  await answerHeldWrite(page, 'work_transition_not_authorized');
  await expect(page.getByRole('alert')).toContainText('keine Berechtigung');
  await page.clock.runFor(50);
  expect(await renders()).toEqual(['refresh']);
});

for (const other of ['another stamp on the same row', 'another job', 'a reconnect'] as const) {
  test(`a late status answer cannot cancel the refresh for ${other}`, async ({ page }) => {
    const renders = await startJob(page);
    // The same row shares the hold. Other events go straight to the scheduler.
    const before = other === 'another stamp on the same row' ? 0 : 999;
    await page.clock.runFor(before);
    await page.evaluate((change) => {
      if (change === 'a reconnect') {
        window.calendarContract.status('CHANNEL_ERROR');
        window.calendarContract.status('SUBSCRIBED');
        window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' });
      } else {
        window.calendarContract.emit('jobs', {
          id: change === 'another job' ? 'other-job' : 'contract-job',
          updated_at: '2026-10-04T08:00:00.123455Z',
        });
      }
    }, other);
    await page.clock.runFor(1_100 - before);
    await answerHeldWrite(page, null);
    await page.clock.runFor(50);
    expect(await renders()).toEqual(['action-render', 'refresh']);
  });
}
