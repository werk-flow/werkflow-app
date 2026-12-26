import { expect, test } from 'bun:test';
import { AVD_CONFIG, driverErrors, lostTaps } from '../e2e/devices';

test('the emulator uses on-screen navigation so Android can darken the buttons over a light sheet', () => {
  expect(AVD_CONFIG).toMatchObject({ 'hw.mainKeys': 'no' });
});

test('a driver that ended by itself is named, and a run without one names nothing', () => {
  const log = [
    '    t =    63.49s Getting device orientation',
    '<unknown>:0: error: -[driver.driver testHttpServer] : Failed to get screenshot: Timed out while requesting screenshot.',
    '    t =   140.49s Tear Down',
  ].join('\n');
  expect(driverErrors([log])).toEqual(['Failed to get screenshot: Timed out while requesting screenshot.']);
  expect(driverErrors(['    t =    63.49s Tapping 201.0, 448.0'])).toEqual([]);
});

test('a tap the simulator lost is named with its time, and a tap that arrived is not', () => {
  // The lines of run 51922474810: the finger was still down when the touch device went.
  const gone = (time: string, contacts: string): string =>
    `2026-12-26 ${time}.936185+0000  localhost backboardd[2275]: [com.apple.BackBoard:TouchEvents] cancel -- digitizer did disappear:<BKDirectTouchState: 0x109b97c60; touchScreen; builtin; senderID: 0x102369C00000A; contacts: contacts: [${contacts}]; destinations: []>`;
  const lost = gone('08:56:51', 'pathIndex: 2; touchIdentifier: 3; touching; locked');
  expect(lostTaps([gone('08:56:25', ''), lost, gone('08:58:19', '')].join('\n'))).toEqual([
    '2026-12-26 08:56:51',
  ]);
});
