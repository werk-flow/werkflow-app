import { MeasurementFailure, observeDuringMutation, type LiveObservation } from '../live-observation';
import { expect, test } from 'bun:test';
import { retryBeforeSubmit } from './retry-before-submit';

test('never retries a submit which writes before its acknowledgement fails', async () => {
  let writes = 0;
  let preparations = 0;
  const failure = new Error('Response lost after commit');
  await expect(
    retryBeforeSubmit({
      prepare: async () => {
        preparations += 1;
      },
      canRetryPreparation: async () => true,
      submit: async () => {
        writes += 1;
        throw failure;
      },
    }),
  ).rejects.toBe(failure);
  expect(writes).toBe(1);
  expect(preparations).toBe(1);
});

test('a failed preparation is not repeated while its dialog is still open', async () => {
  const failure = new Error('Validation control missing');
  let preparations = 0;
  await expect(
    retryBeforeSubmit({
      prepare: async () => {
        preparations += 1;
        throw failure;
      },
      canRetryPreparation: async () => false,
      submit: async () => {},
    }),
  ).rejects.toBe(failure);
  expect(preparations).toBe(1);
});

test('a vanished dialog cannot retry a failed measured opening or hide it behind a fast retry', async () => {
  const original = new Error('Dialog disappeared before its controls were ready');
  let clock = 0;
  let preparations = 0;
  let retryChecks = 0;
  let submissions = 0;
  const records: LiveObservation[] = [];
  const outcome = await retryBeforeSubmit({
    prepare: async () => {
      preparations += 1;
      await observeDuringMutation({
        targetMs: 5000,
        now: () => clock,
        mutation: async (beforeOpen) => {
          beforeOpen();
        },
        observe: async () => {
          clock = 15_000;
          throw original;
        },
        record: (measurement) => {
          records.push(measurement);
        },
      });
    },
    canRetryPreparation: async () => {
      retryChecks += 1;
      return true; // The old vanished-dialog condition would permit a retry.
    },
    submit: async () => {
      submissions += 1;
    },
  }).then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(outcome).toBeInstanceOf(MeasurementFailure);
  if (outcome instanceof MeasurementFailure) {
    expect(outcome.cause).toBe(original);
    expect(outcome.message).toContain(original.message);
  }
  expect(preparations).toBe(1);
  expect(retryChecks).toBe(0);
  expect(submissions).toBe(0);
  expect(records).toHaveLength(1);
  expect(records[0]?.status).toBe('observation_failed');
});
