import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { PRESENCE_LABELS } from '@/components/mitarbeiter/status-badge';
import { HoursDisplay } from '@/components/mitarbeiter/hours-display';
import { MitarbeiterDetailTimeCards } from '@/components/mitarbeiter/mitarbeiter-detail-time-cards';
import type { MitarbeiterDetailLiveTime } from '@/components/mitarbeiter/use-mitarbeiter-detail-live-time';
import { EMPTY_HOLIDAY_CALENDAR, resolveDailyTargets, type DailyTarget } from '@/lib/personnel/targets';
import { getBusinessWeekDates } from '@/lib/personnel/schedule';
import { memberLiveDay, type MemberStatus } from '@/lib/time-tracking/member-day';
import { computeWeekLabel, getTodayIndex, getWeekBounds } from '@/lib/time-tracking/weekly';

// werk-flow/werkflow-planning#53: the detail page's status card measured the
// day against 8 h while the Wochenplan said 8,5 h, because no resolved target
// reached it before its client read of the week. The page now passes the
// server's week (a required prop), and neither surface invents 8 h.

const HALF_PAST_EIGHT = 510;
const weekTargets = resolveDailyTargets(getBusinessWeekDates(), {
  schedules: [{ validFrom: '2020-01-01', dayMinutes: Array<number>(7).fill(HALF_PAST_EIGHT) }],
  conditions: [],
  calendar: EMPTY_HOLIDAY_CALENDAR,
  employment: { entryDate: null, exitDate: null, earlier: [] },
});
const todayTarget = weekTargets[getTodayIndex()];

/** The hook's result for a member who has not worked yet today, after the week's read settled. */
function liveTimeWith(
  target: DailyTarget | undefined,
  overrides: Partial<MitarbeiterDetailLiveTime>,
): MitarbeiterDetailLiveTime {
  return {
    now: new Date('2026-09-07T12:00:00.000Z'),
    status: undefined,
    statusLoading: false,
    statusError: null,
    statusStale: false,
    refetchStatus: async () => {},
    weekData: [],
    weekLoading: false,
    weekStale: false,
    weekError: null,
    targetsStale: false,
    refetchWeek: async () => {},
    weekTargets: target ? weekTargets : undefined,
    todayIndex: getTodayIndex(),
    weekLabel: computeWeekLabel(getWeekBounds().monday),
    liveTotalMinutes: 0,
    todayTarget: target,
    todayTargetMinutes: target?.targetMinutes ?? 0,
    todayTargetHint: null,
    memberBreakdown: { workMinutes: 0, breakMinutes: 0, overtimeMinutes: 0 },
    dailyPercentage: 0,
    ...overrides,
  };
}

function renderCard(
  target: DailyTarget | undefined,
  overrides: Partial<MitarbeiterDetailLiveTime> = {},
): string {
  return renderToStaticMarkup(<MitarbeiterDetailTimeCards liveTime={liveTimeWith(target, overrides)} />);
}

describe('the personnel detail status card', () => {
  test('the ring excludes uncounted standby and shows only actual overtime', () => {
    function day(overtime: number) {
      const status = {
        ...clockedOut(HALF_PAST_EIGHT + 30 + 60 + overtime),
        trackedBreakMinutes: 30,
        standbyMinutes: 60,
        uncountedStandbyMinutes: 60,
      };
      const { presenceMinutes, breakdown } = memberLiveDay(status, HALF_PAST_EIGHT, null);
      expect(breakdown.overtimeMinutes).toBe(overtime);
      return renderCard(todayTarget, {
        status,
        liveTotalMinutes: presenceMinutes,
        memberBreakdown: breakdown,
      });
    }
    expect(day(0)).not.toContain('stroke="var(--status-overtime)"');
    expect(day(1)).toContain('stroke="var(--status-overtime)"');
  });

  test('a pending first status read shows neither a clock-out nor invented progress', () => {
    const loading = renderCard(todayTarget, { statusLoading: true });
    expect(loading).not.toContain(PRESENCE_LABELS.clocked_out);
    expect(loading).not.toContain('Tagesfortschritt');
    expect(renderCard(todayTarget)).toContain(PRESENCE_LABELS.clocked_out);
  });

  test('names yesterday only once the shift crosses Berlin midnight', () => {
    const clockInTime = '2026-09-06T20:00:00.000Z';
    const status: MemberStatus = {
      ...clockedOut(0),
      status: 'working',
      isClockedIn: true,
      clockInTime,
      statusStartedAt: clockInTime,
    };
    const labelAt = (now: string) =>
      renderCard(todayTarget, { status, now: new Date(now) })
        .match(/Eingestempelt seit .*?<\/p>/)?.[0]
        .replace(/<[^>]*>/g, '');
    expect(labelAt('2026-09-06T21:59:59.000Z')).toBe('Eingestempelt seit 22:00 Uhr');
    expect(labelAt('2026-09-06T22:00:00.000Z')).toBe('Eingestempelt seit gestern, 22:00 Uhr');
  });

  test('measures the day against the Wochenplan target, not 8 h', () => {
    const markup = renderCard(todayTarget);
    expect(markup).toContain('0 Min. / 8 Std. 30 Min. (0%)');
    expect(markup).not.toContain('Das Tagesziel konnte nicht geladen werden');
  });

  test('while the week loads it shows the worked time only', () => {
    const markup = renderCard(undefined, { weekLoading: true });
    expect(markup).not.toContain('/ 8 Std.');
    expect(markup).not.toContain('Das Tagesziel konnte nicht geladen werden');
  });

  test('a failed target read shows the worked time only and offers a retry', () => {
    const markup = renderCard(undefined);
    expect(markup).not.toContain('/ 8 Std.');
    expect(markup).toContain('Das Tagesziel konnte nicht geladen werden');
    expect(markup).toContain('Erneut versuchen');
  });

  // CodeRabbit on werk-flow/werkflow-app#112: a failed target refresh kept the
  // last-known target and reported a successful week, so outdated progress
  // showed without a stale mark or retry.
  test('a failed target refresh keeps the last-known target, marked stale with a retry', () => {
    const markup = renderCard(todayTarget, { targetsStale: true });
    expect(markup).toContain('0 Min. / 8 Std. 30 Min. (0%)');
    expect(markup).toContain('Das Tagesziel konnte nicht aktualisiert werden');
    expect(markup).toContain('data-stale="true"');
    expect(markup.split('Erneut versuchen')).toHaveLength(2);
  });

  // Sol on werk-flow/werkflow-app#112: after a failed target refresh, a failed
  // week refresh marked both cards stale.
  test('a stale week owns the stale notice, also when the targets are stale', () => {
    const markup = renderCard(todayTarget, { targetsStale: true, weekStale: true });
    expect(markup).not.toContain('Das Tagesziel konnte nicht aktualisiert werden');
    const failed = renderCard(todayTarget, { targetsStale: true, weekError: 'load_failed' });
    expect(failed).not.toContain('Das Tagesziel konnte nicht aktualisiert werden');
  });

  // CodeRabbit on werk-flow/werkflow-app#112: a failed week read showed its
  // failure twice, in the week card and again as a target error.
  test('a failed week read shows one failure, in the week card', () => {
    const markup = renderCard(undefined, { weekError: 'load_failed' });
    expect(markup).toContain('Die Stunden dieser Woche konnten nicht geladen werden');
    expect(markup).not.toContain('Das Tagesziel konnte nicht geladen werden');
    expect(markup.split('Erneut versuchen')).toHaveLength(2);
  });
});

test("the week card names a member's school days without addressing the reader", () => {
  const [monday, ...rest] = weekTargets;
  if (!monday) throw new Error('the week has no Monday');
  const markup = renderCard(todayTarget, {
    weekData: [
      {
        date: monday.date,
        label: 'Mo',
        totalMinutes: 60,
        workMinutes: 60,
        breakMinutes: 0,
        overtimeMinutes: 0,
      },
    ],
    weekTargets: [{ ...monday, absence: { type: 'school', portion: 'full' } }, ...rest],
  });
  expect(markup.replace(/<[^>]*>/g, '')).toMatch(
    /Berufsschule diese Woche: Mo\., \d\d\.\d\d\. An diesen Tagen gilt das normale Tagesziel als erfüllt\./,
  );
});

/** A member clocked out today after `workMinutes` without a break, under manual breaks. */
function clockedOut(workMinutes: number): MemberStatus {
  return {
    status: 'clocked_out',
    isClockedIn: false,
    isOnBreak: false,
    isPending: false,
    clockInTime: null,
    statusStartedAt: null,
    todayMinutes: workMinutes,
    standbyMinutes: 0,
    isOnStandby: false,
    uncountedStandbyMinutes: 0,
    isOnUncountedStandby: false,
    trackedBreakMinutes: 0,
    breakPolicy: {
      breakMode: 'manual',
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      secondStep: null,
    },
  };
}

describe('the member list progress', () => {
  test('without a resolved target the row shows no progress against 8 h', () => {
    const markup = renderToStaticMarkup(<HoursDisplay status={clockedOut(240)} />);
    expect(markup).toContain('Tagesfortschritt: Tagesziel nicht geladen');
    expect(markup).not.toContain('50%');
  });

  test('a resolved 8,5-hour day measures against 8,5 hours', () => {
    const markup = renderToStaticMarkup(<HoursDisplay status={clockedOut(255)} target={todayTarget} />);
    expect(markup).toContain('Tagesfortschritt: 50%');
  });
});

describe('the member list marker for a person without Wochenplan', () => {
  const unconfigured = (dateIso: string, exitDate: string | null) =>
    resolveDailyTargets([dateIso], {
      schedules: [],
      conditions: [],
      calendar: EMPTY_HOLIDAY_CALENDAR,
      employment: { entryDate: null, exitDate, earlier: [] },
    })[0];

  // The audit run at 00:43 on Saturday 31.10.2026 found no marker: the
  // weekend row took the no-target branch, which did not render it.
  test('stays on the weekend, when the default owes no target', () => {
    const markup = renderToStaticMarkup(
      <HoursDisplay status={clockedOut(0)} target={unconfigured('2026-10-31', null)} />,
    );
    expect(markup).toContain('Tagesfortschritt: Wochenende');
    expect(markup).toContain('aria-label="Kein Arbeitszeitmodell hinterlegt"');
    // Both are readable words in the row, not only a tooltip.
    expect(markup).toContain('>Wochenende<');
    expect(markup).toContain('>Standardziel<');
  });

  test('is gone after the exit date', () => {
    const markup = renderToStaticMarkup(
      <HoursDisplay status={clockedOut(0)} target={unconfigured('2026-10-30', '2026-10-29')} />,
    );
    expect(markup).toContain('Tagesfortschritt: Ausgeschieden');
    // Without a pill beside it the day itself says why.
    expect(markup).toContain('>Ausgeschieden<');
    expect(markup).not.toContain('Kein Arbeitszeitmodell hinterlegt');
  });
});
