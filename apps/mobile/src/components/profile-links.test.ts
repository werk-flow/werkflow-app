import { expect, mock, test } from 'bun:test';
import { createElement, type PropsWithChildren } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { settled } from '../session/fixtures';
import { APP_VARIANTS } from '../variant';

if (process.env.PHONE_PROFILE_LINKS !== '1') {
  test('profile and sign-in links report a browser that does not open and stay quiet on success', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_PROFILE_LINKS: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  const presses = new Map<string, () => void>();
  const openURL = mock<(url: string) => Promise<boolean>>();
  const alert = mock();
  const view = ({ children }: PropsWithChildren) => children;
  mock.module('react-native', () => ({
    View: view,
    Text: view,
    StyleSheet: { create: Object },
    Platform: { OS: 'android' },
    AccessibilityInfo: {},
    useWindowDimensions: () => ({ fontScale: 1 }),
    Pressable: ({
      accessibilityLabel,
      onPress,
      children,
    }: PropsWithChildren<{ accessibilityLabel: string; onPress: () => void }>) => {
      presses.set(accessibilityLabel, onPress);
      return children;
    },
    Linking: { openURL },
    Keyboard: { dismiss: mock() },
    Alert: { alert },
  }));
  mock.module('expo-router', () => ({ useRouter: () => ({}) }));
  mock.module('@/components/ui/screen', () => ({ Screen: view }));
  mock.module('@/role-color', () => ({ useRoleColor: () => 'black' }));
  mock.module('@/embedded-variant', () => ({ EMBEDDED_VARIANT: 'staging' }));
  mock.module('@/components/standalone-screen', () => ({ StandaloneScreen: view }));
  mock.module('@/components/ui/text-field', () => ({ TextField: view }));
  mock.module('@/session/phone-session', () => ({
    signIn: mock(),
    wipe: mock(),
    useMe: () => null,
    useHeldWork: () => ({ held: [] }),
    useOutdated: () => false,
  }));
  const { default: Profile } = await import('../app/(app)/mehr/profil');
  const { SignInScreen } = await import('./sign-in-screen');

  const failure = [
    'Seite nicht geöffnet',
    'Du kannst die Seite gerade nicht im Browser öffnen. Versuche es erneut.',
  ];
  for (const [screen, label, url] of [
    [Profile, 'Impressum', 'https://www.werk-flow.app/impressum'],
    [Profile, 'Datenschutz', 'https://www.werk-flow.app/datenschutz'],
    [Profile, 'Konto löschen (im Browser)', `${APP_VARIANTS.staging.webUrl}/einstellungen/konto-sicherheit`],
    [SignInScreen, 'Passwort vergessen?', `${APP_VARIANTS.staging.webUrl}/forgot-password`],
  ] as const) {
    test(`${label} opens before membership is known and reports both browser failures`, async () => {
      presses.clear();
      const words = renderToStaticMarkup(createElement(screen));
      expect(words).toContain(label);
      const press = presses.get(label);
      if (!press) throw new Error(`Missing accessible label: ${label}`);
      for (const answer of [false, new Error('No browser'), true]) {
        alert.mockClear();
        openURL.mockClear();
        if (answer instanceof Error) openURL.mockRejectedValueOnce(answer);
        else openURL.mockResolvedValueOnce(answer);
        press();
        await settled();
        expect(openURL.mock.calls).toEqual([[url]]);
        expect(alert.mock.calls).toEqual(answer === true ? [] : [failure]);
      }
    });
  }
}
