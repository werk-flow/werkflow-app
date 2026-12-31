import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle } from './open-fixture';

async function readCount(page: Page, count: number): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(count);
}
async function resolveRead(page: Page, index: number, label: string, success = true): Promise<void> {
  await page.evaluate(
    ({ index, label, success }) => window.calendarContract.resolveRead(index, label, success),
    { index, label, success },
  );
}
test.beforeEach(async ({ page }) => {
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
    window.uiContractFixture = 'calendar';
  });
  await loadContractBundle(page);
  await readCount(page, 1);
});

test('one organization binding ignores changes to tables outside the view', async ({ page }) => {
  await resolveRead(page, 0, 'vorher');
  expect(await page.evaluate(() => window.calendarContract.bindings())).toEqual([
    { schema: 'public', table: '*', event: '*', filter: 'organization_id=eq.org-a' },
  ]);
  await page.evaluate(() => {
    window.calendarContract.emit('offer_text_blocks');
    window.calendarContract.emit('jobs', { id: 'foreign', organization_id: 'org-b' });
  });
  await page.clock.runFor(1_100);
  await readCount(page, 1);
});

test.describe('calendar reads after a clock change', () => {
  const counts = (page: Page) =>
    page.evaluate(() => ({
      board: window.calendarContract.boardSignals.length,
      queues: window.calendarContract.parkedReads,
    }));

  async function clockChange(page: Page) {
    await page.evaluate(() => {
      window.calendarContract.emit('time_sessions');
      window.calendarContract.emit('time_segments');
    });
    await page.clock.runFor(151);
  }

  async function finish(page: Page, index: number) {
    await readCount(page, index + 1);
    await resolveRead(page, index, `Stand ${index}`);
    await expect(page.getByLabel('Daten')).toHaveText(`Stand ${index}`);
  }

  async function loadPlanning(page: Page) {
    await finish(page, 0);
    // This fixture loads the queues on refresh. Start with one complete planning answer.
    await page.getByRole('button', { name: 'Aktualisieren' }).click();
    await finish(page, 1);
    await expect(page.getByRole('button', { name: 'Aktualisieren' })).toBeEnabled();
    expect(await counts(page)).toEqual({ board: 2, queues: 1 });
  }

  test('a clock change cannot replace a running full refresh with a window alone', async ({ page }) => {
    await loadPlanning(page);
    await page.getByRole('button', { name: 'Aktualisieren' }).click();
    await readCount(page, 3);
    await clockChange(page);
    await finish(page, 3);
    await resolveRead(page, 2, 'überholt');
    await expect(page.getByLabel('Daten')).toHaveText('Stand 3');
    expect(await counts(page)).toEqual({ board: 4, queues: 3 });
  });

  test('a failed board must recover before a clock change can skip it', async ({ page }) => {
    await loadPlanning(page);
    await page.evaluate(() => {
      window.calendarContract.failBoard = true;
      window.calendarContract.emit('planning_occurrences');
    });
    await page.clock.runFor(151);
    await resolveRead(page, 2, 'fehlgeschlagen');
    await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('1');
    await expect(page.getByLabel('Daten')).toHaveText('Stand 1');
    await page.evaluate(() => {
      window.calendarContract.failBoard = false;
    });
    await clockChange(page);
    await finish(page, 3);
    await expect(page.getByLabel('Zustand')).toHaveText('ready');
    expect(await counts(page)).toEqual({ board: 4, queues: 3 });
    await clockChange(page);
    await finish(page, 4);
    expect(await counts(page)).toEqual({ board: 4, queues: 3 });
  });

  test('time rows alone refresh the window and keep the planning answers', async ({ page }) => {
    await loadPlanning(page);
    await clockChange(page);
    await finish(page, 2);
    await expect(page.getByLabel('Zustand')).toHaveText('ready');
    expect(await counts(page)).toEqual({ board: 2, queues: 1 });
  });

  test('a moved visit in the same batch refreshes the board and both lists', async ({ page }) => {
    await loadPlanning(page);
    await page.evaluate(() =>
      window.calendarContract.emit('planning_occurrences', { id: 'visit', version: 2 }),
    );
    await clockChange(page);
    await finish(page, 2);
    expect(await counts(page)).toEqual({ board: 3, queues: 2 });
  });

  test('reconnecting with a time event still covers the entire gap', async ({ page }) => {
    await loadPlanning(page);
    await page.evaluate(() => {
      window.calendarContract.status('CHANNEL_ERROR');
      window.calendarContract.status('SUBSCRIBED');
      window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' });
    });
    await clockChange(page);
    await finish(page, 2);
    expect(await counts(page)).toEqual({ board: 3, queues: 2 });
  });

  test('a time event held while typing catches up with every planning answer', async ({ page }) => {
    await loadPlanning(page);
    await page.getByLabel('Notiz').fill('Reparatur');
    await clockChange(page);
    await readCount(page, 2);
    await page.getByLabel('Notiz').blur();
    await page.clock.runFor(151);
    await finish(page, 2);
    expect(await counts(page)).toEqual({ board: 3, queues: 2 });
  });

  test('a manual refresh cannot reuse a running window-only read as a full answer', async ({ page }) => {
    await loadPlanning(page);
    await clockChange(page);
    await readCount(page, 3);
    await page.getByRole('button', { name: 'Aktualisieren' }).click();
    await resolveRead(page, 2, 'überholt');
    await finish(page, 3);
    expect(await counts(page)).toEqual({ board: 3, queues: 3 });
  });

  test('a clock change repairs the undated list even when the parked list succeeded', async ({ page }) => {
    await loadPlanning(page);
    await page.evaluate(() => {
      window.calendarContract.failUndated = true;
    });
    await page.getByRole('button', { name: 'Aktualisieren' }).click();
    await finish(page, 2);
    await expect(page.getByLabel('Geparkt')).toHaveText('Geparkt');
    await page.evaluate(() => {
      window.calendarContract.failUndated = false;
    });
    await clockChange(page);
    await finish(page, 3);
    await expect(page.getByLabel('Geparkt')).toHaveText('');
    expect(await counts(page)).toEqual({ board: 3, queues: 3 });
    await clockChange(page);
    await finish(page, 4);
    expect(await counts(page)).toEqual({ board: 3, queues: 3 });
  });

  async function clockChangeDuringFirstQueueRead(page: Page) {
    await finish(page, 0);
    await page.evaluate(() => {
      window.calendarContract.holdParked = true;
    });
    await page.getByRole('button', { name: 'Aktualisieren' }).click();
    await finish(page, 1);
    await expect.poll(() => page.evaluate(() => window.calendarContract.parkedReads)).toBe(1);
    await clockChange(page);
    await finish(page, 2);
  }

  test('a clock change lets the first running queue read land', async ({ page }) => {
    await clockChangeDuringFirstQueueRead(page);
    await page.evaluate(() => window.calendarContract.resolveParked('Heizung warten'));
    await expect(page.getByLabel('Geparkt')).toHaveText('Heizung warten');
    expect(await page.evaluate(() => window.calendarContract.parkedReads)).toBe(1);
  });

  test('a moved visit after a save never waits for the obsolete queue request', async ({ page }) => {
    await clockChangeDuringFirstQueueRead(page);
    await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
    // Only the settlement and later reads can answer. The first request never returns.
    await page.evaluate(() => {
      window.calendarContract.holdParked = false;
    });
    await page.getByRole('button', { name: 'Speichern beenden', exact: true }).click();
    await page.clock.runFor(151);
    await finish(page, 3);
    expect(await counts(page)).toEqual({ board: 3, queues: 2 });
    await page.evaluate(() => window.calendarContract.emit('planning_occurrences'));
    await page.clock.runFor(151);
    await finish(page, 4);
    expect(await counts(page)).toEqual({ board: 4, queues: 3 });
  });

  test('a queue failure after a clock change is repaired by the next clock change', async ({ page }) => {
    await clockChangeDuringFirstQueueRead(page);
    await page.evaluate(() => {
      window.calendarContract.rejectParked = true;
      window.calendarContract.resolveParked('fehlgeschlagen');
    });
    await expect(page.getByRole('button', { name: 'Aktualisieren' })).toBeEnabled();
    await expect(page.getByLabel('Geparkt')).toHaveText('');
    await page.evaluate(() => {
      window.calendarContract.rejectParked = false;
    });
    await clockChange(page);
    await finish(page, 3);
    expect(await counts(page)).toEqual({ board: 2, queues: 2 });
    await page.evaluate(() => window.calendarContract.resolveParked('Kessel prüfen'));
    await expect(page.getByLabel('Geparkt')).toHaveText('Kessel prüfen');
  });

  test('a time-only result held while typing requires a full catch-up', async ({ page }) => {
    await loadPlanning(page);
    await clockChange(page);
    await page.getByLabel('Notiz').fill('Reparatur');
    await resolveRead(page, 2, 'unterwegs');
    await expect
      .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-live-read-held')))
      .toBe('true');
    await page.getByLabel('Notiz').blur();
    await page.clock.runFor(151);
    await finish(page, 3);
    expect(await counts(page)).toEqual({ board: 3, queues: 2 });
  });
});

test('ordinary events share one feature debounce across tables', async ({ page }) => {
  await resolveRead(page, 0, 'vorher');
  await expect(page.getByLabel('Daten')).toHaveText('vorher');
  await page.evaluate(() => {
    window.calendarContract.emit('jobs');
    window.calendarContract.emit('jobs');
    window.calendarContract.emit('planning_occurrences');
  });
  await page.clock.runFor(149);
  await readCount(page, 1);
  await page.clock.runFor(2);
  await readCount(page, 2);
  await resolveRead(page, 1, 'aktuell');
  await expect(page.getByLabel('Daten')).toHaveText('aktuell');
  await page.clock.runFor(1_000);
  await readCount(page, 2);
});

// realtime-and-caching.md, "Feedback and stability": another person's change never moves what
// the user types. The live view holds its event read while the user types and reads once after.
test('a colleague’s change waits while the user types and is read once the field loses focus', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  await page.getByLabel('Notiz').fill('Rohrbruch im Keller');
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await page.clock.runFor(1_100);
  await readCount(page, 1);
  await expect(page.getByLabel('Daten')).toHaveText('vorher');
  await page.getByLabel('Notiz').blur();
  await page.clock.runFor(151);
  await readCount(page, 2);
  await resolveRead(page, 1, 'aktuell');
  await expect(page.getByLabel('Daten')).toHaveText('aktuell');
});

test('a colleague’s change read before the user typed lands only once the field loses focus', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await page.clock.runFor(151);
  await readCount(page, 2);
  await page.getByLabel('Notiz').fill('Rohrbruch im Keller');
  await resolveRead(page, 1, 'unterwegs');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-live-read-held')))
    .toBe('true');
  await expect(page.getByLabel('Daten')).toHaveText('vorher');
  await page.getByLabel('Notiz').blur();
  await page.clock.runFor(151);
  await readCount(page, 3);
  await resolveRead(page, 2, 'aktuell');
  await expect(page.getByLabel('Daten')).toHaveText('aktuell');
});

test('a colleague’s parked job read before the user typed lands only once the field loses focus', async ({
  page,
}) => {
  const parkedReads = (): Promise<number> => page.evaluate(() => window.calendarContract.parkedReads);
  const resolveParked = (label: string): Promise<void> =>
    page.evaluate((label) => window.calendarContract.resolveParked(label), label);
  await page.evaluate(() => {
    window.calendarContract.holdParked = true;
  });
  await resolveRead(page, 0, 'vorher');
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await page.clock.runFor(151);
  await readCount(page, 2);
  await resolveRead(page, 1, 'aktuell');
  await expect.poll(parkedReads).toBe(1);
  await page.getByLabel('Notiz').fill('Rohrbruch im Keller');
  await resolveParked('geparkt-unterwegs');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-live-read-held')))
    .toBe('true');
  await expect(page.getByLabel('Geparkt')).toHaveText('');
  await page.getByLabel('Notiz').blur();
  await page.clock.runFor(151);
  await readCount(page, 3);
  await resolveRead(page, 2, 'aktuell');
  await expect.poll(parkedReads).toBe(2);
  await resolveParked('geparkt-aktuell');
  await expect(page.getByLabel('Geparkt')).toHaveText('geparkt-aktuell');
});

test('a colleague’s Parkplatz note read before the user typed lands only once the field loses focus', async ({
  page,
}) => {
  const contextReads = (): Promise<number> => page.evaluate(() => window.calendarContract.contextReads);
  await expect.poll(contextReads).toBe(1);
  await page.evaluate(() => {
    window.calendarContract.holdContexts = true;
  });
  await page.evaluate(() =>
    window.calendarContract.emit('work_blockers', { id: 'blocker-geparkt', kind: 'parking' }),
  );
  await page.clock.runFor(151);
  await expect.poll(contextReads).toBe(2);
  await page.getByLabel('Notiz').fill('Rohrbruch im Keller');
  await page.evaluate(() => window.calendarContract.resolveContexts('Material fehlt noch'));
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-live-read-held')))
    .toBe('true');
  await expect(page.getByLabel('Parkplatz')).toHaveText('');
  await page.getByLabel('Notiz').blur();
  await page.clock.runFor(151);
  await expect.poll(contextReads).toBe(3);
  await page.evaluate(() => window.calendarContract.resolveContexts('Material ist da'));
  await expect(page.getByLabel('Parkplatz')).toHaveText('Material ist da');
});

test('a focused field nobody typed in holds no live change', async ({ page }) => {
  await resolveRead(page, 0, 'vorher');
  await page.getByLabel('Notiz').focus();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await page.clock.runFor(151);
  await readCount(page, 2);
});

test('a search typed into a list’s search field holds no live change while it keeps the focus', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  const search = page.getByLabel('Liste durchsuchen');
  await search.fill('Rohrbruch');
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await page.clock.runFor(151);
  await readCount(page, 2);
  await resolveRead(page, 1, 'aktuell');
  await expect(page.getByLabel('Daten')).toHaveText('aktuell');
  await expect(search).toBeFocused();
});

test('reconnect recovers a write made after an earlier read inside the disconnected gap', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  await expect(page.getByLabel('Daten')).toHaveText('vorher');
  await page.evaluate(() => window.calendarContract.status('CHANNEL_ERROR'));
  await page.getByRole('button', { name: 'Aktualisieren' }).click();
  await readCount(page, 2);
  await resolveRead(page, 1, 'während der Lücke');
  await expect(page.getByLabel('Daten')).toHaveText('während der Lücke');
  // The server changes after that snapshot; no event is delivered in the gap.
  await page.evaluate(() => window.calendarContract.status('SUBSCRIBED'));
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  await readCount(page, 3);
  await resolveRead(page, 2, 'nach der Lücke');
  await expect(page.getByLabel('Daten')).toHaveText('nach der Lücke');
});

test('reconnect does not treat a failed read as coverage of missed updates', async ({ page }) => {
  await resolveRead(page, 0, '', false);
  await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('1');
  await page.evaluate(() => window.calendarContract.status('CHANNEL_ERROR'));
  await page.getByRole('button', { name: 'Aktualisieren' }).click();
  await readCount(page, 2);
  await resolveRead(page, 1, '', false);
  await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('2');
  await page.evaluate(() => window.calendarContract.status('SUBSCRIBED'));
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  await readCount(page, 3);
  await resolveRead(page, 2, 'wiederhergestellt');
  await expect(page.getByLabel('Daten')).toHaveText('wiederhergestellt');
});

test('a reconnect supersedes a held read that started before the channel recovered', async ({ page }) => {
  await page.evaluate(() => window.calendarContract.status('CHANNEL_ERROR'));
  await page.evaluate(() => window.calendarContract.status('SUBSCRIBED'));
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  await readCount(page, 2);
  await resolveRead(page, 1, 'nach Wiederverbindung');
  await resolveRead(page, 0, 'vor Wiederverbindung');
  await expect(page.getByLabel('Daten')).toHaveText('nach Wiederverbindung');
});

// Decision D5: a focus or visibility return re-reads only after a real absence.
async function goAway(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('blur'));
  });
}
async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
}

test('a short absence triggers no catch-up, a long one exactly one, and a reconnect still catches up at once', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  await page.evaluate(() => window.calendarContract.status('SUBSCRIBED'));
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  await readCount(page, 2);
  await resolveRead(page, 1, 'bereit');

  await goAway(page);
  await page.clock.runFor(5_000);
  await comeBack(page);
  await page.clock.runFor(1_200);
  await readCount(page, 2);

  // A focus event without a preceding absence is not a return either.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.clock.runFor(1_200);
  await readCount(page, 2);

  await goAway(page);
  await page.clock.runFor(40_000);
  await comeBack(page);
  await page.clock.runFor(151);
  await readCount(page, 3);
  await resolveRead(page, 2, 'nach Rückkehr');
  await expect(page.getByLabel('Daten')).toHaveText('nach Rückkehr');

  // The reconnect catch-up does not wait for any absence.
  await page.evaluate(() => window.calendarContract.status('CHANNEL_ERROR'));
  await page.evaluate(() => window.calendarContract.status('SUBSCRIBED'));
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  await readCount(page, 4);
});

test('database readiness recovers changes after channel join for route and calendar readers', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  await page.evaluate(() => window.calendarContract.status('SUBSCRIBED'));
  await page.clock.runFor(151);
  await readCount(page, 1);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  // This snapshot starts while replication is still unavailable. A later
  // write in the gap will have no ordinary event, even though the socket joined.
  await page.getByRole('button', { name: 'Aktualisieren', exact: true }).click();
  await readCount(page, 2);
  await page.evaluate(() => {
    window.calendarContract.system(null);
    window.calendarContract.system({ extension: 'presence', status: 'ok' });
  });
  await page.clock.runFor(151);
  await readCount(page, 2);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);

  await page.evaluate(() =>
    window.calendarContract.system({ extension: 'postgres_changes', status: 'error' }),
  );
  await page.clock.runFor(151);
  await readCount(page, 3);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);

  await page.evaluate(() => window.calendarContract.status('SUBSCRIBED'));
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
  await page.clock.runFor(151);
  // The readiness read joins the live read in flight and starts once that read answers, so it
  // still begins after the database is ready and sees the changes of the gap.
  await readCount(page, 3);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh', 'refresh']);
  await resolveRead(page, 2, 'veraltete Wiederherstellung');
  await readCount(page, 4);
  await resolveRead(page, 3, 'nach Datenbankbereitschaft');
  await resolveRead(page, 1, 'veraltete Antwort');
  await expect(page.getByLabel('Daten')).toHaveText('nach Datenbankbereitschaft');
});

test('removed organization channel cannot deliver queued row, deletion or readiness callbacks', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  const lateDelivery = await page.evaluateHandle(() => window.calendarContract.captureLateDelivery());
  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  await readCount(page, 2);
  await resolveRead(page, 1, 'andere Organisation');
  await lateDelivery.evaluate((deliver) => deliver());
  await page.clock.runFor(151);
  await readCount(page, 2);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  await expect(page.getByLabel('Daten')).toHaveText('andere Organisation');
  await lateDelivery.dispose();
});

test('held mutation queues range navigation and manual refresh until settlement', async ({ page }) => {
  await resolveRead(page, 0, 'vorher');
  await expect(page.getByLabel('Daten')).toHaveText('vorher');
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  await page.getByRole('button', { name: 'Aktualisieren' }).click();
  await page.evaluate(() => window.calendarContract.emit());
  await page.clock.runFor(400);
  await readCount(page, 1);
  await expect(page.getByLabel('Daten')).toHaveText('optimistisch');
  await page.getByRole('button', { name: 'Speichern beenden', exact: true }).click();
  await page.clock.runFor(151);
  // One read starts after both the save and queued invalidation; it covers both.
  await readCount(page, 2);
  await resolveRead(page, 1, 'bestätigt');
  await expect(page.getByLabel('Daten')).toHaveText('bestätigt');
  await expect(page.getByRole('button', { name: 'Aktualisieren' })).toBeEnabled();
});

test('a day mutation refreshes the retained week and returning to it needs no read', async ({ page }) => {
  await resolveRead(page, 0, 'vorher');
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  await readCount(page, 2);
  const weekInput = await page.evaluate(() => window.calendarContract.reads[1]);
  await resolveRead(page, 1, 'Woche geladen');
  await expect(page.getByLabel('Daten')).toHaveText('Woche geladen');
  await page.getByRole('button', { name: 'Tag', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  await expect(page.getByLabel('Daten')).toHaveText('optimistisch');
  await page.getByRole('button', { name: 'Speichern beenden', exact: true }).click();
  await page.clock.runFor(151);
  await readCount(page, 3);
  expect(await page.evaluate(() => window.calendarContract.reads[2])).toEqual(weekInput);
  await resolveRead(page, 2, 'Woche aktualisiert');
  await expect(page.getByLabel('Daten')).toHaveText('Woche aktualisiert');
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  await expect(page.getByLabel('Zustand')).toHaveText('ready');
  await page.clock.runFor(1_000);
  await readCount(page, 3);
  // A date outside the retained window requests only its own range.
  await page.getByRole('button', { name: 'Anderer Tag', exact: true }).click();
  await readCount(page, 4);
  const outsideInput = await page.evaluate(() => window.calendarContract.reads[3]);
  expect(outsideInput?.fromDate).toBe('2026-09-21');
  expect(outsideInput?.toDate).toBe('2026-09-22');
  await resolveRead(page, 3, 'Anderer Tag geladen');
  await expect(page.getByLabel('Daten')).toHaveText('Anderer Tag geladen');
});

test('partial initial week coverage cannot widen the authoritative day read', async ({ page }) => {
  const dayInput = await page.evaluate(() => window.calendarContract.reads[0]);
  await page.getByRole('button', { name: 'Teilweise geladene Woche' }).click();
  await readCount(page, 2);
  expect(await page.evaluate(() => window.calendarContract.reads[1])).toEqual(dayInput);
  await resolveRead(page, 1, 'vollständig geladener Tag');
  await expect(page.getByLabel('Daten')).toHaveText('vollständig geladener Tag');
  await resolveRead(page, 0, 'verworfener Leser');
  await expect(page.getByLabel('Daten')).toHaveText('vollständig geladener Tag');
});

test('scope switch cancels old mutation timer and rejects the old response', async ({ page }) => {
  await resolveRead(page, 0, 'Organisation A');
  await expect(page.getByLabel('Daten')).toHaveText('Organisation A');
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern beenden', exact: true }).click();
  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  await readCount(page, 2);
  await expect(page.getByLabel('Daten')).toHaveText('');
  await resolveRead(page, 1, 'Organisation B');
  await page.clock.runFor(400);
  await readCount(page, 2);
  await expect(page.getByLabel('Daten')).toHaveText('Organisation B');
  expect(await page.evaluate(() => window.calendarContract.reads.map((read) => read.organizationId))).toEqual(
    ['org-a', 'org-b'],
  );
});

test('rapid range changes reject a held obsolete response instead of replacing the latest window', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  await readCount(page, 2);
  await page.getByRole('button', { name: 'Tag', exact: true }).click();
  // A pending week covers this day; it may complete once without an extra read.
  expect(
    await page.evaluate(() => ({
      window: window.calendarContract.windowSignals.map((signal) => signal?.aborted),
      board: window.calendarContract.boardSignals.map((signal) => signal?.aborted),
      paired: window.calendarContract.windowSignals.every(
        (signal, index) => signal === window.calendarContract.boardSignals[index],
      ),
    })),
  ).toEqual({ window: [true, false], board: [true, false], paired: true });
  await resolveRead(page, 1, 'aktuelles Fenster');
  await expect(page.getByLabel('Daten')).toHaveText('aktuelles Fenster');
  await resolveRead(page, 0, 'veraltetes Fenster');
  await expect(page.getByLabel('Daten')).toHaveText('aktuelles Fenster');
});

test('returning to a covered window before another window lands cancels that read and reads nothing again', async ({
  page,
}) => {
  await resolveRead(page, 0, 'Tag geladen');
  await expect(page.getByLabel('Zustand')).toHaveText('ready');
  await page.getByRole('button', { name: 'Anderer Tag', exact: true }).click();
  await readCount(page, 2);
  await page.getByRole('button', { name: 'Tag', exact: true }).click();
  await expect(page.getByLabel('Zustand')).toHaveText('ready');
  expect(await page.evaluate(() => window.calendarContract.windowSignals[1]?.aborted)).toBe(true);
  expect(await page.evaluate(() => window.calendarContract.boardSignals[1]?.aborted)).toBe(true);
  // The cancelled response can neither replace the covered day nor force a second read of it.
  await resolveRead(page, 1, 'anderer Tag');
  await page.clock.runFor(1_000);
  await readCount(page, 2);
  await expect(page.getByLabel('Daten')).toHaveText('Tag geladen');
  await expect(page.getByLabel('Zustand')).toHaveText('ready');
  await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('0');
});

test('a Realtime catch-up cancelled by returning to a covered window still reads that window once', async ({
  page,
}) => {
  await resolveRead(page, 0, 'Tag geladen');
  await page.getByRole('button', { name: 'Anderer Tag', exact: true }).click();
  await readCount(page, 2);
  // The catch-up for this event starts after it and supersedes the held navigation read.
  await page.evaluate(() => window.calendarContract.emit());
  await page.clock.runFor(151);
  await readCount(page, 3);
  await page.getByRole('button', { name: 'Tag', exact: true }).click();
  // The covered day predates the event, so exactly one read of that day replaces the catch-up.
  await readCount(page, 4);
  expect(await page.evaluate(() => window.calendarContract.windowSignals[2]?.aborted)).toBe(true);
  expect(await page.evaluate(() => window.calendarContract.reads[3])).toEqual(
    await page.evaluate(() => window.calendarContract.reads[0]),
  );
  await expect(page.getByLabel('Daten')).toHaveText('Tag geladen');
  await resolveRead(page, 2, 'anderer Tag');
  await resolveRead(page, 3, 'Tag nach Ereignis');
  await expect(page.getByLabel('Daten')).toHaveText('Tag nach Ereignis');
  await page.clock.runFor(1_000);
  await readCount(page, 4);
  await expect(page.getByLabel('Zustand')).toHaveText('ready');
  await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('0');
});

test("old-organization held read cannot replace the new organization's completed read", async ({ page }) => {
  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  await readCount(page, 2);
  expect(
    await page.evaluate(() => window.calendarContract.windowSignals.map((signal) => signal?.aborted)),
  ).toEqual([true, false]);
  expect(
    await page.evaluate(() => window.calendarContract.boardSignals.map((signal) => signal?.aborted)),
  ).toEqual([true, false]);
  await resolveRead(page, 1, 'Organisation B');
  await expect(page.getByLabel('Daten')).toHaveText('Organisation B');
  await resolveRead(page, 0, 'Organisation A verspätet');
  await expect(page.getByLabel('Daten')).toHaveText('Organisation B');
});

test('an obsolete abort stays quiet while a current read failure remains visible', async ({ page }) => {
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  await readCount(page, 2);
  await resolveRead(page, 0, '', false);
  await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('0');
  await resolveRead(page, 1, 'Woche geladen');
  await expect(page.getByLabel('Daten')).toHaveText('Woche geladen');
  await page.getByRole('button', { name: 'Aktualisieren', exact: true }).click();
  await readCount(page, 3);
  await resolveRead(page, 2, '', false);
  await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('1');
  await expect(page.getByLabel('Daten')).toHaveText('Woche geladen');
});

test('starting a mutation cancels its obsolete read without losing the optimistic or confirmed result', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  expect(await page.evaluate(() => window.calendarContract.windowSignals[0]?.aborted)).toBe(true);
  expect(await page.evaluate(() => window.calendarContract.boardSignals[0]?.aborted)).toBe(true);
  await resolveRead(page, 0, '', false);
  await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('0');
  await expect(page.getByLabel('Daten')).toHaveText('optimistisch');
  await page.getByRole('button', { name: 'Speichern beenden', exact: true }).click();
  await page.clock.runFor(151);
  await readCount(page, 2);
  await resolveRead(page, 1, 'bestätigt');
  await expect(page.getByLabel('Daten')).toHaveText('bestätigt');
});

test('an operation releases only its own lease, including transport failure and duplicate completion', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  await page.getByRole('button', { name: 'Zweites Speichern starten', exact: true }).click();
  await page.getByRole('button', { name: 'Transportfehler auslösen' }).click();
  await expect(page.getByLabel('Transportfehler')).toHaveText('fehlgeschlagen');
  await page.getByRole('button', { name: 'Speichern beenden', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern beenden', exact: true }).click();
  await page.getByRole('button', { name: 'Aktualisieren', exact: true }).click();
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  await page.clock.runFor(400);
  await readCount(page, 1);
  await expect(page.getByLabel('Mutationen')).toHaveText('aktiv');
  await page.getByRole('button', { name: 'Zweites Speichern beenden', exact: true }).click();
  await page.clock.runFor(151);
  await readCount(page, 2);
  await resolveRead(page, 1, 'wiederhergestellt');
  await expect(page.getByLabel('Mutationen')).toHaveText('frei');
  await expect(page.getByLabel('Daten')).toHaveText('wiederhergestellt');
});

test('calendar visibility filters support keyboard and label activation without double toggles', async ({
  page,
}) => {
  const workingHours = page.getByRole('checkbox', { name: 'Arbeitszeiten', exact: true });
  const jobs = page.getByRole('checkbox', { name: 'Termine', exact: true });
  await expect(workingHours).not.toBeChecked();
  await expect(jobs).toBeChecked();
  await workingHours.focus();
  await page.keyboard.press('Space');
  await expect(workingHours).toBeChecked();
  await expect(jobs).toBeChecked();
  await page
    .getByRole('group', { name: 'Angezeigte Einträge' })
    .getByText('Arbeitszeiten', { exact: true })
    .click();
  await expect(workingHours).not.toBeChecked();
  await jobs.focus();
  await page.keyboard.press('Space');
  await expect(jobs).not.toBeChecked();
  await page
    .getByRole('group', { name: 'Angezeigte Einträge' })
    .getByText('Termine', { exact: true })
    .click();
  await expect(jobs).toBeChecked();
});

test('closure invalidation uses the range owner, keeps failed coverage stale and commits a recovered removal', async ({
  page,
}) => {
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Auftrag', true, 'Betriebsruhe'));
  await expect(page.getByLabel('Betriebsruhe', { exact: true })).toHaveText('Betriebsruhe');
  await page.evaluate(() => window.calendarContract.emit('organization_closure_days'));
  await page.clock.runFor(151);
  await readCount(page, 2);
  await resolveRead(page, 1, '', false);
  await expect(page.getByLabel('Fehler', { exact: true })).toHaveText('1');
  await expect(page.getByLabel('Betriebsruhe', { exact: true })).toHaveText('Betriebsruhe');
  await page.getByRole('button', { name: 'Aktualisieren', exact: true }).click();
  await readCount(page, 3);
  await resolveRead(page, 2, 'Auftrag');
  await expect(page.getByLabel('Betriebsruhe', { exact: true })).toBeEmpty();
  await expect(page.getByLabel('Zustand', { exact: true })).toHaveText('ready');
});

const SAVE_COMMIT = '2026-09-08T10:00:01.180Z';

test('a visit move’s own echo arriving during its settlement read starts no second read', async ({
  page,
}) => {
  await resolveRead(page, 0, 'vorher');
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  await page.getByRole('button', { name: 'Verschieben bestätigen', exact: true }).click();
  await page.clock.runFor(151);
  await readCount(page, 2);
  await page.evaluate((commit) => {
    // The save's transaction as lab.office.visit-move receives it: the occurrence it returned, the
    // deletion notice of the assignment it replaced, the new assignment and the job it projected onto.
    window.calendarContract.emit('planning_occurrences', { id: 'occ-1', version: 2 }, commit);
    window.calendarContract.emit(
      'realtime_deletions',
      {
        organization_id: 'org-a',
        table_name: 'planning_occurrence_assignments',
        row_id: '22222222-2222-4222-8222-222222222222',
      },
      commit,
    );
    window.calendarContract.emit(
      'planning_occurrence_assignments',
      { id: 'neu', occurrence_id: 'occ-1' },
      commit,
    );
    window.calendarContract.emit('jobs', { id: 'job-1' }, commit);
  }, SAVE_COMMIT);
  await page.clock.runFor(1_000);
  await readCount(page, 2);
  await resolveRead(page, 1, 'bestätigt');
  await expect(page.getByLabel('Daten')).toHaveText('bestätigt');
});

test('a visit move’s echo arriving before the save answered is read as before', async ({ page }) => {
  await resolveRead(page, 0, 'vorher');
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  await page.evaluate(
    (commit) => window.calendarContract.emit('planning_occurrences', { id: 'occ-1', version: 2 }, commit),
    SAVE_COMMIT,
  );
  await page.clock.runFor(400);
  await readCount(page, 1);
  await page.getByRole('button', { name: 'Verschieben bestätigen', exact: true }).click();
  await page.clock.runFor(151);
  // The echo the save never saw waits for the save; one read covers both.
  await readCount(page, 2);
  await resolveRead(page, 1, 'bestätigt');
  await page.clock.runFor(1_000);
  await readCount(page, 2);
});

test('a colleague’s earlier transaction arriving after the echo is still read', async ({ page }) => {
  await resolveRead(page, 0, 'vorher');
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  await page.getByRole('button', { name: 'Verschieben bestätigen', exact: true }).click();
  await page.clock.runFor(151);
  await readCount(page, 2);
  await page.evaluate((commit) => {
    window.calendarContract.emit('planning_occurrences', { id: 'occ-1', version: 2 }, commit);
    window.calendarContract.emit('jobs', { id: 'job-fremd' }, '2026-09-08T10:00:01.170Z');
  }, SAVE_COMMIT);
  await resolveRead(page, 1, 'bestätigt');
  await page.clock.runFor(151);
  await readCount(page, 3);
  await resolveRead(page, 2, 'mit Kollegen');
  await expect(page.getByLabel('Daten')).toHaveText('mit Kollegen');
});

test('a colleague’s move of another visit in the same millisecond is still read', async ({ page }) => {
  await resolveRead(page, 0, 'vorher');
  await page.getByRole('button', { name: 'Speichern starten', exact: true }).click();
  await page.getByRole('button', { name: 'Verschieben bestätigen', exact: true }).click();
  await page.clock.runFor(151);
  await readCount(page, 2);
  await page.evaluate((commit) => {
    window.calendarContract.emit('planning_occurrences', { id: 'occ-1', version: 2 }, commit);
    window.calendarContract.emit('planning_occurrences', { id: 'occ-fremd', version: 5 }, commit);
  }, SAVE_COMMIT);
  await resolveRead(page, 1, 'bestätigt');
  await page.clock.runFor(151);
  await readCount(page, 3);
  await resolveRead(page, 2, 'mit Kollegen');
  await expect(page.getByLabel('Daten')).toHaveText('mit Kollegen');
});
