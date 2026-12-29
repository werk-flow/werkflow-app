import { expect, test, type Page } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import type { LiveClockState } from '@/lib/time-tracking/types';
import { workTransitionActionLabel, type WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import { workLifecycleErrorMessage } from '@/components/auftraege/lifecycle/work-lifecycle-messages';
import { appFonts } from './app-fonts';
import { RUNNING_CLOCK_STATE } from './clock-state-fixture';
import { loadContractBundle } from './open-fixture';

declare global {
  interface Window {
    uiContractFieldTabs?: true | 'dispatch-error' | 'pending' | 'two-pending' | 'changed' | 'empty';
    markClockTransitioned: () => Promise<void>;
  }
}

// A field worker whose „Ausführung abschließen“ waits sees each failing gate
// as one sentence with the step that clears it. When the worker's own running
// time is the only open point, one click ends it and completes execution.

// The clock state's schema takes only a UUID as job id.
const JOB_ID = '40000000-0000-4000-8000-000000000001';
const OPEN_GATES = {
  incompleteRequiredInstructions: 0,
  reopenedInstructionPredecessors: 0,
  incompleteInstructionEvidence: 0,
  openBlockers: 0,
  openCompletionDependencies: 0,
  activeJobClocks: 0,
  incompleteProjectChildren: 0,
} satisfies Partial<WorkLifecycleSnapshot['gates']>;
const OWN_CLOCK_ON_JOB: LiveClockState = {
  ...RUNNING_CLOCK_STATE,
  activeJobId: JOB_ID,
  currentActivity: { kind: 'work', allocationKind: 'job', jobId: JOB_ID },
  resumeActivity: { kind: 'work', allocationKind: 'job', jobId: JOB_ID },
};
// Travel to the job is not time the server counts against completion.
const OWN_TRAVEL_TO_JOB: LiveClockState = {
  ...RUNNING_CLOCK_STATE,
  activeJobId: JOB_ID,
  currentActivity: {
    kind: 'travel',
    allocationKind: 'job',
    jobId: JOB_ID,
    travelRoute: 'company_to_site',
    travelRole: 'driver',
  },
};
const CLOCKED_OUT: LiveClockState = {
  ...RUNNING_CLOCK_STATE,
  status: 'clocked_out',
  isClockedIn: false,
  sessionId: null,
  currentSegmentId: null,
};

async function mountFieldCard(
  page: Page,
  gates: Partial<WorkLifecycleSnapshot['gates']>,
  clockStates: { initial: LiveClockState; afterTransition?: LiveClockState },
): Promise<void> {
  assertWorkspaceTestLock();
  let transitioned = false;
  await page.route('**/api/time-tracking-state?**', (route) =>
    route.fulfill({
      json: {
        success: true,
        state: transitioned ? (clockStates.afterTransition ?? clockStates.initial) : clockStates.initial,
      },
    }),
  );
  await page.exposeFunction('markClockTransitioned', () => {
    transitioned = true;
  });
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  await page.evaluate(
    ({ seededGates, jobId }) => {
      window.uiContractFixture = 'lifecycle-field';
      window.clockContract = { transitions: [], directResult: null, resolveTransition: null };
      window.uiContractLifecycleSeed = {
        targetId: jobId,
        executionState: 'in_progress',
        gates: {
          incompleteRequiredInstructions: 0,
          reopenedInstructionPredecessors: 0,
          incompleteInstructionEvidence: 0,
          openBlockers: 0,
          openStartDependencies: 0,
          openCompletionDependencies: 0,
          activeJobClocks: 0,
          incompleteProjectChildren: 0,
          measurementArtifacts: 0,
          openDefects: 0,
          pendingFormalApprovals: 0,
          requiredCustomerDecisions: 0,
          requiredSignatures: 0,
          artifactFacts: [],
          notAssessable: [],
          ...seededGates,
        },
      };
    },
    { seededGates: gates, jobId: JOB_ID },
  );
  await loadContractBundle(page);
  await expect(page.getByRole('heading', { name: 'Komponentenverträge' })).toBeVisible();
}

const completeButton = (page: Page) =>
  page.getByRole('button', { name: workTransitionActionLabel('in_progress', 'execution_complete') });
const openGates = (page: Page) => page.getByRole('region', { name: 'Vor dem Abschließen offen' });

test('a waiting completion names every failing gate with the step that clears it', async ({ page }) => {
  await mountFieldCard(
    page,
    {
      ...OPEN_GATES,
      activeJobClocks: 2,
      incompleteRequiredInstructions: 2,
      reopenedInstructionPredecessors: 1,
      incompleteInstructionEvidence: 1,
      openBlockers: 1,
      openCompletionDependencies: 3,
      incompleteProjectChildren: 1,
    },
    { initial: OWN_CLOCK_ON_JOB },
  );
  const gates = openGates(page);
  await expect(completeButton(page)).toBeDisabled();
  await expect(completeButton(page)).toHaveAttribute(
    'aria-describedby',
    (await gates.getAttribute('id')) ?? '',
  );
  await expect(gates.getByRole('listitem')).toHaveText([
    /^Deine Zeit und eine weitere Zeiterfassung laufen noch auf diesem Auftrag\.\s*Zeit beenden$/,
    /^2 erforderliche Arbeitsschritte sind offen\.Hake sie unter „Arbeitsschritte“ ab\.$/,
    /^Ein erledigter Schritt hängt an einem Vorgänger, der wieder offen ist\.Erledige den Vorgänger unter „Arbeitsschritte“\.$/,
    /^Ein Pflichtnachweis fehlt\.Erfasse ihn unter „Arbeitsnachweise“/,
    /^Ein Blocker ist offen\.Blocker klären$/,
    /^3 Abschlussvoraussetzungen sind offen\.Voraussetzungen ansehen$/,
    /^Ein Auftrag des Projekts ist nicht abgeschlossen\.Schließe ihn zuerst ab\.$/,
  ]);
  await expect(gates.getByRole('link', { name: 'Blocker klären' })).toHaveAttribute('href', '#offene-punkte');
  await expect(page.getByRole('link', { name: 'Offene Punkte prüfen' })).toHaveAttribute(
    'href',
    `#${await gates.getAttribute('id')}`,
  );
});

test.describe('field completion landing', () => {
  test.use({ hasTouch: true });

  for (const [probe, wrapped, input, scheme] of [
    [320, true, 'Enter', 'light'],
    [353, true, 'tap', 'dark'],
    [354, false, 'tap', 'light'],
    ['last wrapped pixel', true, 'Enter', 'dark'],
    ['first inline pixel', false, 'tap', 'light'],
    [375, false, 'Enter', 'dark'],
    [768, false, 'tap', 'light'],
    [1280, false, 'Enter', 'light'],
    [1280, false, 'tap', 'dark'],
  ] as const) {
    test(`${input} at ${probe} keeps both actions and the focused reason clear of the header and dock`, async ({
      page,
    }) => {
      const width = typeof probe === 'number' ? probe : 375;
      const phone = width < 768;
      // The short desktop fixture needs enough scroll range to reach the gate.
      await page.setViewportSize({ width, height: phone ? 600 : 400 });
      await page.addInitScript(() => {
        window.uiContractFieldTabs = 'empty';
      });
      await mountFieldCard(
        page,
        {
          ...OPEN_GATES,
          incompleteRequiredInstructions: 2,
          incompleteInstructionEvidence: 1,
          openBlockers: 1,
        },
        { initial: CLOCKED_OUT },
      );
      const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
      if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
      await page.addStyleTag({ path: css });
      await page.addStyleTag({ content: 'main { height: 100dvh; display: flex; flex-direction: column; }' });
      await page.addStyleTag({ content: appFonts() });
      // Only the fixed 353/354 probes need fractional glyphs. Linux rounds the native pair 3 px wider.
      if (probe === 353 || probe === 354)
        await page.addStyleTag({ content: 'button { text-rendering: geometricPrecision; }' });
      await page.getByRole('main').evaluate((main) => main.setAttribute('data-field-worker', ''));
      await switchScheme(page, scheme);
      await page.evaluate(() => document.fonts.ready);
      const interrupt = page.getByRole('button', { name: 'Unterbrechen', exact: true });
      const complete = page.getByRole('button', { name: 'Einsatz abschließen', exact: true });
      if (typeof probe === 'string') {
        // Measure the native labels at 375, then test the fit with two 16 px gutters and an 8 px gap.
        const first = await interrupt.evaluate((el) => el.getBoundingClientRect().width);
        const second = await complete.evaluate((el) => el.getBoundingClientRect().width);
        const inline = Math.ceil(16 + first + 8 + second + 16);
        await page.setViewportSize({ width: wrapped ? inline - 1 : inline, height: 600 });
      }
      await page.getByRole('tab', { name: 'Details' }).click();
      const link = page.getByRole('link', { name: 'Offene Punkte prüfen' });
      if (input === 'tap') await link.tap();
      else await link.press('Enter');

      const gates = openGates(page);
      await expect(gates).toBeFocused();
      expect(await gates.evaluate((el) => el.matches(':focus-visible'))).toBe(input === 'Enter');
      await expect(gates.getByText('Vor dem Abschließen ist noch offen:')).toBeInViewport({ ratio: 1 });
      const reason = gates
        .getByRole('listitem')
        .filter({ hasText: '2 erforderliche Arbeitsschritte sind offen.' });
      await expect(reason).toBeInViewport({ ratio: 1 });
      const main = page.getByRole('main');
      const topEdge = phone
        ? await main.locator('[data-page-header]').evaluate((el) => el.getBoundingClientRect().bottom)
        : await main.locator('[data-page-body]').evaluate((el) => el.getBoundingClientRect().top);
      if (phone) expect(topEdge).toBeGreaterThan(0);
      await expect(interrupt).toBeInViewport({ ratio: 1 });
      await expect(complete).toBeInViewport({ ratio: 1 });
      const first = await interrupt.evaluate((el) => el.getBoundingClientRect().top);
      const second = await complete.evaluate((el) => el.getBoundingClientRect().top);
      expect(second > first, 'action wrap').toBe(wrapped);
      expect(first - topEdge, 'clearance above Unterbrechen').toBe(12);
      expect(second, 'Einsatz abschließen').toBeGreaterThan(topEdge);
      expect(await gates.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(second);
      // On wide screens the link moves from the dock to the scrolling header.
      if (width < 1152) {
        expect(await reason.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(
          await link.evaluate((el) => el.getBoundingClientRect().top),
        );
      }
    });
  }
});

for (const [viewer, clock] of [
  ['is clocked out', CLOCKED_OUT],
  ['travels to the job', OWN_TRAVEL_TO_JOB],
] as const) {
  test(`a colleague's running time holds completion while the viewer ${viewer}`, async ({ page }) => {
    await mountFieldCard(page, { ...OPEN_GATES, activeJobClocks: 1 }, { initial: clock });
    const gates = openGates(page);
    await expect(gates.getByRole('listitem')).toHaveText([
      'Auf diesem Auftrag läuft noch die Zeit einer anderen Person.Abschließen geht, sobald sie beendet ist.',
    ]);
    await expect(gates.getByRole('button')).toHaveCount(0);
  });
}

test('own running time as the only open point ends and completes in one click', async ({ page }) => {
  await mountFieldCard(
    page,
    { ...OPEN_GATES, activeJobClocks: 1 },
    { initial: OWN_CLOCK_ON_JOB, afterTransition: CLOCKED_OUT },
  );
  const endAndComplete = page.getByTestId('field-primary-next-action');
  await expect(endAndComplete).toHaveText('Zeit beenden und abschließen');
  await expect(page.getByRole('link', { name: 'Offene Punkte prüfen' })).toHaveCount(0);
  // The one click that completes stands before the steps that do not.
  await expect(
    page.getByRole('button', {
      name: /^(Zeit beenden und abschließen|Unterbrechen|Ausführung abschließen)$/,
    }),
  ).toHaveText(['Zeit beenden und abschließen', 'Unterbrechen', 'Ausführung abschließen']);
  await endAndComplete.click();
  await expect(endAndComplete).toHaveAttribute('aria-busy', 'true');
  await expect
    .poll(() => page.evaluate(() => window.clockContract.transitions.map((input) => input.action)))
    .toEqual(['end']);
  // Completion waits for the clock to end.
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(0);
  await page.evaluate(async () => {
    await window.markClockTransitioned();
    window.uiContractLifecycle.snapshot = {
      ...window.uiContractLifecycle.snapshot,
      gates: { ...window.uiContractLifecycle.snapshot.gates, activeJobClocks: 0 },
    };
    window.clockContract.resolveTransition?.();
  });
  // A completed field work pack reloads read-only with the confirmation flag.
  await page.waitForURL(/field_transition=updated/);
});

test('own running time ended without signal waits on the phone and completes nothing', async ({ page }) => {
  await mountFieldCard(page, { ...OPEN_GATES, activeJobClocks: 1 }, { initial: OWN_CLOCK_ON_JOB });
  // The phone reports no network: the clock keeps the end on the phone instead of asking the server.
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  const endAndComplete = page.getByTestId('field-primary-next-action');
  await endAndComplete.click();

  await expect(
    page.getByRole('alert').filter({ hasText: 'Deine Zeit ist auf dem Gerät beendet' }),
  ).toContainText(
    'Deine Zeit ist auf dem Gerät beendet und wird gesendet, sobald du Netz hast. Schließe danach ab.',
  );
  expect(await page.evaluate(() => window.clockContract.transitions)).toEqual([]);
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(0);
});

test('ending own time with another gate open drops the clock gate without a live event', async ({ page }) => {
  await mountFieldCard(
    page,
    { ...OPEN_GATES, activeJobClocks: 1, openBlockers: 1 },
    { initial: OWN_CLOCK_ON_JOB, afterTransition: CLOCKED_OUT },
  );
  const gates = openGates(page);
  await gates.getByRole('button', { name: 'Zeit beenden', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.clockContract.transitions.map((input) => input.action)))
    .toEqual(['end']);
  await page.evaluate(async () => {
    await window.markClockTransitioned();
    // The server's snapshot after the clock ended; no realtime event announces it.
    window.uiContractLifecycle.snapshot = {
      ...window.uiContractLifecycle.snapshot,
      gates: { ...window.uiContractLifecycle.snapshot.gates, activeJobClocks: 0 },
    };
    window.clockContract.resolveTransition?.();
  });
  await expect(gates.getByRole('listitem')).toHaveText(['Ein Blocker ist offen.Blocker klären']);
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(0);
});

// A refused step shows its sentence inline at the gate list, not as a page banner.
async function expectInlineRefusal(page: Page, message: string): Promise<void> {
  const alerts = page.getByRole('alert').filter({ hasText: message });
  await expect(alerts).toHaveCount(1);
  await expect(page.getByTestId('work-lifecycle-card').getByRole('alert')).toHaveText(message);
}

test('a refused clock end shows inline and the worker retries at the same button', async ({ page }) => {
  await mountFieldCard(
    page,
    { ...OPEN_GATES, activeJobClocks: 1 },
    { initial: OWN_CLOCK_ON_JOB, afterTransition: CLOCKED_OUT },
  );
  const endAndComplete = page.getByTestId('field-primary-next-action');
  await page.evaluate(() => {
    window.clockContract.refuse = true;
  });
  await endAndComplete.click();
  await page.evaluate(() => window.clockContract.resolveTransition?.());
  await expectInlineRefusal(
    page,
    'Deine Zeit konnte nicht beendet werden. Prüfe sie unter „Meine Zeit“ und versuche es erneut.',
  );
  // On a phone the other transition buttons can push the refusal below the fold.
  expect(await openGates(page).evaluate((gates) => gates.nextElementSibling?.getAttribute('role'))).toBe(
    'alert',
  );
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(0);
  await page.evaluate(() => {
    window.clockContract.refuse = false;
  });
  await endAndComplete.click();
  // The retry clears the old sentence while it runs.
  await expect(page.getByTestId('work-lifecycle-card').getByRole('alert')).toHaveCount(0);
});

test('a refused completion after the clock ended shows inline', async ({ page }) => {
  await mountFieldCard(
    page,
    { ...OPEN_GATES, activeJobClocks: 1 },
    { initial: OWN_CLOCK_ON_JOB, afterTransition: CLOCKED_OUT },
  );
  await page.evaluate(() => {
    window.uiContractLifecycle.rejectTransition = true;
  });
  await page.getByTestId('field-primary-next-action').click();
  await page.evaluate(async () => {
    await window.markClockTransitioned();
    window.uiContractLifecycle.snapshot = {
      ...window.uiContractLifecycle.snapshot,
      gates: { ...window.uiContractLifecycle.snapshot.gates, activeJobClocks: 0 },
    };
    window.clockContract.resolveTransition?.();
  });
  await expectInlineRefusal(page, workLifecycleErrorMessage('work_transition_not_authorized'));
});

test('the dock reports a refused clock end on Details and Auftrag, then clears it on retry', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractFieldTabs = true;
  });
  await mountFieldCard(page, { ...OPEN_GATES, activeJobClocks: 1 }, { initial: OWN_CLOCK_ON_JOB });
  await page.evaluate(() => {
    window.clockContract.refuse = true;
  });
  await page.getByRole('tab', { name: 'Details' }).click();
  const action = page.getByTestId('field-primary-next-action');
  await action.click();
  await page.evaluate(() => window.clockContract.resolveTransition?.());
  const refusal = page.getByRole('alert').filter({ hasText: 'Deine Zeit konnte nicht beendet werden.' });
  await expect(refusal).toBeVisible();
  await page.getByRole('tab', { name: 'Auftrag', exact: true }).click();
  await expect(refusal).toBeVisible();
  await action.click();
  await expect(refusal).toHaveCount(0);
});

test('retrying a failed dispatch refreshes the route before the job offers completion as primary', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractFieldTabs = 'dispatch-error';
  });
  await mountFieldCard(page, OPEN_GATES, { initial: CLOCKED_OUT });
  const primary = page.getByTestId('field-primary-next-action');
  const error = page.getByRole('alert').filter({ hasText: 'Die Einsatzdaten konnten nicht geladen werden' });
  await expect(error).toBeVisible();
  await expect(primary).toHaveCount(0);
  await error.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(error).toHaveCount(0);
  await expect(
    primary.and(page.getByRole('button', { name: 'Einsatz abschließen', exact: true })),
  ).toBeVisible();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
});

test('a failed live read of a newly dispatched job keeps the retry even after an empty list', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractFieldTabs = 'empty';
  });
  await mountFieldCard(page, OPEN_GATES, { initial: CLOCKED_OUT });
  const primary = page.getByTestId('field-primary-next-action');
  await expect(primary).toHaveText('Einsatz abschließen');
  await page.evaluate(() => {
    window.uiContractFieldTabs = 'pending';
    window.uiContractLifecycle.failDispatch = true;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
    window.calendarContract.emit('planning_dispatches');
  });
  const retry = page
    .getByRole('region', { name: 'Mein Einsatz' })
    .getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await expect(primary).toHaveCount(0);
  await page.evaluate(() => {
    window.uiContractLifecycle.failDispatch = false;
  });
  await retry.click();
  await expect(primary).toHaveText('Einsatz bestätigen');
});

test('a withdrawal reaching the route before the cards never offers both primary actions', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractFieldTabs = 'pending';
  });
  await mountFieldCard(page, OPEN_GATES, { initial: CLOCKED_OUT });
  const primary = page.getByTestId('field-primary-next-action');
  await expect(primary).toHaveText('Einsatz bestätigen');
  const release = await page.evaluateHandle(() => {
    const { promise, resolve } = Promise.withResolvers<void>();
    window.uiContractLifecycle.readsHeld = promise;
    window.uiContractFieldTabs = 'empty';
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
    window.calendarContract.emit('planning_dispatches');
    return resolve;
  });
  await expect
    .poll(() => page.evaluate(() => window.uiContractServices.navigation))
    .toContain('read-dispatch');
  await expect(primary).toHaveText(['Einsatz bestätigen']);
  await page.getByRole('button', { name: 'Rückfrage stellen' }).click();
  const reason = page.getByRole('textbox', { name: 'Begründung' });
  await reason.fill('Termin bereits belegt');
  // Move to the dialog buttons so the typing hold lets the in-flight response commit.
  await reason.press('Tab');
  await release.evaluate((resolve) => resolve());
  await expect(primary).toHaveText(['Einsatz abschließen']);
  await expect(reason).toHaveValue('Termin bereits belegt');
  const dialog = page.getByRole('dialog', { name: 'Rückfrage zum Einsatz' });
  await expect(dialog.getByText('Der Einsatz ist nicht mehr aktiv.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Rückfrage senden' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Schließen' })).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(primary).toBeVisible();
});

test('a visit the office changes during a Rückfrage keeps the text and takes the sending away', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractFieldTabs = 'pending';
  });
  await mountFieldCard(page, OPEN_GATES, { initial: CLOCKED_OUT });
  await page.getByRole('button', { name: 'Rückfrage stellen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rückfrage zum Einsatz' });
  const reason = dialog.getByRole('textbox', { name: 'Begründung' });
  await reason.fill('Termin bereits belegt');
  await reason.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Rückfrage senden' })).toBeVisible();
  await page.evaluate(() => {
    window.uiContractFieldTabs = 'changed';
    window.calendarContract.emit('planning_dispatches');
  });
  await expect(dialog.getByText('Der Einsatz wurde zwischenzeitlich geändert.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Rückfrage senden' })).toHaveCount(0);
  await expect(reason).toHaveValue('Termin bereits belegt');
});

test('two waiting visits are each confirmed on their own card, a single one in the dock', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractFieldTabs = 'two-pending';
  });
  await mountFieldCard(page, OPEN_GATES, { initial: CLOCKED_OUT });
  const visits = page.getByRole('region', { name: 'Mein Einsatz' });
  const confirm = page.getByRole('button', { name: 'Einsatz bestätigen' });
  await expect(visits.getByText('Ab 05.01.2001 (ganztägig)')).toBeVisible();
  await expect(visits.getByText('Ab 06.01.2001 (ganztägig)')).toBeVisible();
  await expect(confirm).toHaveCount(2);
  await expect(visits.getByRole('button', { name: 'Einsatz bestätigen' })).toHaveCount(2);
  await page.evaluate(() => {
    window.uiContractFieldTabs = 'pending';
    window.calendarContract.emit('planning_dispatches');
  });
  await expect(confirm).toHaveCount(1);
  await expect(visits.getByRole('button', { name: 'Einsatz bestätigen' })).toHaveCount(0);
});
