import { addLocalDays, getLocalWeekday } from '@werkflow/domain/berlin';

/** Check each date first two weeks ahead, then weekly and on its last three days. */
const WINDOW_OFFSETS = [1, 2, 3, 7, 14];

/** The run day that also takes browser groups to the month end and the year end. */
const SUNDAY = 6;

/**
 * A leg's clock start. 11:00 UTC is midday in Berlin all year, far from the runner's midnight start
 * window (lib/testing/runner/group-schedule.ts), so a browser group can start and finish on its date.
 */
const MIDDAY_UTC = 'T11:00:00Z';

/** 00:30 in Berlin on January 1 while UTC still shows December 31: the new year on one clock only. */
const YEAR_TURN_UTC = 'T23:30:00Z';

/** A leg may use its whole 45-minute timeout on the shifted clock; a day holds that. */
const LEG_MARGIN_MS = 24 * 60 * 60 * 1000;

/** The soonest GitHub shut a runner down after its clock passed the agent's certificate expiry (#286). */
export const AGENT_CUTOFF_SECONDS = 13 * 60;

export type LookaheadDay = {
  date: string;
  label: string;
  /** The instant the leg's clock starts at. */
  instant: string;
  /** Browser groups run on it. They cost as much as a nightly per date, so only few dates carry them. */
  browser: boolean;
};

export type LookaheadShard = { shard: number; groups: string };

/** One job of the look-ahead: `groups` on a shifted clock, named for the issue a failure opens. */
export type LookaheadLeg = {
  name: string;
  /** A name an artifact accepts. */
  slug: string;
  instant: string;
  groups: string;
  browser: boolean;
};

function midday(date: string, label: string, browser: boolean): LookaheadDay {
  return { date, label, instant: `${date}${MIDDAY_UTC}`, browser };
}

function nextMonthEndAfter(day: string): string {
  let candidate = addLocalDays(day, 1);
  while (addLocalDays(candidate, 1).slice(0, 7) === candidate.slice(0, 7))
    candidate = addLocalDays(candidate, 1);
  return candidate;
}

function nextYearEndAfter(day: string): string {
  const year = Number(day.slice(0, 4));
  const yearEnd = `${year}-12-31`;
  return day < yearEnd ? yearEnd : `${year + 1}-12-31`;
}

/**
 * The dates whose suite or browser legs the open alert names, from the job list of
 * .github/scripts/alert-issue.sh: `- <date> <label> / Browser <shard>: <steps>`. A failed component
 * leg (`/ Components <shard>`) counts as a failed suite date: it runs no browser either.
 */
export function failedLookaheadDates(alertBody: string, leg: 'Suite' | 'Browser'): string[] {
  const pattern = new RegExp(
    `^- (\\d{4}-\\d{2}-\\d{2}) .+ / ${leg === 'Browser' ? 'Browser \\d+' : '(?:Suite|Components \\d+)'}:`,
    'gm',
  );
  return [...alertBody.matchAll(pattern)].flatMap((match) => match[1] ?? []);
}

/**
 * The dates one run day looks at: checkpoints within 14 days, then the first month end and year end,
 * so a run always sees weeks further than its window.
 *
 * Browser groups run on day 14, which every date reaches once, and on Sundays also on the two ends.
 * A date whose browser leg failed keeps it: the next run would otherwise pass without that date, and
 * the green run would close the alert with the failure still ahead. Such a date stays in the plan
 * until it arrives, including between the window checkpoints. Failed suite dates also stay,
 * without adding browser work.
 */
export function lookaheadDays(
  runDay: string,
  failedDates: readonly string[] = [],
  failedSuiteDates: readonly string[] = [],
): LookaheadDay[] {
  const lastDay = addLocalDays(runDay, 14);
  const window = [
    ...new Set([
      ...WINDOW_OFFSETS.map((offset) => addLocalDays(runDay, offset)),
      ...[...failedDates, ...failedSuiteDates].filter((date) => date > runDay && date <= lastDay),
    ]),
  ].toSorted();
  const monthEnd = nextMonthEndAfter(lastDay);
  const yearEnd = nextYearEndAfter(lastDay);
  const sunday = getLocalWeekday(runDay) === SUNDAY;
  const planned = (date: string, label: string, browser: boolean) =>
    midday(date, label, browser || failedDates.includes(date));
  return [
    ...window.map((date) => planned(date, date === lastDay ? 'day 14' : 'window', date === lastDay)),
    ...(monthEnd === yearEnd ? [] : [planned(monthEnd, 'month end', sunday)]),
    planned(yearEnd, 'year end', sunday),
    { date: yearEnd, label: 'year turn', instant: `${yearEnd}${YEAR_TURN_UTC}`, browser: false },
  ];
}

/** One date a person asks for, to reproduce a failure or to prove the look-ahead. */
export function askedDay(date: string): LookaheadDay {
  return midday(date, 'asked', true);
}

/**
 * The hosts the runner's agent reaches GitHub through, as its journal names them. A clock past the
 * expiry of their certificates cuts the agent off, and GitHub shuts the runner down 13 to 20 minutes
 * later, mid-leg.
 */
export function agentHosts(journal: string): string[] {
  return [...new Set([...journal.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].flatMap((match) => match[1] ?? []))];
}

/**
 * Whether the runner holds a leg of any length on this day, because the leg ends before the agent's
 * certificate expires. On any other day a leg must end before `AGENT_CUTOFF_SECONDS`: a suite leg
 * and a single component area do, a browser shard and a full component shard do not.
 */
export function holdsLongLegs(day: LookaheadDay, certificateExpiry: Date): boolean {
  return Date.parse(day.instant) + LEG_MARGIN_MS <= certificateExpiry.getTime();
}

/** One leg per component area: a shard of several areas took up to 13.6 min (#1088). */
function oneAreaEach(shards: readonly LookaheadShard[]): LookaheadShard[] {
  return shards
    .flatMap(({ groups }) => groups.split(','))
    .map((groups, index) => ({ shard: index + 1, groups }));
}

/**
 * Every day's suite leg (unit and SQL), one leg per component shard of the full run, and, on a
 * browser day the runner can hold, one leg per browser shard. The component contracts take CI's
 * own shards, each sized to end well inside a job's timeout (`COMPONENT_SHARD_SECONDS`): in the
 * suite leg they took it to its 45-minute timeout (#1018). On a day past the runner's certificate
 * each area takes a leg of its own.
 */
export function lookaheadLegs(
  days: readonly LookaheadDay[],
  input: {
    sql: string;
    components: readonly LookaheadShard[];
    shards: readonly LookaheadShard[];
    certificateExpiry: Date;
  },
): LookaheadLeg[] {
  return days.flatMap((day) => {
    const name = `${day.date} ${day.label}`;
    const slug = name.replaceAll(' ', '-');
    const long = holdsLongLegs(day, input.certificateExpiry);
    return [
      {
        name: `${name} / Suite`,
        slug: `${slug}-suite`,
        instant: day.instant,
        groups: `unit:all,${input.sql}`,
        browser: false,
      },
      ...(long ? input.components : oneAreaEach(input.components)).map(({ shard, groups }) => ({
        name: `${name} / Components ${shard}`,
        slug: `${slug}-components-${shard}`,
        instant: day.instant,
        groups,
        browser: false,
      })),
      ...(day.browser && long ? input.shards : []).map(({ shard, groups }) => ({
        name: `${name} / Browser ${shard}`,
        slug: `${slug}-browser-${shard}`,
        instant: day.instant,
        groups,
        browser: true,
      })),
    ];
  });
}
