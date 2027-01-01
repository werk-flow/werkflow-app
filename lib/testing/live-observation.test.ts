import { expect, test } from 'bun:test';
import {
  invalidatesLiveObservation,
  observeDuringMutation,
  observeWithoutNavigation,
  ResponsivenessError,
  type LiveObservation,
} from './live-observation';

test('observes from submission while a delayed producer is still settling', async () => {
  let clock = 0;
  let releaseObserver: (() => void) | undefined;
  const records: LiveObservation[] = [];
  const measured = await observeDuringMutation({
    targetMs: 2000,
    now: () => clock,
    observe: () =>
      new Promise<void>((resolve) => {
        releaseObserver = resolve;
      }),
    mutation: async (beforeSubmit) => {
      clock = 1000; // Form preparation is outside the delivery interval.
      await beforeSubmit();
      clock = 2500;
      releaseObserver?.();
      await Promise.resolve();
      clock = 7000; // Producer acknowledgement arrives after the observed UI.
    },
    record: (record) => {
      records.push(record);
    },
  });
  expect(measured).toBe(1500);
  expect(records).toEqual([
    {
      status: 'visible',
      measuredMs: 1500,
      targetMs: 2000,
      correctness: 'observed',
      responsiveness: 'within_target',
    },
  ]);
});

test('archives observer failure and preserves its error', async () => {
  const failure = new Error('Delivery timed out');
  const records: LiveObservation[] = [];
  await expect(
    observeDuringMutation({
      targetMs: 2000,
      now: () => 10,
      mutation: async (beforeSubmit) => {
        beforeSubmit();
      },
      observe: async () => {
        throw failure;
      },
      record: (record) => {
        records.push(record);
      },
    }),
  ).rejects.toMatchObject({ name: 'MeasurementFailure', cause: failure });
  expect(records).toEqual([
    {
      status: 'observation_failed',
      measuredMs: 0,
      targetMs: 2000,
      correctness: 'not_observed',
      responsiveness: 'unconfirmed',
    },
  ]);
});

test('archives an uncertain submit failure without losing the producer error', async () => {
  const failure = new Error('Acknowledgement lost after submit');
  const records: LiveObservation[] = [];
  let clock = 0;
  await expect(
    observeDuringMutation({
      targetMs: 2000,
      now: () => clock,
      mutation: async (beforeSubmit) => {
        beforeSubmit();
        clock = 1200;
        throw failure;
      },
      observe: async () => {},
      record: (record) => {
        records.push(record);
      },
    }),
  ).rejects.toMatchObject({ name: 'MeasurementFailure', cause: failure });
  expect(records).toEqual([
    {
      status: 'mutation_failed',
      measuredMs: 1200,
      targetMs: 2000,
      correctness: 'unconfirmed',
      responsiveness: 'unconfirmed',
    },
  ]);
});

test('a correct result after ten seconds fails responsiveness and keeps correctness evidence', async () => {
  let clock = 0;
  const records: LiveObservation[] = [];
  let mutations = 0;
  let observations = 0;
  const result = observeDuringMutation({
    targetMs: 2000,
    now: () => clock,
    mutation: async (beforeSubmit) => {
      mutations += 1;
      beforeSubmit();
    },
    observe: async () => {
      observations += 1;
      clock = 10_000;
    },
    record: (measurement) => {
      records.push(measurement);
    },
  });
  await expect(result).rejects.toBeInstanceOf(ResponsivenessError);
  expect(mutations).toBe(1);
  expect(observations).toBe(1);
  expect(records).toEqual([
    {
      status: 'visible',
      correctness: 'observed',
      responsiveness: 'over_target',
      targetMs: 2000,
      measuredMs: 10_000,
    },
  ]);
});

test('same-URL history updates preserve observation but document reloads and route changes reject it', async () => {
  const initialUrl = 'http://localhost:3100/kunden?sort=name';
  const cases = [
    { event: { kind: 'frame-location', url: initialUrl }, rejects: false },
    { event: { kind: 'document-request', url: initialUrl }, rejects: true },
    { event: { kind: 'frame-location', url: 'http://localhost:3100/kunden?sort=created' }, rejects: true },
    { event: { kind: 'frame-location', url: 'http://localhost:3100/auftraege' }, rejects: true },
  ] satisfies Array<{
    event: Parameters<typeof invalidatesLiveObservation>[0]['event'];
    rejects: boolean;
  }>;
  for (const scenario of cases) {
    let navigate!: () => void;
    let removals = 0;
    const observation = observeWithoutNavigation({
      subscribeNavigation: (listener) => {
        navigate = listener;
        return () => {
          removals += 1;
        };
      },
      observe: async () => {
        if (invalidatesLiveObservation({ initialUrl, event: scenario.event })) navigate();
      },
    });
    if (scenario.rejects) await expect(observation).rejects.toThrow('navigated or reloaded');
    else await observation;
    expect(removals).toBe(1);
  }
});
