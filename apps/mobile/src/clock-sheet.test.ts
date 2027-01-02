import { expect, mock, spyOn, test } from 'bun:test';
import { WORKING } from '@werkflow/domain/fixtures/clock-state';
import { keptClockAt } from '@werkflow/domain/kept-clock';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NEEDS_REVIEW, OPEN_ON_WEB, STORAGE_FAILED, WEB_OPEN_FAILED, WITHOUT_JOB } from './clock-messages';
import { STORE_OPEN_FAILED, UPDATE_APP } from './messages';
import { settled } from './session/fixtures';
import { APP_VARIANTS } from './variant';

// The sheet needs its own native and session doubles. Bun keeps a module mock across test files.
if (process.env.PHONE_CLOCK_SHEET !== '1') {
  test('the clock sheet, its pages in the browser and the update notice', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_CLOCK_SHEET: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  // Render the sheet's words without a native view hierarchy.
  const content = ({ children }: { children: React.ReactNode }) => children;
  const openURL = mock(async () => true);
  const presses = new Map<string, () => void>();
  mock.module('expo-application', () => ({ nativeApplicationVersion: '1.2.3', nativeBuildVersion: '47' }));
  mock.module('./components/standalone-screen', () => ({ StandaloneScreen: content }));
  mock.module('react-native', () => ({
    View: content,
    AccessibilityInfo: {},
    BackHandler: {},
    Keyboard: {},
    Alert: {},
    ScrollView: content,
    Pressable: ({
      accessibilityLabel,
      onPress,
      children,
    }: React.PropsWithChildren<{ accessibilityLabel: string; onPress: () => void }>) => {
      presses.set(accessibilityLabel, onPress);
      return children;
    },
    Text: content,
    TextInput: ({ defaultValue }: { defaultValue?: string }) => defaultValue,
    StyleSheet: { create: Object },
    Platform: { OS: 'android' },
    useWindowDimensions: () => ({ fontScale: 1 }),
    Linking: { openURL },
  }));
  mock.module('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
  mock.module('expo-router', () => ({ useNavigation: () => ({}) }));
  mock.module('./embedded-variant', () => ({ EMBEDDED_VARIANT: 'staging' }));
  mock.module('./components/ui/dictation-row', () => ({ DictationRow: () => null }));
  mock.module('./role-color', () => ({ useRoleColor: () => 'black' }));
  let clock = WORKING;
  let unreadable = false;
  const retryTime = mock(async () => undefined);
  const retryWork = mock(async () => undefined);
  mock.module('./session/phone-session', () => ({
    actOnClock: mock(),
    refreshClock: mock(),
    retryClock: retryTime,
    saveTapAgain: mock(),
    watchClock: mock(),
    deleteUnsentTime: mock(),
    resendUnsentTime: mock(),
    sendUnsentTime: mock(),
    useClock: () => ({ shown: { state: clock }, ready: true, nothingWaits: true }),
    useHeldWork: () => ({ held: [], failed: unreadable, retry: retryWork }),
    signOutHere: mock(),
    useDay: () => ({ day: null }),
    useUnsentTime: () => ({ view: null, failed: unreadable }),
  }));
  const { default: ClockSheet } = await import('./app/uhr');
  const { StoreButton } = await import('./components/store-button');
  const { TextField } = await import('./components/ui/text-field');
  const { UpdateScreen } = await import('./components/update-screen');
  const { RUNNING_APP } = await import('./running-app');
  const { openCorrectionsOnWeb, openJobOnWeb, openTimeOnWeb } = await import('./components/web-pages');

  test('report text and measurement inputs take a new default only on lock and unlock', () => {
    // Draw the same field again with each edit, keeping its hooks across the server renderer's redraws.
    function draw(...changes: [string, boolean][]) {
      function Probe() {
        const [index, setIndex] = React.useState(0);
        const change = changes[index];
        if (!change) throw new Error('Missing field state.');
        if (index + 1 < changes.length) setIndex(index + 1);
        const [initial, editable] = change;
        return TextField({
          label: 'Menge',
          optional: true,
          kind: 'number',
          initial,
          editable,
          onChange: () => undefined,
        });
      }
      return renderToStaticMarkup(React.createElement(Probe));
    }
    expect(draw(['1', true], ['12', true])).toBe('Menge1');
    expect(draw(['1', true], ['12', false])).toBe('Menge12');
    expect(draw(['12', false], ['123', true], ['1234', true])).toBe('Menge123');
  });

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
    // Staging's API address refuses every page, so the browser needs the web's own.
    expect(openURL).toHaveBeenLastCalledWith(`${APP_VARIANTS.staging.webUrl}/zeiterfassung`);
    expect(await openCorrectionsOnWeb()).toBeNull();
    expect(openURL).toHaveBeenLastCalledWith(`${APP_VARIANTS.staging.webUrl}/zeiterfassung?tab=history`);
  });

  test('a job that no browser opens says so, and opens at the web’s own address', async () => {
    openURL.mockRejectedValueOnce(new Error('No browser'));
    expect(await openJobOnWeb('A-1')).toBe(
      'Du kannst die Seite gerade nicht im Browser öffnen. Versuche es erneut.',
    );
    expect(await openJobOnWeb('A-1')).toBeNull();
    expect(openURL).toHaveBeenLastCalledWith(`${APP_VARIANTS.staging.webUrl}/auftraege/A-1`);
  });

  test('one retry on the update screen repeats both failed store reads', async () => {
    unreadable = true;
    try {
      presses.clear();
      const page = renderToStaticMarkup(React.createElement(UpdateScreen));
      expect(page.split(STORAGE_FAILED)).toHaveLength(2);
      presses.get('Erneut versuchen')?.();
      await settled();
      expect(retryTime).toHaveBeenCalledTimes(1);
      expect(retryWork).toHaveBeenCalledTimes(1);
    } finally {
      unreadable = false;
    }
  });

  test('the update notice and requests name the installed app', () => {
    expect(RUNNING_APP).toEqual({ platform: 'android', version: '1.2.3', build: '47' });
    expect(renderToStaticMarkup(React.createElement(UpdateScreen))).toContain('1.2.3');
  });

  test('the update screen shows a rejected browser launch beside the way to try again', async () => {
    const state = spyOn(React, 'useState');
    const setError = mock();
    try {
      presses.clear();
      state.mockReturnValueOnce([null, setError]);
      renderToStaticMarkup(React.createElement(UpdateScreen));
      openURL.mockRejectedValueOnce(new Error('No browser'));
      presses.get(OPEN_ON_WEB)?.();
      await settled();
      expect(setError).toHaveBeenCalledWith(WEB_OPEN_FAILED);
      state.mockReturnValueOnce([WEB_OPEN_FAILED, setError]);
      const retry = renderToStaticMarkup(React.createElement(UpdateScreen));
      expect(retry).toContain(WEB_OPEN_FAILED);
      expect(retry).toContain(OPEN_ON_WEB);
    } finally {
      state.mockRestore();
    }
  });

  test('a store page that does not open says so beside the button', async () => {
    const state = spyOn(React, 'useState');
    const setError = mock();
    const button = () =>
      renderToStaticMarkup(React.createElement(StoreButton, { page: 'https://store/app' }));
    try {
      presses.clear();
      state.mockReturnValueOnce([null, setError]);
      button();
      openURL.mockRejectedValueOnce(new Error('No store'));
      presses.get(UPDATE_APP)?.();
      await settled();
      expect(openURL).toHaveBeenLastCalledWith('https://store/app');
      expect(setError).toHaveBeenLastCalledWith(STORE_OPEN_FAILED);
      presses.get(UPDATE_APP)?.();
      await settled();
      expect(setError).toHaveBeenLastCalledWith(null);
      state.mockReturnValueOnce([STORE_OPEN_FAILED, setError]);
      expect(button()).toContain(STORE_OPEN_FAILED);
    } finally {
      state.mockRestore();
    }
  });
}
