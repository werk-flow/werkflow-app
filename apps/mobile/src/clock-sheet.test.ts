import { expect, mock, spyOn, test } from 'bun:test';
import { WORKING } from '@werkflow/domain/fixtures/clock-state';
import { keptClockAt } from '@werkflow/domain/kept-clock';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NEEDS_REVIEW, WITHOUT_JOB } from './clock-messages';

// Render the sheet's words without a native view hierarchy.
const content = ({ children }: { children: React.ReactNode }) => children;
const openURL = mock(async () => true);
mock.module('react-native', () => ({
  View: content,
  BackHandler: {},
  Alert: {},
  ScrollView: content,
  Pressable: content,
  Text: content,
  StyleSheet: { create: Object },
  Platform: { OS: 'android' },
  useWindowDimensions: () => ({ fontScale: 1 }),
  Linking: { openURL },
}));
mock.module('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
mock.module('expo-router', () => ({ useNavigation: () => ({}) }));
mock.module('./embedded-variant', () => ({ EMBEDDED_VARIANT: 'test' }));
mock.module('./role-color', () => ({ useRoleColor: () => 'black' }));
let clock = WORKING;
mock.module('./session/phone-session', () => ({
  actOnClock: mock(),
  refreshClock: mock(),
  retryClock: mock(),
  saveTapAgain: mock(),
  watchClock: mock(),
  deleteUnsentTime: mock(),
  resendUnsentTime: mock(),
  sendUnsentTime: mock(),
  useClock: () => ({ shown: { state: clock }, ready: true }),
  useDay: () => ({ day: null }),
  useUnsentTime: () => ({ view: null }),
}));
const { default: ClockSheet } = await import('./app/uhr');
const { openTimeOnWeb } = await import('./components/web-pages');

test('an open job picker gives way to review when the session passes 24 hours', () => {
  const state = spyOn(React, 'useState');
  function sheet(at: string) {
    clock = keptClockAt(WORKING, new Date(at));
    state.mockReturnValueOnce(['switch', () => undefined]);
    return renderToStaticMarkup(React.createElement(ClockSheet));
  }
  try {
    expect(sheet('2026-11-12T05:59:00Z')).toContain(WITHOUT_JOB);
    const later = sheet('2026-11-12T06:01:00Z');
    expect(later).toContain(NEEDS_REVIEW);
    expect(later).not.toContain(WITHOUT_JOB);
  } finally {
    state.mockRestore();
  }
});

test('a rejected browser launch gives the clock an error that a successful retry clears', async () => {
  const refused = Promise.reject(new Error('No browser'));
  // Observe the rejection even if the caller drops the promise.
  void refused.catch(() => undefined);
  openURL.mockReturnValueOnce(refused);
  expect(await openTimeOnWeb()).toBe(
    'Du kannst die Zeiterfassung gerade nicht im Browser öffnen. Versuche es erneut.',
  );
  expect(await openTimeOnWeb()).toBeNull();
  expect(openURL).toHaveBeenCalledTimes(2);
});
