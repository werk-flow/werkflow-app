import { afterAll, describe, expect, setSystemTime, test } from 'bun:test';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';

import { ZeiterfassungDashboardHero } from '@/components/zeiterfassung/zeiterfassung-dashboard-hero';
import { ZeiterfassungDashboardWeek } from '@/components/zeiterfassung/zeiterfassung-dashboard-week';
import { getBusinessWeekDates } from '@/lib/personnel/schedule';
import { EMPTY_HOLIDAY_CALENDAR, resolveDailyTargets, type DailyTarget } from '@/lib/personnel/targets';
import { computeZeiterfassungLiveTotals } from '@/lib/time-tracking/live-totals';
import { createActivitySelection } from '@/lib/time-tracking/segments';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import {
  buildWeeklyTimeData,
  computeWeekLabel,
  getTodayIndex,
  getWeekBounds,
} from '@/lib/time-tracking/weekly';

// werk-flow/werkflow-planning#589: when the targets read failed, the
// Zeiterfassung kept the last target in the hero and the week without a word.
// Both now say so and offer the week's read again, as the Mitarbeiter detail
// does; a failed week read keeps its own notice.

const TARGET_NOTICE = 'Das Tagesziel konnte nicht aktualisiert werden';
const WEEK_TARGETS_NOTICE = 'Die Sollzeiten der Woche konnten nicht aktualisiert werden';
const WEEK_NOTICE = 'Diese Angaben konnten nicht aktualisiert werden';

const breakPolicy = {
  breakMode: 'manual',
  autoBreakThresholdMinutes: 360,
  autoBreakDurationMinutes: 30,
  secondStep: null,
} as const satisfies LiveClockState['breakPolicy'];

const idle: LiveClockState = {
  organizationId: 'org-1',
  breakPolicy,
  // A day without time: no closed day's rule, no tracked break.
  dayBreakPolicy: null,
  trackedBreakMinutes: 0,
  status: 'clocked_out',
  isClockedIn: false,
  isOnBreak: false,
  clockInTime: null,
  statusStartedAt: null,
  breakStartTime: null,
  todayMinutes: 0,
  workMinutes: 0,
  breakMinutes: 0,
  timelineSegments: [],
  activeJobId: null,
  activeJobInfo: null,
  captureModel: 'canonical',
  sessionId: null,
  sessionVersion: null,
  currentSegmentId: null,
  currentActivity: null,
  resumeActivity: null,
  resumeJobInfo: null,
  recoveryReason: null,
  legacyOpen: false,
  standbyMinutes: 0,
  uncountedStandbyMinutes: 0,
  standbyCountsAsWorkingTime: true,
  travelMinutes: 0,
  calloutMinutes: 0,
  internalMinutes: 0,
  fetchedAt: '2026-11-27T06:00:00.000Z',
};

// A Wednesday morning in Berlin: today is a working day of the week.
const NOW = new Date('2026-11-25T08:00:00Z');
setSystemTime(NOW);
afterAll(() => setSystemTime());

const weekTargets = resolveDailyTargets(getBusinessWeekDates(), {
  schedules: [],
  conditions: [],
  calendar: EMPTY_HOLIDAY_CALENDAR,
  employment: { entryDate: null, exitDate: null, earlier: [] },
});
const todayIndex = getTodayIndex();
const todayTarget = weekTargets[todayIndex];
const { monday } = getWeekBounds();
const totals = computeZeiterfassungLiveTotals(idle, 0, todayTarget?.targetMinutes, NOW.getTime());
const retry = async () => {};

/**
 * The markup of the element that carries `marker`, up to its own closing tag:
 * open and close tags are counted from the element's start, self-closing ones
 * skipped. React escapes `>` inside attribute values, so a tag ends at its `>`.
 */
function elementHtml(html: string, marker: string): string {
  const at = html.indexOf(marker);
  if (at < 0) throw new Error(`No element carries ${marker}`);
  const start = html.lastIndexOf('<', at);
  const tag = /<(\/?)[a-zA-Z][\w-]*[^>]*?(\/?)>/g;
  tag.lastIndex = start;
  let depth = 0;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    if (match[2] === '/') continue;
    depth += match[1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(start, tag.lastIndex);
  }
  throw new Error(`The element that carries ${marker} never closes`);
}

function renderHero(
  targetsStale: boolean,
  target: DailyTarget | undefined,
  state: LiveClockState = idle,
  now = NOW,
  hint: string | null = null,
) {
  const dayTotals = computeZeiterfassungLiveTotals(
    state,
    state.todayMinutes,
    target?.targetMinutes,
    now.getTime(),
  );
  return renderToStaticMarkup(
    <ZeiterfassungDashboardHero
      effectiveState={state}
      liveTime="0:00"
      liveTotalMinutes={state.todayMinutes}
      nowMs={now.getTime()}
      todayTarget={target}
      todayTargetHint={hint}
      targetsStale={targetsStale}
      onRetryTargets={retry}
      totals={dayTotals}
    />,
  );
}

/** The words of the element that carries `marker`, without its tags; null when no element does. */
function wordsOf(html: string, marker: string): string | null {
  return html.includes(marker) ? elementHtml(html, marker).replace(/<[^>]*>/g, '') : null;
}

/** Since when the person is clocked in, as the phone and as every wider screen says it. */
function sinceLines(html: string): { phone: string[]; wider: string[] } {
  const lines = [...html.matchAll(/<span class="([^"]*)">(Eingestempelt seit .*?)<\/span><\/span>/g)].map(
    ([, classes = '', words = '']) => ({ classes: classes.split(' '), words: words.replace(/<[^>]*>/g, '') }),
  );
  const shownWithout = (hidden: string) =>
    lines.filter(({ classes }) => !classes.includes(hidden)).map(({ words }) => words);
  return { phone: shownWithout('max-md:hidden'), wider: shownWithout('md:hidden') };
}
/** Exactly one line at every width, both with the same words. */
const oneLine = (words: string) => ({ phone: [words], wider: [words] });

describe('the words beside the ring', () => {
  const automatic = {
    ...breakPolicy,
    breakMode: 'automatic',
    secondStep: { thresholdMinutes: 540, durationMinutes: 45 },
  } as const;
  const ruleOf = (state: Partial<LiveClockState>) =>
    wordsOf(renderHero(false, todayTarget, { ...idle, ...state }), 'data-testid="today-break-rule"');

  test('the automatic break names its numbers, one step or two', () => {
    expect(ruleOf({ breakPolicy: { ...automatic, secondStep: null } })).toBe(
      'Ab 6 Std. Gesamtzeit werden dir automatisch 30 Min. Pause abgezogen.',
    );
    expect(ruleOf({ breakPolicy: automatic })).toBe(
      'Ab 6 Std. Gesamtzeit werden dir automatisch 30 Min. Pause abgezogen, ab 9 Std. insgesamt 45 Min.',
    );
  });

  test('the note on the target stands below the three figures, before the break rule', () => {
    const note = 'Kein Arbeitszeitmodell hinterlegt.';
    const words = renderHero(false, todayTarget, { ...idle, breakPolicy: automatic }, NOW, note).replace(
      /<[^>]*>/g,
      '',
    );
    expect(words).toMatch(/Tagesziel: .*Überstunden heute.*Kein Arbeitszeitmodell hinterlegt\.Ab 6 Std\./);
    expect(words.split(note)).toHaveLength(2);
  });

  test('only overtime days label regular hours separately, even without an activity breakdown', () => {
    if (!todayTarget) throw new Error('Missing daily target');
    const work = { ...idle, todayMinutes: 255, workMinutes: 255 };
    expect(renderHero(false, todayTarget, work)).toContain('>Arbeitszeit</dt>');
    const saturday = { ...todayTarget, targetMinutes: 0 };
    const plain = renderHero(false, saturday, work).replace(/<[^>]*>/g, '');
    expect(plain).toContain('Reguläre Arbeitszeit0 Min.');
    expect(plain).toContain('Überstunden heute4 Std. 15 Min.');
    expect(plain).not.toContain('Gesamt 4 Std.');
    const trip = renderHero(false, saturday, { ...work, workMinutes: 225, travelMinutes: 30 });
    expect(trip.replace(/<[^>]*>/g, '')).toContain('Reguläre Arbeitszeit0 Min.Gesamt 4 Std. 15 Min.');
  });

  // Each part is one unbreakable piece with the dot behind it, so a wrapped line never begins with a dot.
  test('the parts of the working time end with their dot', () => {
    const html = renderHero(false, todayTarget, {
      ...idle,
      todayMinutes: 225,
      workMinutes: 175,
      travelMinutes: 50,
    });
    const parts = elementHtml(html, 'data-testid="today-work-parts"');
    expect(parts.replace(/<[^>]*>/g, '')).toBe('Davon Arbeit 2 Std. 55 Min. · Fahrt 50 Min.');
    const unbroken = [...parts.matchAll(/<span class="whitespace-nowrap">(.*?)<\/span>/g)].map(
      ([, words]) => words,
    );
    expect(unbroken).toEqual(['Arbeit 2 Std. 55 Min. ·', 'Fahrt 50 Min.']);
  });

  // The sentence names the number the rule is compared with: the ring's time, without the day's standby.
  for (const { standby, words } of [
    { standby: 0, words: 'Gesamtzeit werden' },
    { standby: 60, words: 'Gesamtzeit ohne Bereitschaft werden' },
  ])
    for (const { minutes, deducted } of [
      { minutes: 360, deducted: '30 Min.' },
      { minutes: 359, deducted: '0 Min.' },
    ])
      test(`${minutes} minutes and ${standby} of standby deduct ${deducted} under „Ab 6 Std. ${words} …“`, () => {
        const html = renderHero(false, todayTarget, {
          ...idle,
          breakPolicy: automatic,
          todayMinutes: minutes + standby,
          standbyMinutes: standby,
          uncountedStandbyMinutes: standby,
          standbyCountsAsWorkingTime: false,
        });
        expect(wordsOf(html, 'data-testid="today-break-rule"')).toStartWith(`Ab 6 Std. ${words} dir`);
        expect(html.replace(/<[^>]*>/g, '')).toContain(`Pause${deducted}Überstunden`);
      });

  test('a standby that has just begun already counts as standby', () => {
    expect(
      ruleOf({ breakPolicy: automatic, currentActivity: createActivitySelection('standby') }),
    ).toStartWith('Ab 6 Std. Gesamtzeit ohne Bereitschaft werden dir');
  });

  test('a break of exactly one hour or one minute takes the singular', () => {
    const oneStep = (autoBreakDurationMinutes: number) =>
      ruleOf({ breakPolicy: { ...automatic, autoBreakDurationMinutes, secondStep: null } });
    expect(oneStep(60)).toBe('Ab 6 Std. Gesamtzeit wird dir automatisch 1 Std. Pause abgezogen.');
    expect(oneStep(1)).toContain(' wird dir automatisch 1 Min. ');
    expect(oneStep(90)).toContain(' werden dir automatisch 1 Std. 30 Min. ');
  });

  test('a rule that deducts nothing is not named, and a closed day names the rule it was counted by', () => {
    expect(ruleOf({ breakPolicy })).toBeNull();
    expect(
      ruleOf({ breakPolicy: { ...automatic, autoBreakDurationMinutes: 0, secondStep: null } }),
    ).toBeNull();
    expect(ruleOf({ breakPolicy: automatic, dayBreakPolicy: breakPolicy })).toBeNull();
  });

  test('a running clock says since when the person is clocked in, also during a break', () => {
    const since = 'Eingestempelt seit 07:41 Uhr';
    const running = { ...idle, isClockedIn: true, clockInTime: '2026-11-25T06:41:00.000Z' };
    expect(sinceLines(renderHero(false, todayTarget, { ...running, status: 'working' }))).toEqual(
      oneLine(since),
    );
    expect(
      sinceLines(
        renderHero(false, todayTarget, {
          ...running,
          status: 'on_break',
          isOnBreak: true,
          breakStartTime: '2026-11-25T07:30:00.000Z',
        }),
      ),
    ).toEqual(oneLine(since));
    expect(renderHero(false, todayTarget)).not.toContain('Eingestempelt seit');
  });

  test('a clock from an earlier Berlin day names that day, from midnight on', () => {
    const sinceAt = (clockInTime: string, now: string) =>
      sinceLines(
        renderHero(
          false,
          todayTarget,
          { ...idle, isClockedIn: true, status: 'working', clockInTime, statusStartedAt: clockInTime },
          new Date(now),
        ),
      );
    // 17:35 in Berlin; its midnight is 23:00 UTC.
    const evening = '2026-11-24T16:35:00.000Z';
    expect(sinceAt(evening, '2026-11-24T22:59:59.000Z')).toEqual(oneLine('Eingestempelt seit 17:35 Uhr'));
    expect(sinceAt(evening, '2026-11-24T23:00:00.000Z')).toEqual(
      oneLine('Eingestempelt seit gestern, 17:35 Uhr'),
    );
    // 00:10 in Berlin is today, though UTC still counts the day before.
    expect(sinceAt('2026-11-24T23:10:00.000Z', '2026-11-25T08:00:00.000Z')).toEqual(
      oneLine('Eingestempelt seit 00:10 Uhr'),
    );
    expect(sinceAt('2026-11-12T08:30:00.000Z', '2026-11-25T08:00:00.000Z')).toEqual(
      oneLine('Eingestempelt seit 12.11., 09:30 Uhr'),
    );
  });
});

function weekOf({ isStale, targetsStale }: { isStale: boolean; targetsStale: boolean }) {
  return (
    <ZeiterfassungDashboardWeek
      week={{
        weekData: buildWeeklyTimeData(
          [],
          monday,
          { ...breakPolicy, breakPolicyHistory: [], standbyRules: [] },
          weekTargets,
        ),
        weekTargets,
        targetsStale,
        todayIndex,
        weekLabel: computeWeekLabel(monday),
        isStale,
        refetch: retry,
      }}
      liveToday={{ presenceMinutes: 0, breakdown: totals.breakdown }}
    />
  );
}
const renderWeek = (state: Parameters<typeof weekOf>[0]) => renderToStaticMarkup(weekOf(state));

// The visual references replace it by its whole text (tests/audit/support/visual-references.ts);
// React parts two text nodes with a comment.
test("the week's target is one text", () => {
  expect(renderToString(weekOf({ isStale: false, targetsStale: false }))).toContain(
    '<span>Soll: 40 Std.</span>',
  );
});

describe("the Zeiterfassung's target after a failed targets read", () => {
  test('the hero marks the last known target stale and offers the read again', () => {
    const stale = renderHero(true, todayTarget);
    expect(stale).toContain(TARGET_NOTICE);
    expect(stale).toContain('Erneut versuchen');
    // The ring and today's overtime measure against the same target: they sit inside the region.
    const region = elementHtml(stale, 'data-stale="true"');
    expect(region).toContain('Gesamtzeit');
    expect(region).toContain('Überstunden heute');
    expect(renderHero(false, todayTarget)).not.toContain(TARGET_NOTICE);
  });

  test('the hero says nothing about a target it never had', () => {
    expect(renderHero(true, undefined)).not.toContain(TARGET_NOTICE);
  });

  test("the week marks the week's targets stale, and a failed week read keeps its own notice", () => {
    const targetsOnly = renderWeek({ isStale: false, targetsStale: true });
    expect(targetsOnly).toContain(WEEK_TARGETS_NOTICE);
    expect(targetsOnly).toContain('Erneut versuchen');
    const weekFailed = renderWeek({ isStale: true, targetsStale: true });
    expect(weekFailed).toContain(WEEK_NOTICE);
    expect(weekFailed).not.toContain(WEEK_TARGETS_NOTICE);
    const current = renderWeek({ isStale: false, targetsStale: false });
    expect(current).not.toContain(WEEK_TARGETS_NOTICE);
    expect(current).not.toContain(WEEK_NOTICE);
  });
});
