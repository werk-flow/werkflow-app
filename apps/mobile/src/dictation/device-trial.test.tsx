import { expect, jest, mock, test } from 'bun:test';
import { act, type ComponentProps, type ComponentType } from 'react';
import type { Button } from '@/components/ui/button';
import { APP_VARIANTS } from '../variant';

// Each installed application id needs a fresh module registry.
const trialId = 'app.werkflow.mobile.trial707';
const installedId = process.env.PHONE_MODEL_TRIAL;
if (installedId === undefined) {
  const ordinaryIds = Object.values(APP_VARIANTS).map(({ applicationId }) => applicationId);
  for (const id of [trialId, ...ordinaryIds, 'app.werkflow.mobile.trial707.extra', null]) {
    test(`only the isolated app registers the standalone model trial (${id})`, () => {
      const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
        env: { ...process.env, PHONE_MODEL_TRIAL: id ?? '' },
      });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
    });
  }
} else {
  test('the trial recovers after Settings or a timeout and ignores stale answers', async () => {
    const { textHost, words, buttons, tap } = await import('../components/fixtures');
    const applicationId = installedId || null;
    const registerRootComponent = mock<(root: ComponentType) => void>();
    const remove = mock();
    const announce = mock();
    let change: (state: string) => void = () => {};
    const first = Promise.withResolvers<string>();
    const answers = [first.promise, 'missing', 'unsupported', 'indeterminate', 'pending', 'installed'];
    const germanModel = mock(async () => answers.shift());
    const bridge = mock(() => ({ germanModel }));
    mock.module('expo-application', () => ({ applicationId }));
    mock.module('expo', () => ({ requireNativeModule: bridge, registerRootComponent }));
    mock.module('expo-navigation-bar', () => ({ NavigationBar: () => null }));
    mock.module('expo-status-bar', () => ({ StatusBar: () => null }));
    mock.module('react-native-safe-area-context', () => ({ SafeAreaProvider: words }));
    mock.module('react-native', () => ({
      AppState: {
        currentState: 'active',
        addEventListener: (_event: string, handler: typeof change) => {
          change = handler;
          return { remove };
        },
      },
      AccessibilityInfo: { announceForAccessibility: announce },
      View: words,
    }));
    mock.module('@/components/standalone-screen', () => ({ StandaloneScreen: words }));
    mock.module('@/components/ui/button', () => ({
      Button: ({ busy, label, onPress }: ComponentProps<typeof Button>) => {
        if (busy) buttons.delete(label);
        else buttons.set(label, onPress);
        return label;
      },
    }));
    if (applicationId !== trialId) {
      await expect(import('./device-trial')).rejects.toThrow('separaten Prüf-App');
      expect(registerRootComponent).not.toHaveBeenCalled();
      expect(bridge).not.toHaveBeenCalled();
      return;
    }
    await import('./device-trial');
    expect(registerRootComponent).toHaveBeenCalledTimes(1);
    const Root = registerRootComponent.mock.calls[0]?.[0];
    if (!Root) throw new Error('Missing trial root');
    const host = textHost();
    jest.useFakeTimers();
    try {
      await act(async () => host.root.render(<Root />));
      expect(bridge).toHaveBeenCalledWith('WerkFlowDictation');
      expect(host.text()).toContain('Wird geprüft');
      await act(async () => change('background'));
      await act(async () => change('active'));
      expect(host.text()).toContain('Nicht installiert');
      await act(async () => first.resolve('installed'));
      expect(host.text()).toContain('Nicht installiert');
      expect(announce).toHaveBeenCalledTimes(1);
      const late = Promise.withResolvers<string>();
      answers.unshift(late.promise);
      await act(async () => tap('Erneut prüfen'));
      expect(buttons.has('Erneut prüfen')).toBe(false);
      await act(async () => {
        jest.advanceTimersByTime(5000);
      });
      expect(host.text()).toContain('Prüfung fehlgeschlagen');
      await act(async () => tap('Erneut prüfen'));
      expect(host.text()).toContain('Nicht unterstützt');
      await act(async () => late.resolve('installed'));
      expect(host.text()).toContain('Nicht unterstützt');
      expect(announce).toHaveBeenCalledTimes(3);
      for (const verdict of ['Unklar', 'Download steht aus', 'Installiert', 'Prüfung fehlgeschlagen']) {
        await act(async () => tap('Erneut prüfen'));
        expect(host.text()).toContain(verdict);
      }
    } finally {
      host.close();
      jest.useRealTimers();
    }
    expect(remove).toHaveBeenCalled();
  });
}
