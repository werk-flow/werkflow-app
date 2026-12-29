import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { appFonts } from './app-fonts';
import { loadContractBundle } from './open-fixture';

declare global {
  interface Window {
    releaseWeekTargets?: () => void;
  }
}

async function mountBreakRuleWeek(page: Page): Promise<void> {
  assertWorkspaceTestLock();
  // Wednesday, 9 September 2026: the rule changed on Tuesday morning.
  await page.clock.install({ time: new Date('2026-09-09T10:00:00Z') });
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  await page.evaluate(() => {
    window.uiContractFixture = 'break-rule-week';
  });
  await loadContractBundle(page);
}

test('the employee record opens with live status and keeps the week in place', async ({ page }) => {
  await mountBreakRuleWeek(page);
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Missing contract stylesheet');
  await page.addStyleTag({ path: css });
  await page.addStyleTag({ content: appFonts() });
  const ready = page.getByRole('region', { name: 'Mitarbeiter', exact: true });
  const loading = page.getByRole('region', { name: 'Mitarbeiter lädt', exact: true });
  await expect(ready.getByRole('heading', { name: 'Aktueller Status', exact: true })).toBeVisible();
  await expect(ready).toContainText('94%');
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const measure = async (region: typeof ready) => {
      const start = await region.evaluate((element) => element.getBoundingClientRect().top);
      const next = region.locator('[data-pattern-region="main"] > [data-pattern-region="next"]:first-child');
      const week = region.locator('section').filter({
        has: page.getByRole('heading', { name: 'Anwesenheit & Stunden', exact: true }),
      });
      const nextTop = await next.evaluate((element) => element.getBoundingClientRect().top);
      const [top, bottom] = await week.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return [bounds.top, bounds.bottom] as const;
      });
      return [nextTop - start, top - start, bottom - start];
    };
    const before = await measure(loading);
    const after = await measure(ready);
    for (const [index, top] of before.entries())
      expect(Math.abs(top - (after[index] ?? Infinity)), width + ' px').toBeLessThanOrEqual(8);
  }
});

function dayBar(page: Page, region: string, day: string) {
  return page
    .getByRole('region', { name: region, exact: true })
    .getByLabel(new RegExp(`^${day}: Anwesenheit`));
}

for (const region of ['Zeiterfassung', 'Mitarbeiter']) {
  test(`${region}: a break rule switched on midweek leaves Monday's numbers as they were`, async ({
    page,
  }) => {
    await mountBreakRuleWeek(page);

    // Monday ran under manual breaks: ten hours present, no break deducted.
    await expect(dayBar(page, region, 'Mo')).toHaveAttribute(
      'aria-label',
      `Mo: Anwesenheit ${formatDuration(600)}, Arbeitszeit ${formatDuration(480)}, Pause ${formatDuration(0)}, Überstunden ${formatDuration(120)}`,
    );
    // Tuesday ran under the new rule: its thirty minutes are deducted.
    await expect(dayBar(page, region, 'Di')).toHaveAttribute(
      'aria-label',
      `Di: Anwesenheit ${formatDuration(600)}, Arbeitszeit ${formatDuration(480)}, Pause ${formatDuration(30)}, Überstunden ${formatDuration(90)}`,
    );
  });
}

test('Mitarbeiter: the list deducts the automatic break from a running shift, as the detail does', async ({
  page,
}) => {
  await mountBreakRuleWeek(page);

  // Six hours past the first step, eight running without a break: 7 h 30 of an 8 h day.
  const detail = page.getByRole('region', { name: 'Mitarbeiter', exact: true });
  await expect(detail).toContainText(`${formatDuration(450)} / ${formatDuration(480)} (94%)`);
  await expect(
    page.getByRole('region', { name: 'Mitarbeiter-Liste', exact: true }).getByRole('progressbar'),
  ).toHaveAttribute('aria-label', 'Tagesfortschritt: 94%');
});

test('Mitarbeiter: a correction approved in another session reaches the open list and detail', async ({
  page,
}) => {
  await mountBreakRuleWeek(page);
  const list = page.getByRole('region', { name: 'Mitarbeiter-Liste', exact: true }).getByRole('progressbar');
  await expect(list).toHaveAttribute('aria-label', 'Tagesfortschritt: 94%');

  // The approval updates the request; the corrected entries end the shift after six hours.
  await page.evaluate(() => {
    window.breakRuleWeekContract.correctionApproved = true;
    // The approved request names the shown member as its subject.
    window.calendarContract.emit('time_correction_requests', {
      organization_id: 'org-a',
      subject_user_id: '20000000-0000-4000-8000-000000000161',
      requested_by: '20000000-0000-4000-8000-000000000161',
    });
  });

  await expect(list).toHaveAttribute('aria-label', 'Tagesfortschritt: 69%');
  await expect(page.getByRole('region', { name: 'Mitarbeiter', exact: true })).toContainText(
    `${formatDuration(330)} / ${formatDuration(480)} (69%)`,
  );
});

test('Zeiterfassung: a rule saved in another session rebuilds the open week, also without earlier versions', async ({
  page,
}) => {
  await mountBreakRuleWeek(page);
  const region = 'Zeiterfassung offen';
  await expect(dayBar(page, region, 'Di')).toHaveAttribute('aria-label', /, Pause 0 Min\.,/);

  // The page's server data arrives again with the saved rule; the week is not remounted.
  await page.getByRole('button', { name: 'Neue Regel übernehmen' }).click();

  // Tuesday ran under the rule switched on that morning; Monday keeps the manual rule.
  await expect(dayBar(page, region, 'Di')).toHaveAttribute(
    'aria-label',
    `Di: Anwesenheit ${formatDuration(600)}, Arbeitszeit ${formatDuration(480)}, Pause ${formatDuration(30)}, Überstunden ${formatDuration(90)}`,
  );
  await expect(dayBar(page, region, 'Mo')).toHaveAttribute('aria-label', /, Pause 0 Min\.,/);
});

/** Another session saves the rule: the provider joins, then organization_settings changes. */
async function saveRuleElsewhere(page: Page, saved: 'switched-on' | 'read-fails'): Promise<void> {
  await page.evaluate((outcome) => {
    const version = { autoBreakThresholdMinutes: 360, autoBreakDurationMinutes: 30, secondStep: null };
    window.breakRuleWeekContract.policy =
      outcome === 'read-fails'
        ? null
        : {
            breakMode: 'automatic',
            ...version,
            standbyRules: [],
            breakPolicyHistory: [
              { breakMode: 'manual', ...version, effectiveFrom: '1970-01-01T00:00:00.000Z' },
              { breakMode: 'automatic', ...version, effectiveFrom: '2026-09-08T04:00:00.000Z' },
            ],
          };
    window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' });
    window.calendarContract.emit('organization_settings', { organization_id: 'org-a' });
  }, saved);
}

test('Zeiterfassung: a rule saved in another session reaches the open week through its own read', async ({
  page,
}) => {
  await mountBreakRuleWeek(page);
  const region = 'Zeiterfassung live';
  await expect(dayBar(page, region, 'Di')).toHaveAttribute('aria-label', /, Pause 0 Min\.,/);

  await saveRuleElsewhere(page, 'switched-on');

  // The page's server data stays as it was; the week read the saved rule itself.
  await expect(dayBar(page, region, 'Di')).toHaveAttribute(
    'aria-label',
    `Di: Anwesenheit ${formatDuration(600)}, Arbeitszeit ${formatDuration(480)}, Pause ${formatDuration(30)}, Überstunden ${formatDuration(90)}`,
  );
  await expect(dayBar(page, region, 'Mo')).toHaveAttribute('aria-label', /, Pause 0 Min\.,/);
  await expect(page.getByRole('region', { name: region, exact: true }).getByLabel('Wochenstand')).toHaveText(
    'aktuell',
  );
});

test('Zeiterfassung: a failed read of the saved rule marks the open week stale', async ({ page }) => {
  await mountBreakRuleWeek(page);
  const region = 'Zeiterfassung live';
  await expect(dayBar(page, region, 'Di')).toHaveAttribute('aria-label', /, Pause 0 Min\.,/);

  await saveRuleElsewhere(page, 'read-fails');

  await expect(page.getByRole('region', { name: region, exact: true }).getByLabel('Wochenstand')).toHaveText(
    'veraltet',
  );
  await expect(dayBar(page, region, 'Di')).toHaveAttribute('aria-label', /, Pause 0 Min\.,/);
});

test('Zeiterfassung: a retry replaces the running week read, and a failed replacement keeps the targets that showed', async ({
  page,
}) => {
  await mountBreakRuleWeek(page);
  const region = 'Zeiterfassung live';
  const week = page.getByRole('region', { name: region, exact: true });
  // Eight hours a day: Monday's ten hours owe two hours of overtime.
  const mondayAgainstEightHours = `Mo: Anwesenheit ${formatDuration(600)}, Arbeitszeit ${formatDuration(480)}, Pause ${formatDuration(0)}, Überstunden ${formatDuration(120)}`;
  await expect(dayBar(page, region, 'Mo')).toHaveAttribute('aria-label', mondayAgainstEightHours);

  // The next targets read answers six hours a day and waits at the server.
  await page.evaluate(() => {
    const contract = window.breakRuleWeekContract;
    contract.targetHours = 6;
    contract.targetsHeld = new Promise<void>((release) => {
      window.releaseWeekTargets = release;
    });
  });
  await week.getByRole('button', { name: 'Woche neu laden', exact: true }).click();
  // A retry during that read aborts it and reads at once; the replacement's targets read fails.
  await page.evaluate(() => {
    window.breakRuleWeekContract.targetHours = null;
  });
  await week.getByRole('button', { name: 'Woche neu laden', exact: true }).click();
  // Both answer now: the aborted read still returns its six hours.
  await page.evaluate(() => {
    window.breakRuleWeekContract.targetsHeld = null;
    window.releaseWeekTargets?.();
  });

  // The replacement shows the week with its last known targets: those that showed, eight hours a day.
  // The aborted read's six hours never became that fallback.
  await expect(week.getByLabel('Sollstand')).toHaveText('letzter Stand');
  await expect(week.getByLabel('Wochenstand')).toHaveText('aktuell');
  await expect(dayBar(page, region, 'Mo')).toHaveAttribute('aria-label', mondayAgainstEightHours);
});
