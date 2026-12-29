import { expect, mock, test } from 'bun:test';
import { act, type ComponentType } from 'react';
import { APP_VARIANTS, appVariantNamed } from '../variant';

// Each installed application id needs a fresh module registry.
const variant = process.env.PHONE_MODEL_TRIAL;
if (!variant) {
  for (const name of Object.keys(APP_VARIANTS)) {
    test(`only the development app registers the standalone model trial (${name})`, () => {
      const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
        env: { ...process.env, PHONE_MODEL_TRIAL: name },
      });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
    });
  }
} else {
  test('the trial asks Expo again after Settings and ignores stale answers', async () => {
    const { textHost, words, tap } = await import('../components/fixtures');
    const applicationId = APP_VARIANTS[appVariantNamed(variant)].applicationId;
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
    if (variant !== 'development') {
      await expect(import('./device-trial')).rejects.toThrow('WerkFlow Dev');
      expect(registerRootComponent).not.toHaveBeenCalled();
      expect(bridge).not.toHaveBeenCalled();
      return;
    }
    await import('./device-trial');
    const Root = registerRootComponent.mock.calls[0]?.[0];
    if (!Root) throw new Error('Missing trial root');
    const host = textHost();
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
      for (const verdict of [
        'Nicht unterstützt',
        'Unklar',
        'Download steht aus',
        'Installiert',
        'Prüfung fehlgeschlagen',
      ]) {
        await act(async () => tap('Erneut prüfen'));
        expect(host.text()).toContain(verdict);
      }
    } finally {
      host.close();
    }
    expect(remove).toHaveBeenCalled();
  });
}
