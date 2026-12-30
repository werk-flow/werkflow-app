import { expect, test } from 'bun:test';
import { offlineTrial } from './offline-lifecycle.fixture';

const permission = 'getMicrophonePermissionsAsync';
const probe = 'WerkFlowDictation.germanModel';
const offline = {
  start: { lang: 'de-DE', requiresOnDeviceRecognition: true, recordingOptions: { persist: false } },
};

test('Android below API 33 never reaches the generic recognizer even with an installed verdict', async () => {
  const trial = offlineTrial({ os: 'android', api: 32 });
  await trial.attempt();
  expect(trial.native.calls).toEqual([]);
});

for (const change of ['background', 'field switch']) {
  test('an installed answer in flight after ' + change + ' cannot start recognition', async () => {
    const trial = offlineTrial({ os: 'android', api: 33 });
    const answer = Promise.withResolvers<string>();
    trial.native.script.model = answer.promise;
    const pending = trial.attempt();
    await trial.native.probed;
    expect(trial.native.calls).toEqual([permission, probe]);
    trial.focus(change === 'background' ? null : 'B');
    trial.focus('A');
    answer.resolve('installed');
    await pending;
    expect(trial.native.calls).toEqual([permission, probe]);
  });
}

test('cancel discards every late final and aborts once', async () => {
  const trial = offlineTrial({ os: 'android', api: 33 });
  await trial.attempt();
  trial.cancel();
  trial.cancel();
  trial.events().result('alt', true);
  trial.events().result('alt', true);
  expect(trial.finals).toEqual([]);
  expect(trial.native.calls).toEqual([permission, probe, offline, 'abort']);
});

test('denial stays silent until a fresh attempt reads the grant after Settings', async () => {
  const trial = offlineTrial({ os: 'android', api: 33 });
  const { calls, script } = trial.native;
  script.microphone = 'undetermined';
  await trial.attempt();
  await trial.attempt();
  const denied = [permission, 'requestMicrophonePermissionsAsync', permission];
  expect(calls).toEqual(denied);

  trial.focus(null);
  script.microphone = 'granted';
  trial.focus('A');
  expect(calls).toEqual(denied);
  await trial.attempt();
  expect(calls).toEqual([...denied, permission, probe, offline]);
});

test('even a successful download needs a fresh verdict and an explicit start, and installation can lapse', async () => {
  const trial = offlineTrial({ os: 'android', api: 34 });
  const { calls, script } = trial.native;
  script.model = Promise.resolve('missing');
  await trial.attempt();
  expect(calls).toEqual([permission, probe]);

  script.model = Promise.resolve('pending');
  expect(await trial.download()).toBe('pending');
  const checked = [permission, probe, { download: { locale: 'de-DE' } }, probe];
  expect(calls).toEqual(checked);
  await trial.attempt();
  expect(calls).toEqual([...checked, permission, probe]);

  script.model = Promise.resolve('installed');
  await trial.attempt();
  trial.events().end();
  script.model = Promise.resolve('missing');
  await trial.attempt();
  expect(calls).toEqual([...checked, permission, probe, permission, probe, offline, permission, probe]);
});

test('online-only support and invalid bridge replies never start a recognizer', async () => {
  const trial = offlineTrial({ os: 'android', api: 33 });
  // The Android probe reports unsupported when German is offered only online.
  trial.native.script.model = Promise.resolve('unsupported');
  await trial.attempt();
  trial.native.script.model = Promise.resolve('download_success');
  await trial.attempt();
  expect(trial.native.calls).toEqual([permission, probe, permission, probe]);
});

test('a network error ends the attempt without a fallback or a final', async () => {
  const trial = offlineTrial({ os: 'android', api: 33 });
  await trial.attempt();
  const events = trial.events();
  events.error('network');
  events.result('alt', true);
  events.end();
  expect(trial.finals).toEqual([]);
  expect(trial.native.calls).toEqual([permission, probe, offline]);
});

test('a field switch drains the cancelled stream before retry and accepts only one new final', async () => {
  const trial = offlineTrial({ os: 'android', api: 34 });
  await trial.attempt();
  const old = trial.events();
  trial.focus('B');
  old.error('aborted');
  await trial.attempt();
  old.result('alt', true);
  expect(trial.native.calls).toEqual([permission, probe, offline, 'abort']);
  old.end();

  await trial.attempt();
  const current = trial.events();
  old.result('verspätet', true);
  old.end();
  current.result('vorläufig', false);
  current.result('neu', true);
  current.result('neu', true);
  current.end();
  expect(trial.finals).toEqual(['B:neu']);
  expect(trial.native.calls).toEqual([permission, probe, offline, 'abort', permission, probe, offline]);
});

test('legacy iOS capability stays indeterminate and cannot prompt for the microphone', async () => {
  const trial = offlineTrial({ os: 'ios', version: 18 });
  trial.native.script.microphone = 'undetermined';
  trial.native.script.model = Promise.resolve('indeterminate');
  expect(await trial.probe()).toBe('indeterminate');
  trial.native.script.model = Promise.resolve('installed');
  await trial.attempt();
  expect(trial.native.calls).toEqual([probe]);
});

test('iOS 26 analyzes only the matching German short dictation module and cancels on background', async () => {
  const trial = offlineTrial({ os: 'ios', version: 26 });
  const { calls, script } = trial.native;
  const transcriber = { dictationTranscriber: { locale: 'de-DE', preset: 'shortDictation' } };
  script.model = Promise.resolve('indeterminate');
  await trial.attempt();
  expect(calls).toEqual([permission, probe]);
  script.model = Promise.resolve('installed');
  script.selectedLocale = 'de-AT';
  await trial.attempt();
  const refused = [permission, probe, permission, probe, transcriber];
  expect(calls).toEqual(refused);
  script.selectedLocale = 'de-DE';
  await trial.attempt();
  const active = trial.events();
  trial.focus(null);
  active.result('alt', true);
  active.end();
  await trial.attempt();
  expect(trial.finals).toEqual([]);
  expect(calls).toEqual([...refused, permission, probe, transcriber, 'analyze', 'abort']);
});
