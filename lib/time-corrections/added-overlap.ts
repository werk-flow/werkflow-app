import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { countsAsTime, sortTimeEntries } from '@/lib/time-tracking/effective-entries';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { correctedEntriesInWindow } from './projection';
import type { TimeCorrectionApplicationProjection } from './types';

type WorkSpan = { start: number; end: number };

/** The entries' work as spans; open work runs until `now`, and a time without its counterpart is no work. */
function workSpans(entries: TimeEntry[], now: number): WorkSpan[] {
  return calculateWorkSessions(entries).flatMap(({ clockIn, clockOut, isOrphan }) =>
    clockIn && !isOrphan
      ? [
          {
            start: Date.parse(clockIn.timestamp),
            end: clockOut ? Date.parse(clockOut.timestamp) : now,
          },
        ]
      : [],
  );
}

/** What is left of the spans outside every span of `taken`. */
function spansOutside(spans: WorkSpan[], taken: readonly WorkSpan[]): WorkSpan[] {
  return taken.reduce(
    (left, { start, end }) =>
      left
        .flatMap((span) => [
          { start: span.start, end: Math.min(span.end, start) },
          { start: Math.max(span.start, end), end: span.end },
        ])
        .filter((span) => span.start < span.end),
    spans,
  );
}

/** The entries that count, in time order, split into blocks: a clock-out or the end of the Berlin day closes one. */
function blocksOf(entries: readonly TimeEntry[]): TimeEntry[][] {
  const blocks: TimeEntry[][] = [];
  for (const entry of sortTimeEntries(entries.filter(countsAsTime))) {
    const block = blocks.at(-1);
    const last = block?.at(-1);
    const isOpen =
      last && last.entryType !== 'clock_out' && entryBusinessDate(last) === entryBusinessDate(entry);
    if (block && isOpen) block.push(entry);
    else blocks.push([entry]);
  }
  return blocks;
}

/** The ids of every block that holds a new, removed, re-timed or re-typed entry, before or after the change. */
function changedBlockIds(before: readonly TimeEntry[], after: readonly TimeEntry[]): Set<string> {
  const placeOf = (entry: TimeEntry) => `${entry.entryType} ${Date.parse(entry.timestamp)}`;
  const places = [before, after].map(
    (entries) => new Map(entries.map((entry) => [entry.id, placeOf(entry)])),
  );
  const isChanged = ({ id }: TimeEntry) => places[0]?.get(id) !== places[1]?.get(id);
  return new Set(
    [before, after]
      .flatMap(blocksOf)
      .filter((block) => block.some(isChanged))
      .flatMap((block) => block.map((entry) => entry.id)),
  );
}

/** The time a corrected fact counts with: the changed blocks, the other entered time or the stamped time. */
type TimeOwner = 'changed' | 'entered' | 'stamped';

/** Whose time each correction corrects, by the entries it goes back to through the corrections before it. */
function correctionOwners(
  applications: readonly TimeCorrectionApplicationProjection[],
  changedIds: ReadonlySet<string>,
): (applicationId: string | null | undefined) => TimeOwner {
  const byId = new Map(applications.map((application) => [application.applicationId, application]));
  const enteredSources = (applicationId: string, seen: ReadonlySet<string>): string[] =>
    seen.has(applicationId)
      ? []
      : (byId.get(applicationId)?.sources ?? []).flatMap((source) => {
          if (source.kind === 'legacy_entry') return [source.id];
          if (source.kind !== 'correction_application') return [];
          return enteredSources(source.id, new Set([...seen, applicationId]));
        });
  return (applicationId) => {
    const sources = applicationId ? enteredSources(applicationId, new Set()) : [];
    if (sources.length === 0) return 'stamped';
    return sources.some((id) => changedIds.has(id)) ? 'changed' : 'entered';
  };
}

/**
 * Whether a direct change of a person's time entries on one day counts time
 * twice that it did not count twice before: work it adds lies on stamped work,
 * on another entered block or on an approved correction. An overlap that was
 * there before may stay, shrink or go, and spans that only touch do not overlap.
 *
 * All time is read as the week reads it, with the approved corrections
 * applied. A corrected fact counts with the time it corrects, so a correction
 * that stores one boundary still pairs with the other one.
 */
export function addsWorkOnStampedTime(day: {
  userId: string;
  organizationId: string;
  window: { fromMs: number; toMs: number };
  before: readonly TimeEntry[];
  after: readonly TimeEntry[];
  stamped: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  now: number;
}): boolean {
  const changedIds = changedBlockIds(day.before, day.after);
  const ownerOf = correctionOwners(day.applications, changedIds);
  // Every reading applies all corrections and keeps the facts of its own time.
  const work = (entries: readonly TimeEntry[], owner: TimeOwner) =>
    workSpans(
      correctedEntriesInWindow(entries, day.applications, day.organizationId, day.window).filter(
        (entry) =>
          entry.userId === day.userId &&
          (!entry.correctionApplicationId || ownerOf(entry.correctionApplicationId) === owner),
      ),
      day.now,
    );
  const changed = (entries: readonly TimeEntry[]) =>
    work(
      entries.filter((entry) => changedIds.has(entry.id)),
      'changed',
    );
  const taken = [
    ...work(
      day.after.filter((entry) => !changedIds.has(entry.id)),
      'entered',
    ),
    ...work(day.stamped, 'stamped'),
  ];
  return spansOutside(changed(day.after), changed(day.before)).some((added) =>
    taken.some((span) => added.start < span.end && span.start < added.end),
  );
}
