import { describe, expect, test } from 'bun:test';
import { readUpright, type OsdReading, type Rotation } from './orientation';
import type { ExtractedWord, Page } from './types';

// The rotation choice for photos and scans, without Tesseract: each fake
// reading stands for what Tesseract gives at one rotation. A page read on its
// side has confident words whose boxes are taller than wide.

const word = (text: string, confidence: number, shape: 'upright' | 'sideways'): ExtractedWord => ({
  text,
  box: shape === 'upright' ? [0, 0, 120, 30] : [0, 0, 30, 120],
  confidence,
});

const pageOf = (words: readonly ExtractedWord[]): Page => ({
  number: 1,
  width: 2480,
  height: 3508,
  blocks: [{ lines: [{ words: [...words] }] }],
  ocr: null,
});

const many = (count: number, confidence: number, shape: 'upright' | 'sideways') =>
  Array.from({ length: count }, () => word('Heizkörper', confidence, shape));

const UPRIGHT = pageOf(many(30, 92, 'upright'));
const SIDEWAYS = pageOf(many(30, 92, 'sideways'));
const UPSIDE_DOWN = pageOf(many(30, 35, 'upright'));
const EMPTY = pageOf([]);

type Failure = { ok: false; step: 'tesseract' | 'imagemagick'; exitCode: number | null };

/** A reader that gives `pages` per rotation and contrast and records each call. */
function fakeReader(pages: (rotation: Rotation, contrastRaised: boolean) => Page) {
  const calls: string[] = [];
  const read = (rotation: Rotation, contrastRaised: boolean): { ok: true; page: Page } | Failure => {
    calls.push(`${rotation}${contrastRaised ? '+' : ''}`);
    return { ok: true, page: pages(rotation, contrastRaised) };
  };
  return { calls, read };
}

/** A page lying with its top at `top` reads upright once turned by `(360 - top) % 360`. */
const lyingAt = (top: Rotation) => (rotation: Rotation) => {
  const turned = (top + rotation) % 360;
  return turned === 0 ? UPRIGHT : turned === 180 ? UPSIDE_DOWN : SIDEWAYS;
};

describe('structure probe rotation choice', () => {
  const SURE = { rotation: 0, rotationConfidence: 9.5 };
  const callsFor = (osd: OsdReading | null, page: Page) => {
    const { calls, read } = fakeReader(() => page);
    readUpright(osd, read);
    return calls.length;
  };

  test('only confident words of three or more letters or digits count, and only when their box is upright', () => {
    const noise = [word('m²', 95, 'upright'), word('Einheit', 40, 'upright'), word('—', 95, 'upright')];
    expect(callsFor(SURE, pageOf([...many(20, 92, 'upright'), ...noise]))).toBe(1);
    expect(callsFor(SURE, pageOf([...many(19, 92, 'upright'), ...noise, ...noise, ...noise]))).toBe(8);
    expect(callsFor(SURE, pageOf([...many(25, 92, 'upright'), ...many(26, 92, 'sideways')]))).toBe(4);
    expect(callsFor(SURE, pageOf([...many(25, 92, 'upright'), ...many(25, 92, 'sideways')]))).toBe(1);
  });

  test('OSD stands only when it answered with a confidence of 2 or more', () => {
    expect(callsFor(SURE, UPRIGHT)).toBe(1);
    expect(callsFor({ rotation: 0, rotationConfidence: 2 }, UPRIGHT)).toBe(1);
    expect(callsFor(null, UPRIGHT)).toBe(4);
    expect(callsFor({ rotation: 0, rotationConfidence: null }, UPRIGHT)).toBe(4);
    expect(callsFor({ rotation: 0, rotationConfidence: 1.9 }, UPRIGHT)).toBe(4);
  });

  test('between equal counts of upright words the higher mean confidence wins, then OSD’s rotation', () => {
    const sharper = pageOf([...many(25, 92, 'upright'), word('xx', 99, 'upright')]);
    const duller = pageOf([...many(25, 92, 'upright'), word('xx', 10, 'upright')]);
    const tied = fakeReader((rotation) => (rotation === 0 ? duller : rotation === 90 ? sharper : EMPTY));
    const sharperWins = readUpright(null, tied.read);
    expect(sharperWins.ok && sharperWins.page.ocr?.rotation).toBe(90);
    const same = readUpright({ rotation: 270, rotationConfidence: 1 }, fakeReader(() => UPRIGHT).read);
    expect(same.ok && same.page.ocr).toMatchObject({ rotation: 270, rotationConfidence: 1 });
    // A plain reading at 90° and a contrast-raised one at OSD's 270° tie: OSD's rotation wins across both rounds.
    const thin = pageOf([word('Datum', 90, 'upright')]);
    const acrossRounds = readUpright(
      { rotation: 270, rotationConfidence: 1 },
      fakeReader((rotation, contrastRaised) => (rotation === (contrastRaised ? 270 : 90) ? thin : EMPTY))
        .read,
    );
    expect(acrossRounds.ok && acrossRounds.page.ocr).toEqual({
      rotation: 270,
      rotationConfidence: 1,
      rotationChosenBy: 'trial',
      contrast: 'raised',
    });
  });

  test('a confident OSD answer with an upright reading is read once and recorded as OSD’s', () => {
    const { calls, read } = fakeReader(lyingAt(90));
    const result = readUpright({ rotation: 270, rotationConfidence: 10.8 }, read);
    expect(calls).toEqual(['270']);
    expect(result.ok && result.page.ocr).toEqual({
      rotation: 270,
      rotationConfidence: 10.8,
      rotationChosenBy: 'osd',
      contrast: 'unchanged',
    });
  });

  for (const [top, upright] of [
    [0, 0],
    [90, 270],
    [180, 180],
    [270, 90],
  ] as const) {
    test(`a page lying at ${top}° that OSD reports as 0° is read in all four rotations and turned by ${upright}°`, () => {
      const { calls, read } = fakeReader(lyingAt(top));
      const result = readUpright({ rotation: 0, rotationConfidence: top === 0 ? 1.1 : 6 }, read);
      expect(calls).toEqual(['0', '90', '180', '270']);
      expect(result.ok && result.page).toMatchObject({
        blocks: UPRIGHT.blocks,
        ocr: { rotation: upright, rotationChosenBy: 'trial', contrast: 'unchanged' },
      });
      expect(result.ok && result.page.ocr?.rotationConfidence).toBe(top === 0 ? 1.1 : null);
    });
  }

  test('when OSD fails and no rotation reads, the four are read again with the contrast raised', () => {
    const { calls, read } = fakeReader((rotation, contrastRaised) =>
      contrastRaised ? lyingAt(270)(rotation) : EMPTY,
    );
    const result = readUpright(null, read);
    expect(calls).toEqual(['0', '90', '180', '270', '0+', '90+', '180+', '270+']);
    expect(result.ok && result.page.ocr).toEqual({
      rotation: 90,
      rotationConfidence: null,
      rotationChosenBy: 'trial',
      contrast: 'raised',
    });
  });

  test('a page that reads at none of the eight keeps OSD’s rotation and its empty reading', () => {
    const { read } = fakeReader(() => EMPTY);
    const result = readUpright({ rotation: 180, rotationConfidence: 0.4 }, read);
    expect(result.ok && result.page.ocr).toEqual({
      rotation: 180,
      rotationConfidence: 0.4,
      rotationChosenBy: 'trial',
      contrast: 'unchanged',
    });
  });

  test('the same confidences in another order tie and OSD’s rotation wins; a mean higher in the fourth decimal wins', () => {
    const scores = [80, 90.003, 89.999, 90];
    const reading = (order: readonly number[]) =>
      pageOf(order.map((confidence) => word('Datum', confidence, 'upright')));
    const result = readUpright(
      { rotation: 0, rotationConfidence: 4 },
      fakeReader((rotation, contrastRaised) =>
        contrastRaised || rotation > 90 ? EMPTY : reading(rotation === 0 ? scores : scores.toReversed()),
      ).read,
    );
    expect(result.ok && result.page.ocr?.rotation).toBe(0);
    // A higher mean in the fourth decimal still wins.
    const closer = readUpright(
      { rotation: 0, rotationConfidence: 4 },
      fakeReader((rotation, contrastRaised) =>
        contrastRaised || rotation > 90
          ? EMPTY
          : reading(rotation === 0 ? [90.000504, 89.999512] : [90.000488, 90.000488]),
      ).read,
    );
    expect(closer.ok && closer.page.ocr?.rotation).toBe(90);
  });

  test('a failed read with the contrast raised keeps the best plain reading and records the failure', () => {
    const failure: Failure = { ok: false, step: 'imagemagick', exitCode: 1 };
    const thin = pageOf([word('Angebot', 96, 'upright')]);
    const calls: string[] = [];
    const result = readUpright(null, (rotation, contrastRaised) => {
      calls.push(`${rotation}${contrastRaised ? '+' : ''}`);
      if (contrastRaised) return failure;
      return { ok: true, page: rotation === 270 ? thin : EMPTY };
    });
    expect(calls).toEqual(['0', '90', '180', '270', '0+']);
    expect(result.ok && result.page).toMatchObject({
      blocks: thin.blocks,
      ocr: { rotation: 270, rotationChosenBy: 'trial', contrast: 'failed' },
    });
    // A good raised reading before the failure does not count: the round is incomplete.
    const raisedThenFailed = readUpright(null, (rotation, contrastRaised) =>
      contrastRaised && rotation === 90
        ? failure
        : { ok: true, page: contrastRaised ? UPRIGHT : rotation === 270 ? thin : EMPTY },
    );
    expect(raisedThenFailed.ok && raisedThenFailed.page).toMatchObject({
      blocks: thin.blocks,
      ocr: { rotation: 270, rotationChosenBy: 'trial', contrast: 'failed' },
    });
  });

  test('a failed plain read ends the page with its failure', () => {
    const failure: Failure = { ok: false, step: 'tesseract', exitCode: 1 };
    const calls: Rotation[] = [];
    const result = readUpright(null, (rotation) => {
      calls.push(rotation);
      return rotation === 180 ? failure : { ok: true, page: EMPTY };
    });
    expect(result).toEqual(failure);
    expect(calls).toEqual([0, 90, 180]);
  });
});
