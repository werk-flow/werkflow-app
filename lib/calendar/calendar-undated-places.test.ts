import { expect, test } from 'bun:test';
import { nextPlaces, type Places } from './calendar-undated-places';

const jobs = (ids: string) => [...ids].map((id) => ({ id, title: id, customer: null, location: null }));

/** The queue after each read, starting with the list's own order. */
function placesAfter(count: number, first: string, ...reads: string[]): string {
  let places: Places = { order: jobs(first), earlier: jobs(first) };
  for (const read of reads) places = nextPlaces(places, jobs(read), count);
  return places.order.map(({ id }) => id).join('');
}

test.each([
  ['the next job takes a freed place', 4, ['abcdef', 'acdefg'], 'aecdfg'],
  ['fewer jobs than places leave no hole', 4, ['abcd', 'acd'], 'adc'],
  ['an undone job returns to its place in a full queue', 4, ['abcdef', 'acdefg', 'abcdef'], 'abcdef'],
  ['an undone job returns to its place in a short queue', 4, ['abcd', 'acd', 'abcd'], 'abcd'],
  ['a repeated read before the undo changes nothing', 4, ['abcd', 'acd', 'acd', 'abcd'], 'abcd'],
  ['an unchanged list stays as it is', 4, ['abcdef', 'acdefg', 'acdefg'], 'aecdfg'],
  ['a new first job takes the place of the one it pushes out', 4, ['abcdef', 'xabcde'], 'abcxde'],
  ['a wider layout adds behind the jobs that show', 6, ['aecdfg', 'acdefg'], 'aecdfg'],
  ['the last job leaves an empty queue', 4, ['a', ''], ''],
])('%s', (_, count, [first = '', ...reads], places) => {
  expect(placesAfter(count, first, ...reads)).toBe(places);
});
