// Corrections of the entries that a live night shift has at 00:00 (werk-flow/werkflow-planning#1134),
// filed as the history's dialog files them, in the world of `running-time-correction-world.ts`. Prints
// as JSON for each case the server's refusal, or what the week lists after the approval.
import assert from 'node:assert/strict';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import type { TimeEntryType } from '@/lib/time-tracking/types';
import { entryCorrectionTarget } from '@/lib/time-corrections/entry-source';
import {
  approveLatest,
  as,
  at,
  boundary,
  clock,
  goTo,
  minutes,
  onThePhone,
  onTheWeb,
  startCase,
  weekEntries,
  type Submission,
} from './running-time-correction-world';

const wallTime = (value: string) => {
  const wall = formatBerlinLocalDateTime(value);
  return `${wall.startsWith('2026-11-04') ? '' : '+'}${wall.slice(11, 16)}`;
};

/** Work from 20:00 to 04:00. */
async function night() {
  startCase();
  await clock('20:00', 'start', 'work');
  await clock('28:00', 'end');
  goTo('30:00');
}
/** The same night with a break from 23:30 to 00:30. */
async function nightWithBreak() {
  startCase();
  await clock('20:00', 'start', 'work');
  await clock('23:30', 'switch', 'break');
  await clock('24:30', 'switch', 'work');
  await clock('28:00', 'end');
  goTo('30:00');
}

type Entry = readonly [type: TimeEntryType, time: string];
type Source = Submission['source'];

/** The answer to a new time for one entry of the week; `source` changes what the dialog names. */
async function move(
  play: () => Promise<void>,
  [type, time]: Entry,
  to: string,
  source: (named: Source) => Source = (named) => named,
  file = onTheWeb,
) {
  await play();
  const entry = (await weekEntries()).find(
    ({ entryType, timestamp }) => entryType === type && Date.parse(timestamp) === Date.parse(at(time)),
  );
  assert.ok(entry, `the week lists no ${type} at ${time}`);
  as('employee');
  const answer = await file({
    kind: 'edit',
    source: source(entryCorrectionTarget(entry)),
    proposedFacts: [boundary(type, to)],
  });
  if (answer !== 'accepted') return answer;
  assert.equal(await approveLatest(), 'approved');
  const { week, zeitkonto } = await minutes();
  assert.deepEqual(zeitkonto, week);
  return {
    ...week,
    entries: (await weekEntries()).map(({ entryType, timestamp }) => `${wallTime(timestamp)} ${entryType}`),
  };
}

/** What a page sends that was open before the server knew the opened entry's time. */
const fromAnOldPage = (named: Source): Source => named && { kind: named.kind, id: named.id };
const recordedElsewhere = (named: Source): Source => named && { ...named, originalTimestamp: at('24:15') };

const cases = {
  'the end at 00:00 stays': await move(night, ['clock_out', '24:00'], '24:00'),
  'the start at 00:00 stays': await move(night, ['clock_in', '24:00'], '24:00'),
  'the end at 00:00 moves to 23:30': await move(night, ['clock_out', '24:00'], '23:30'),
  'the start at 00:00 moves to 00:30': await move(night, ['clock_in', '24:00'], '24:30'),
  'the start at 00:00 moves to 23:30': await move(night, ['clock_in', '24:00'], '23:30'),
  'the last end moves to 00:00': await move(night, ['clock_out', '28:00'], '24:00'),
  'the first start moves to 21:00': await move(night, ['clock_in', '20:00'], '21:00'),
  'the end of the break at 00:00 stays': await move(nightWithBreak, ['break_end', '24:00'], '24:00'),
  'the end of the break at 00:30 moves to 00:40': await move(nightWithBreak, ['break_end', '24:30'], '24:40'),
  'an old page keeps the end at 00:00': await move(night, ['clock_out', '24:00'], '24:00', fromAnOldPage),
  'an old page keeps the start at 00:00': await move(night, ['clock_in', '24:00'], '24:00', fromAnOldPage),
  'an old page keeps the last end': await move(night, ['clock_out', '28:00'], '28:00', fromAnOldPage),
  'an old page moves the last end to 03:00': await move(
    night,
    ['clock_out', '28:00'],
    '27:00',
    fromAnOldPage,
  ),
  'the opened entry has another time now': await move(
    night,
    ['clock_out', '24:00'],
    '23:30',
    recordedElsewhere,
  ),
  'the phone keeps the end at 00:00': await move(
    night,
    ['clock_out', '24:00'],
    '24:00',
    undefined,
    onThePhone,
  ),
};

process.stdout.write(JSON.stringify(cases));
