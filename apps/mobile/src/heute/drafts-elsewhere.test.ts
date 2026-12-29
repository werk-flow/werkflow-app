import { describe, expect, test } from 'bun:test';
import { newReportForm } from '../reports/report-form';
import { ANNA } from '../session/fixtures';
import { todayOf } from '../store/fixtures';
import { draftsElsewhere } from './drafts-elsewhere';

const [visit] = todayOf(ANNA).assignments;
if (!visit) throw new Error('The day of the fixtures has no visit.');

describe('the drafts below the visits', () => {
  const stored = (jobId: string, state = 'draft', readable = true) => ({
    reportId: `${jobId} ${state}`,
    jobId,
    form: readable ? newReportForm('a', 'Auftrag 1', new Date(0), null) : null,
    state,
  });
  const today = { day: todayOf(ANNA), noAnswer: null };
  const elsewhere = stored('another job');
  const ready = stored('b', 'ready');
  const held = [stored(visit.jobId), elsewhere, ready, stored('c', 'stopped')];

  test('are those of jobs that are none of today’s, whose Einsatz nobody sees', () => {
    expect(draftsElsewhere(held, today)).toMatchObject([elsewhere, ready]);
    expect(draftsElsewhere(held, { ...today, noAnswer: 'offline' })).toMatchObject([elsewhere, ready]);
    // The banner under the header leads to one that cannot be read.
    expect(draftsElsewhere([stored('d', 'draft', false)], today)).toEqual([]);
  });

  test('are all of them on an empty day and without a day, and none before anything is known', () => {
    const empty = { ...today, day: { ...today.day, assignments: [] } };
    expect(draftsElsewhere(held, empty)).toHaveLength(3);
    expect(draftsElsewhere(held, { day: null, noAnswer: 'failed' })).toHaveLength(3);
    expect(draftsElsewhere(held, { day: null, noAnswer: null })).toEqual([]);
    expect(draftsElsewhere(null, today)).toEqual([]);
  });
});

test('a saved report waiting for signal or an answer stays reachable after its visit leaves today', () => {
  const waiting = ['ready', 'sent'].map((state) => ({
    jobId: 'earlier',
    state,
    form: newReportForm('a', 'Auftrag 1', new Date(0), null),
  }));
  expect(draftsElsewhere(waiting, { day: todayOf(ANNA), noAnswer: null })).toEqual(waiting);
});
