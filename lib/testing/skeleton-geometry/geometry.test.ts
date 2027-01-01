// Rule test: loading frames hold geometry within 8 px of the settled page.
import { expect, test } from 'bun:test';
import { frameBreaches, type LoadingFrame } from './geometry';

const box = { x: 24, y: 80, width: 800, height: 48 };
const frame: LoadingFrame = { headerRetained: true, parts: { header: box }, skeletons: { body: [box] } };

test('the same frame and an 8 px change pass; a larger move or a missing part fails', () => {
  expect(frameBreaches(frame, frame)).toEqual([]);
  expect(frameBreaches(frame, { ...frame, parts: { header: { ...box, x: 32 } } })).toEqual([]);
  for (const edge of ['x', 'y', 'width', 'height']) {
    expect(frameBreaches(frame, { ...frame, parts: { header: { ...box, [edge]: 1000 } } })).toEqual([
      'header',
    ]);
  }
  expect(frameBreaches(frame, { ...frame, parts: {} })).toEqual(['header']);
  expect(frameBreaches({ ...frame, parts: {} }, frame)).toEqual(['header']);
});

test('only a region with varying list rows ignores height; its position and width stay bounded', () => {
  const listFrame = { ...frame, parts: { 'content:0': box } };
  const taller = { ...listFrame, parts: { 'content:0': { ...box, height: box.height + 40 } } };
  expect(frameBreaches(listFrame, taller)).toEqual(['content:0']);
  const rows = { ...taller, rowCountDependentParts: ['content:0'] };
  expect(frameBreaches(listFrame, rows)).toEqual([]);
  expect(frameBreaches(rows, listFrame)).toEqual([]);
  for (const edge of ['x', 'y', 'width'] as const) {
    const moved = {
      ...rows,
      parts: { 'content:0': { ...taller.parts['content:0'], [edge]: box[edge] + 40 } },
    };
    expect(frameBreaches(listFrame, moved)).toEqual(['content:0']);
  }
});
