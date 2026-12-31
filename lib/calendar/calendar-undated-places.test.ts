import { expect, test } from 'bun:test';
import { keepPlaces } from './calendar-undated-places';

const jobs = (ids: string) => [...ids].map((id) => ({ id, title: id, customer: null, location: null }));

test.each([
  ['the next job takes a freed place', 'abcdef', 'acdefg', 4, 'aecdfg'],
  ['fewer jobs than places leave no hole', 'abcd', 'acd', 4, 'adc'],
  ['a job that comes back takes its own place again', 'aecdfg', 'abcdef', 4, 'abcdef'],
  ['an unchanged list stays as it is', 'aecdfg', 'acdefg', 4, 'aecdfg'],
  ['a new first job takes the place of the one it pushes out', 'abcdef', 'xabcde', 4, 'abcxde'],
  ['a wider layout adds behind the jobs that show', 'aecdfg', 'acdefg', 6, 'aecdfg'],
  ['the last job leaves an empty queue', 'a', '', 4, ''],
])('%s', (_, before, after, count, places) => {
  expect(
    keepPlaces(jobs(before), jobs(after), count)
      .map(({ id }) => id)
      .join(''),
  ).toBe(places);
});
