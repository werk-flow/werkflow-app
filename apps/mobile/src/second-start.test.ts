import { expect, test } from 'bun:test';
import * as plan from '../e2e/flow-parts';
import * as tools from '../e2e/tools';

const server = '-[maestro_driver_iosUITests.maestro_driver_iosUITests testHttpServer]';
const error = `<unknown>:0: error: ${server} : Failed to resolve query: Error kAXErrorInvalidUIElement getting snapshot`;
const exit = `Test Case '${server}' failed (183.570 seconds).
Restarting after unexpected exit, crash, or test timeout; summary will include totals from previous launches.`;
const crash = `${error}\n    t =   183.57s Tear Down\n${exit}`;
const interrupted = 'Einsatz outcome without signal';
const run = {
  platform: 'ios',
  start: 1,
  keyboard: true,
  flows: [
    { file: 'visit.yaml', name: 'Einsatz' },
    { file: 'visit-outcome.yaml', name: interrupted },
    { file: 'today-offline.yaml', name: 'Today without signal' },
  ],
  output: `[Passed] Keyboard ready (1m 10s)
[Passed] Einsatz (11s)
[Failed] ${interrupted} (2m 5s)
[Failed] Today without signal (10s)`,
  appCrashed: false,
  xctest: new Map([
    ['Keyboard ready', 'started'],
    ['Einsatz', 'started'],
    [interrupted, crash],
    ['Today without signal', crash],
  ]),
} as const;

test('the first failed flow with the driver crash starts again with its suffix, offline last', () => {
  expect(plan.secondStart(run)).toEqual({
    name: interrupted,
    files: ['visit-outcome.yaml', 'today-offline.yaml'],
    earlierFailure: false,
  });
});

test('the interrupted flow is found although its log ends before XCTest restarts the driver', () => {
  const xctest = new Map(run.xctest).set(interrupted, crash.slice(0, crash.indexOf('Restarting')));
  expect(plan.secondStart({ ...run, xctest })).toEqual({
    name: interrupted,
    files: ['visit-outcome.yaml', 'today-offline.yaml'],
    earlierFailure: false,
  });
});

test('an error the driver survived does not hide the crash after it', () => {
  const survived = `${error}\n[FlyingFox] <127.0.0.1> request: GET /viewHierarchy\n`;
  const xctest = new Map(run.xctest)
    .set('Keyboard ready', survived)
    .set('Einsatz', survived)
    .set(interrupted, survived + crash)
    .set('Today without signal', survived + crash);
  expect(plan.secondStart({ ...run, xctest })?.files).toEqual(['visit-outcome.yaml', 'today-offline.yaml']);
});

test('an earlier assertion keeps the job red even if the remaining flows pass', () => {
  expect(
    plan.secondStart({ ...run, output: run.output.replace('[Passed] Einsatz', '[Failed] Einsatz') }),
  ).toEqual({ name: interrupted, files: ['visit-outcome.yaml', 'today-offline.yaml'], earlierFailure: true });
});

test('an assertion, a lost tap or a driver that went on cannot start another run', () => {
  for (const log of [
    '',
    'Test Case started.',
    `${error}\n[FlyingFox] <127.0.0.1> request: GET /viewHierarchy\n${exit}`,
    error,
    `${error}\nTest Case '${server}' passed (12 seconds).\n${exit}`,
    `${error}\n<unknown>:0: error: ${server} : another failure\n${exit}`,
    exit,
    `${exit}\n${error}`,
    crash.replace('kAXErrorInvalidUIElement', 'timeout'),
  ]) {
    const xctest = new Map(run.xctest).set(interrupted, log).set('Today without signal', log);
    expect(plan.secondStart({ ...run, xctest }), log).toBeUndefined();
  }
});

test('a crash of the app itself keeps the job red, also beside a driver crash', () => {
  expect(plan.secondStart({ ...run, appCrashed: true })).toBeUndefined();
});

test('a passed flow or a missing log cannot move a cumulative crash into the next failure', () => {
  const output = run.output.replace('[Failed]', '[Passed]');
  expect(plan.secondStart({ ...run, output })).toBeUndefined();
  const xctest = new Map(run.xctest);
  xctest.delete(interrupted);
  expect(plan.secondStart({ ...run, xctest })).toBeUndefined();
});

test('a crash during keyboard setup, a second crash and Android all stop', () => {
  const xctest = new Map(run.xctest).set('Keyboard ready', crash);
  expect(
    plan.secondStart({ ...run, xctest, output: run.output.replace('[Passed]', '[Failed]') }),
  ).toBeUndefined();
  expect(plan.secondStart({ ...run, start: 2 })).toBeUndefined();
  expect(plan.secondStart({ ...run, platform: 'android' })).toBeUndefined();
});

test('on a Maestro upgrade, check mobile-dev-inc/Maestro#3538 and delete the second start on a fix or Maestro 3, otherwise confirm the new version here', () => {
  expect(tools.MAESTRO_VERSION).toBe('2.14.0');
});
