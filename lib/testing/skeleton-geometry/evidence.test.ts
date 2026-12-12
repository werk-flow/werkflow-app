// Rule test: only breaches witnessed exclusively inside an optional server fallback may disappear.
import { expect, test } from 'bun:test';
import { skeletonEvidence } from './evidence';
import type { LoadingFrame } from './geometry';

const box = { x: 0, y: 0, width: 172, height: 100 };
const ready: LoadingFrame = { headerRetained: true, parts: { body: box }, skeletons: {} };
const client = { ...ready, skeletons: { body: [box] }, skeletonNodes: { body: [2] } };
const server = {
  ...client,
  parts: { body: { ...box, width: 300 } },
  skeletons: { body: [{ ...box, width: 300 }] },
  skeletonNodes: { body: [1] },
  serverFallbackParts: ['body'],
  serverFallbackNodes: [1],
};

test('a late optional server frame proves the geometry and replacement provenance', () => {
  expect(
    skeletonEvidence({
      loading: ready,
      ready,
      frames: [server, client, ready],
      missingFrame: true,
      tab: false,
    }),
  ).toEqual({
    breaches: ['geometry:body', 'loading:missing-page-skeleton', 'replacement:body'],
    mayAppear: ['geometry:body', 'replacement:body'],
  });
});

test('a mandatory witness keeps the same key exact, even beside optional server frames', () => {
  const different = { ...client, parts: server.parts, skeletons: server.skeletons };
  const evidence = skeletonEvidence({
    loading: ready,
    ready,
    frames: [server, different, client, ready],
    missingFrame: true,
    tab: false,
  });
  expect(evidence.mayAppear).toEqual([]);
  expect(evidence.breaches).toContain('geometry:body');
  expect(evidence.breaches).toContain('replacement:body');
});

test('a held fallback, an unmarked frame and incomplete provenance cannot acquire optional status', () => {
  for (const missingFrame of [true, false]) {
    const frame = { ...server, serverFallbackParts: [], serverFallbackNodes: [] };
    expect(
      skeletonEvidence({ loading: frame, ready, frames: [frame, client], missingFrame, tab: false })
        .mayAppear,
    ).toEqual([]);
  }
  expect(
    skeletonEvidence({ loading: server, ready, frames: [server, client], missingFrame: false, tab: false })
      .mayAppear,
  ).toEqual([]);
  expect(() =>
    skeletonEvidence({
      loading: ready,
      ready,
      frames: [{ ...server, incompleteFallback: true }],
      missingFrame: true,
      tab: false,
    }),
  ).toThrow('provenance cannot be attributed');
});

test('an untagged ancestor of server skeletons cannot be guessed optional', () => {
  const uncertain = { ...server, serverFallbackParts: [], uncertainServerParts: ['body'] };
  expect(() =>
    skeletonEvidence({ loading: ready, ready, frames: [uncertain, client], missingFrame: true, tab: false }),
  ).toThrow('without its owning element');
  const mandatory = { ...client, parts: server.parts, skeletons: server.skeletons };
  expect(
    skeletonEvidence({
      loading: ready,
      ready,
      frames: [uncertain, mandatory, client],
      missingFrame: true,
      tab: false,
    }).mayAppear,
  ).not.toContain('geometry:body');
});
