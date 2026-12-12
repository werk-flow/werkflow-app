// Rule test: loading frames hold geometry within 8 px and never replace a region's skeleton layout.
import { expect, test } from 'bun:test';
import {
  changingSkeletons,
  movedSkeletons,
  frameBreaches,
  skeletonFrameBreaches,
  type LoadingFrame,
} from './geometry';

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

test('one skeleton may disappear, but an intermediate different fallback fails even if the first returns', () => {
  const different = { ...frame, skeletons: { body: [{ ...box, width: 400 }] } };
  expect(changingSkeletons([frame, frame, { ...frame, skeletons: {} }])).toEqual([]);
  expect(changingSkeletons([frame, different, frame])).toEqual(['body']);
  expect(changingSkeletons([frame, { ...frame, skeletons: { body: [box, box] } }])).toEqual(['body']);
});

test('independent regions can finish in any order', () => {
  const second = { ...frame, skeletons: { other: [box] } };
  expect(
    changingSkeletons([frame, { ...frame, skeletons: { ...frame.skeletons, ...second.skeletons } }, second]),
  ).toEqual([]);
});

test('only a region with varying list rows ignores height; its position and width stay bounded', () => {
  const listFrame = { ...frame, parts: { 'content:0': box } };
  const taller = { ...listFrame, parts: { 'content:0': { ...box, height: box.height + 40 } } };
  expect(frameBreaches(listFrame, taller)).toEqual(['content:0']);
  const rows = { ...taller, rowCountDependentParts: ['content:0'] };
  expect(frameBreaches(listFrame, rows)).toEqual([]);
  expect(frameBreaches(rows, listFrame)).toEqual([]);
  expect(
    frameBreaches(listFrame, { ...rows, parts: { 'content:0': { ...box, width: box.width + 40 } } }),
  ).toEqual(['content:0']);
});

test('a single late skeleton is compared with its settled region; unrelated ready regions are ignored', () => {
  const ready: LoadingFrame = {
    headerRetained: true,
    parts: { 'content:0': box, 'content:1': box },
    skeletons: {},
  };
  const late = {
    ...ready,
    parts: { 'content:0': { ...box, width: 100 }, 'content:1': { ...box, width: 100 } },
    skeletons: { 'content:0': [box] },
  };
  expect(frameBreaches(ready, ready)).toEqual([]);
  expect(changingSkeletons([ready, late, ready])).toEqual([]);
  expect(skeletonFrameBreaches([ready, late, ready], ready)).toEqual(['content:0']);
});

test('settling sibling skeletons do not replace the surviving nodes, even when they move together', () => {
  const before = {
    ...frame,
    skeletons: { body: [box, { ...box, y: 180 }, { ...box, y: 240 }] },
    skeletonNodes: { body: [1, 2, 3] },
  };
  const after = {
    ...frame,
    skeletons: {
      body: [
        { ...box, y: 280 },
        { ...box, y: 340 },
      ],
    },
    skeletonNodes: { body: [2, 3] },
  };
  expect(changingSkeletons([before, after])).toEqual([]);
  expect(movedSkeletons([before, after])).toEqual(['body']);
  expect(movedSkeletons([before, { ...after, skeletons: { body: before.skeletons.body.slice(1) } }])).toEqual(
    [],
  );
  expect(changingSkeletons([before, { ...after, skeletonNodes: { body: [4, 5] } }])).toEqual(['body']);
  expect(
    changingSkeletons([
      before,
      {
        ...after,
        skeletons: {
          body: [
            { ...box, y: 280, width: 400 },
            { ...box, y: 340 },
          ],
        },
      },
    ]),
  ).toEqual(['body']);
});
