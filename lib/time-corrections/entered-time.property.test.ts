import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { MINUTE_MS, correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { enteredTimeThatCounts } from './entered-time';
import type { TimeCorrectionApplicationProjection } from './types';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Calendar edits": the order of a day is checked on the time that counts, with the approved
// corrections applied. The expected time is known from how each block was drawn.

const DAY_START = Date.parse('2026-07-14T22:00:00.000Z');
const DAY_END = Date.parse('2026-07-15T21:59:59.999Z');

/** One approved correction of a whole block: its new place, its deletion, or its gift to a colleague. */
type Step = { kind: 'moved' | 'deleted' | 'given'; start: number; length: number };
type Block = { clocked: boolean; start: number; length: number; steps: Step[] };

const span = { start: fc.integer({ min: 0, max: 20 * 60 }), length: fc.integer({ min: 1, max: 180 }) };
const blocksArbitrary: fc.Arbitrary<Block[]> = fc.array(
  fc.record({
    clocked: fc.boolean(),
    ...span,
    steps: fc.array(
      fc.record({ kind: fc.constantFrom('moved' as const, 'deleted' as const, 'given' as const), ...span }),
      { maxLength: 3 },
    ),
  }),
  { minLength: 1, maxLength: 5 },
);

const at = (minute: number) => DAY_START + minute * MINUTE_MS;
const BOUNDARIES = ['clock_in', 'clock_out'] as const;
type Span = Pick<Step, 'start' | 'length'>;
const instantOf = ({ start, length }: Span, boundary: (typeof BOUNDARIES)[number]) =>
  at(boundary === 'clock_in' ? start : start + length);
const placesOf = (time: Span) =>
  BOUNDARIES.map((boundary) => `${boundary} ${new Date(instantOf(time, boundary)).toISOString()}`);

/** The corrections of a block, each of the one before it. */
const correctionsOf = ({ clocked, steps }: Block, index: number): TimeCorrectionApplicationProjection[] =>
  steps.map((step, order) => ({
    applicationId: `correction-${index}-${order}`,
    requestId: `request-${index}-${order}`,
    appliedAt: `2026-07-16T1${order}:00:00.000Z`,
    appliedBy: 'reviewer',
    sourceFingerprint: '',
    sources:
      order > 0
        ? [{ kind: 'correction_application', id: `correction-${index}-${order - 1}`, version: 'v1' }]
        : clocked
          ? [{ kind: 'canonical_segment', id: `segment-${index}`, version: 'v1' }]
          : BOUNDARIES.map((boundary) => ({
              kind: 'legacy_entry',
              id: `${index}-${boundary}`,
              version: 'v1',
            })),
    snapshot: {
      schemaVersion: 1,
      facts:
        step.kind === 'deleted'
          ? []
          : BOUNDARIES.map((boundary) =>
              correctionFact(`fact-${index}-${order}-${boundary}`, boundary, instantOf(step, boundary), {
                userId: step.kind === 'given' ? 'colleague' : 'person',
              }),
            ),
    },
  }));

test('an entered block counts where its last correction put it, and a clocked one never counts as entered', () => {
  fc.assert(
    fc.property(blocksArbitrary, (blocks) => {
      const applications = blocks.flatMap(correctionsOf);
      const day = { window: { fromMs: DAY_START, toMs: DAY_END }, stamped: [], applications };
      // A change of two days reads a correction that touches both on each of them.
      const entered = enteredTimeThatCounts({ organizationId: 'org', userId: 'person' }, [day, day]);
      const recorded = blocks.flatMap((block, index) =>
        block.clocked
          ? []
          : BOUNDARIES.map((boundary) =>
              recordedEntry(`${index}-${boundary}`, boundary, instantOf(block, boundary)),
            ),
      );
      const expected = blocks
        .filter(({ clocked }) => !clocked)
        .flatMap((block) => {
          const last = block.steps.at(-1);
          if (!last) return placesOf(block);
          return last.kind === 'moved' ? placesOf(last) : [];
        });
      expect(
        entered
          .counted(recorded)
          .map(({ entryType, timestamp }) => `${entryType} ${timestamp}`)
          .toSorted(),
      ).toEqual(expected.toSorted());
      for (const [index, { clocked, steps }] of blocks.entries())
        if (!clocked)
          for (const boundary of BOUNDARIES)
            expect(entered.isReplaced(`${index}-${boundary}`)).toBe(steps.length > 0);
    }),
  );
});
