import type { OcrPage, Page } from './types';

// Which way up a photo or scan is read. Tesseract's orientation detection
// (OSD) answers first. When it fails, is unsure, or its reading finds few
// upright words, all four rotations are read and the one with the most
// confident upright words wins; if even that finds few, the four are read
// again with the contrast raised. Tesseract reads a page lying on its side
// with confidence too, but every word box is then taller than wide, so only
// words at least as wide as tall count.

const ROTATIONS = [0, 90, 180, 270] as const;

/** A clockwise turn in degrees, as Tesseract's `Rotate:` and ImageMagick's `-rotate` give it. */
export type Rotation = (typeof ROTATIONS)[number];

export type OsdReading = Pick<OcrPage, 'rotation' | 'rotationConfidence'>;

// Tesseract's own docs call an orientation confidence below about 2 a guess.
const MIN_OSD_CONFIDENCE = 2;
// The owner's run read sideways photos with no rotation; a reading with fewer
// upright words than this is checked against the other three.
const MIN_UPRIGHT_WORDS = 20;
// Tesseract's word confidence (0–100) above which a word counts.
const CONFIDENT_WORD = 60;
// Shorter words („3“, „m²“) are taller than wide even upright.
const MIN_SHAPED_LENGTH = 3;

type ReadingScore = { uprightWords: number; sidewaysWords: number; meanConfidence: number };

/** Confident words of three or more letters or digits, by whether their box is upright or on its side. */
function scoreReading(page: Page): ReadingScore {
  const words = page.blocks.flatMap((block) => block.lines.flatMap((line) => line.words));
  const confidences = words.flatMap((word) => (word.confidence === null ? [] : [word.confidence]));
  const shaped = words.filter(
    (word) =>
      (word.confidence ?? 0) >= CONFIDENT_WORD &&
      (word.text.match(/[\p{L}\p{N}]/gu) ?? []).length >= MIN_SHAPED_LENGTH,
  );
  const upright = shaped.filter(({ box }) => box[2] - box[0] >= box[3] - box[1]).length;
  return {
    uprightWords: upright,
    sidewaysWords: shaped.length - upright,
    // Summed in whole millionths, Tesseract's TSV precision, so the same
    // confidences in another order give the same mean and none is rounded away.
    meanConfidence:
      confidences.length === 0
        ? 0
        : confidences.reduce((sum, value) => sum + Math.round(value * 1_000_000), 0) /
          confidences.length /
          1_000_000,
  };
}

/** True when OSD's answer cannot be taken as it is: it failed, it is unsure, or its reading lies sideways or is thin. */
function needsRotationTrial(osd: OsdReading | null, score: ReadingScore): boolean {
  return (
    osd === null ||
    osd.rotationConfidence === null ||
    osd.rotationConfidence < MIN_OSD_CONFIDENCE ||
    score.uprightWords < MIN_UPRIGHT_WORDS ||
    score.sidewaysWords > score.uprightWords
  );
}

type Reading = { rotation: Rotation; contrastRaised: boolean; page: Page; score: ReadingScore };

/**
 * The reading with the most confident upright words, then the higher mean
 * confidence, then OSD's rotation; on a full tie the earlier one.
 */
function bestReading(readings: readonly [Reading, ...Reading[]], osdRotation: Rotation): Reading {
  const better = (reading: Reading, best: Reading) =>
    reading.score.uprightWords !== best.score.uprightWords
      ? reading.score.uprightWords > best.score.uprightWords
      : reading.score.meanConfidence !== best.score.meanConfidence
        ? reading.score.meanConfidence > best.score.meanConfidence
        : reading.rotation === osdRotation && best.rotation !== osdRotation;
  return readings.reduce((best, reading) => (better(reading, best) ? reading : best));
}

const asRotation = (degrees: number | undefined): Rotation =>
  ROTATIONS.find((rotation) => rotation === degrees) ?? 0;

type ReadResult<F> = { ok: true; page: Page } | F;

/**
 * Reads one page upright. `read` gives the page's words turned by `rotation`,
 * with the contrast raised or not. A failed plain read ends the page with its
 * failure. A failed read with the contrast raised (ImageMagick can run out of
 * memory on a large photo) ends only that round, and the page records it.
 */
export function readUpright<F extends { ok: false }>(
  osd: OsdReading | null,
  read: (rotation: Rotation, contrastRaised: boolean) => ReadResult<F>,
): ReadResult<F> {
  const osdRotation = asRotation(osd?.rotation);
  const first = read(osdRotation, false);
  if (!first.ok) return first;
  const readings: [Reading, ...Reading[]] = [
    { rotation: osdRotation, contrastRaised: false, page: first.page, score: scoreReading(first.page) },
  ];
  const trial = needsRotationTrial(osd, readings[0].score);
  let contrastFailed = false;
  for (const contrastRaised of trial ? [false, true] : []) {
    if (contrastRaised && bestReading(readings, osdRotation).score.uprightWords >= MIN_UPRIGHT_WORDS) break;
    const round: Reading[] = [];
    for (const rotation of ROTATIONS) {
      if (rotation === osdRotation && !contrastRaised) continue;
      const result = read(rotation, contrastRaised);
      if (!result.ok && !contrastRaised) return result;
      if (!result.ok) {
        contrastFailed = true;
        break;
      }
      round.push({ rotation, contrastRaised, page: result.page, score: scoreReading(result.page) });
    }
    // A contrast round counts only whole: the reading it lost might have won.
    if (!contrastFailed) readings.push(...round);
  }
  const chosen = bestReading(readings, osdRotation);
  return {
    ok: true,
    page: {
      ...chosen.page,
      ocr: {
        rotation: chosen.rotation,
        rotationConfidence: chosen.rotation === osdRotation ? (osd?.rotationConfidence ?? null) : null,
        rotationChosenBy: trial ? 'trial' : 'osd',
        contrast: chosen.contrastRaised ? 'raised' : contrastFailed ? 'failed' : 'unchanged',
      },
    },
  };
}
