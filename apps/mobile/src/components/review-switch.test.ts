// check:changed scans apps/mobile/src/app/_layout.tsx
import { expect, mock, test } from 'bun:test';
import { act, createElement, Fragment, useSyncExternalStore } from 'react';
import { previewing } from '../customer-decisions/fixtures';
import { quiet } from '../photos/fixtures';
import { meOf, OTHER_ORGANIZATION } from '../session/fixtures';

// The root needs its own native and router doubles. Bun keeps a module mock across test files.
const name =
  'an organization switch during customer review hides the new report route, its notices and the bar’s button colour until hand-back';
if (process.env.PHONE_REVIEW_SWITCH !== '1') {
  test(name, () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_REVIEW_SWITCH: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else
  test(name, async () => {
    const { textHost, tap, words } = await import('./fixtures');
    const announce = mock();
    const navigate = mock();
    let refused = false;
    const { preview, session, reports, open } = await previewing();
    const first = session.binding();
    if (!first) throw new Error('Missing session');
    const late = mock();
    // What Android draws its buttons for: 'light' over the app's dark bar, 'auto' over a page's own ground.
    let buttons = '';
    mock.module('expo-navigation-bar', () => ({
      NavigationBar: ({ style }: { style: string }) => {
        buttons = style;
        return null;
      },
    }));
    mock.module('expo-status-bar', () => ({ StatusBar: () => null }));
    mock.module('react-native', () => ({
      KeyboardAvoidingView: words,
      Platform: { OS: 'ios' },
      useColorScheme: () => 'light',
      StyleSheet: { create: Object },
      View: words,
      ScrollView: words,
      Modal: words,
      useWindowDimensions: () => ({ fontScale: 2 }),
      AccessibilityInfo: { announceForAccessibility: announce },
      Keyboard: { dismiss: mock(), addListener: () => ({ remove: mock() }) },
    }));
    mock.module('expo', () => ({ requireNativeView: () => words }));
    mock.module('@/components/ui/dictation-row', () => ({ DictationForm: words }));
    mock.module('@/components/ui/text-field', () => ({ TextField: words }));
    mock.module('@/components/ui/choice-field', () => ({ ChoiceField: words }));
    mock.module('@/components/ui/banner', () => ({ Banner: words }));
    mock.module('@/role-color', () => ({ useRoleColor: () => 'white' }));
    mock.module('@/components/sign-in-screen', () => ({ SignInScreen: () => null }));
    mock.module('@/components/update-screen', () => ({ UpdateScreen: () => null }));
    mock.module('@/components/standalone-screen', () => ({ StandaloneScreen: words }));
    mock.module('@/session/phone-session', () => ({
      useSessionLifecycle: mock(),
      useSessionState: () => useSyncExternalStore(session.subscribe, session.state),
      useReports: () => useSyncExternalStore(reports.subscribe, reports.state),
      leftReport: async () => true,
      useMaterial: () => ({
        bookings: refused ? [{ jobId: '2', jobLabel: 'Auftrag AUF-2026-2', state: 'refused' }] : [],
      }),
      useVisitOutcomes: () => ({ outcomes: [] }),
      useUnsentTime: () => (session.isLive(first) ? { view: { status: 'stopped' } } : {}),
      useDay: () => ({}),
      useClock: () => ({ shown: { state: null } }),
      watchClock: mock(),
      bindQuestion: session.bindQuestion,
      actOnClock: mock(),
      isOutdated: mock(),
      prepareEnd: mock(),
      checkAccess: mock(),
    }));
    mock.module('@/components/retry-banner', () => ({ RetryBanner: words }));
    mock.module('@/components/ui/skeleton', () => ({ SkeletonLine: () => null }));
    mock.module('@/components/ui/screen', () => ({ Screen: words }));
    mock.module('@/components/report-page', () => ({
      ReportPage: () =>
        session.binding()?.organizationId === first.organizationId
          ? createElement(CustomerReview, { preview, back: mock(), close: mock() })
          : 'Anderer Betrieb',
    }));
    mock.module('expo-router', () => ({
      useIsFocused: () => true,
      useGlobalSearchParams: () => ({}),
      useRouter: () => ({ navigate }),
      useLocalSearchParams: () => ({ jobId: open.jobId }),
      usePathname: () => '/einsatz/arbeitsnachweis/' + open.jobId,
      DefaultTheme: { colors: {} },
      DarkTheme: { colors: {} },
      ThemeProvider: words,
      Stack: Object.assign(
        () => createElement(Fragment, null, createElement(PageNotices), createElement(ReportScreen)),
        { Screen: () => null },
      ),
    }));
    mock.module('@/components/clock-parts', () => ({ ClockNotices: words, ClockReview: words }));
    mock.module('@/components/ui/status-pill', () => ({ StatusPill: words }));
    mock.module('@/components/unsent-time-panel', () => ({ ChainPill: words }));
    mock.module('@/components/questions', () => ({
      confirmEnd: mock(),
      tell: mock(),
      confirmDeletion: mock(),
    }));
    const { useClockOutside } = await import('./clock-outside');
    const { PageNotices } = await import('./notices');
    const { CustomerReview } = await import('./customer-review');
    const { forWorker } = await import('./worker-feedback');
    const { default: ReportScreen } = await import('../app/(app)/(heute)/einsatz/arbeitsnachweis/[jobId]');
    const { default: RootLayout } = await import('@/app/_layout');
    const host = textHost();
    const draw = () =>
      act(async () => {
        host.root.render(createElement(RootLayout));
        await quiet();
      });
    try {
      const clock: ReturnType<typeof useClockOutside>[] = [];
      function Probe() {
        clock.push(useClockOutside());
        return null;
      }
      act(() => host.root.render(createElement(Probe)));
      const [outside] = clock;
      if (!outside) throw new Error('No clock');
      await outside.settle(Promise.resolve());
      expect(navigate).toHaveBeenCalledWith('/uhr');
      navigate.mockClear();
      const pending = Promise.withResolvers<void>();
      const settling = outside.settle(pending.promise);
      await draw();
      expect(host.text()).toContain(preview.wording);
      expect(buttons).toBe('auto');
      forWorker(late);
      await act(async () => {
        expect(session.choose(first, meOf(first.userId, OTHER_ORGANIZATION))).toBe(true);
        await quiet();
      });
      expect(host.text()).toContain('Bitte das Gerät zurückgeben.');
      refused = true;
      await draw();
      expect(host.text()).toContain('Bitte das Gerät zurückgeben.');
      expect(host.text()).not.toContain(preview.wording);
      expect(host.text()).not.toContain('Anderer Betrieb');
      expect(host.text()).not.toContain('AUF-2026-2');
      expect(announce).not.toHaveBeenCalled();
      expect(buttons).toBe('auto');
      await act(async () => {
        tap('Weiter');
        await quiet();
      });
      pending.resolve();
      await settling;
      expect(navigate).not.toHaveBeenCalled();
      expect(host.text()).toContain('Anderer Betrieb');
      expect(host.text()).toContain('AUF-2026-2');
      expect(late).not.toHaveBeenCalled();
      expect(buttons).toBe('light');
    } finally {
      host.close();
    }
  });
