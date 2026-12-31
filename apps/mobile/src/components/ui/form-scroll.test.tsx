import { beforeEach, expect, mock, test } from 'bun:test';
import { act, createRef, useImperativeHandle, type ReactNode, type Ref } from 'react';

// The other screen tests replace the registry fields. Mount the real ones in a fresh module registry.
const name = 'focusing a marked field scrolls its label into view and keeps it there when the keyboard opens';
if (process.env.PHONE_FIELD_TEST !== '1') {
  test(name, () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_FIELD_TEST: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  const { textHost, words, buttons, tap } = await import('../fixtures');
  const scrollTo = mock();
  const focus = mock();
  const sendAccessibilityEvent = mock();
  const input = { focus };
  const choice = {
    focus: mock(),
    measureLayout: (_content: object, found: (x: number, y: number) => void) => found(0, top + 48),
  };
  let cursor: string | undefined;
  const moveCursor = (key?: string) => {
    cursor = key;
  };
  const dismiss = mock(() => moveCursor());
  const signIn = mock(async () => null);
  type Entry = {
    returnKeyType?: string;
    submitBehavior?: string;
    onSubmitEditing: () => void;
    onChangeText: (value: string) => void;
  };
  const entries = new Map<string, Entry>();
  let active = true;
  mock.module('expo-router', () => ({ useIsFocused: () => active, useRouter: mock() }));
  let top = 640;
  let keyboard: (() => void) | undefined;
  let touch: () => void;
  let stockReady = false;
  const field = {
    measureLayout: (_content: object, found: (x: number, y: number) => void) => found(0, top),
  };
  type Props = { ref?: Ref<object>; children?: ReactNode };
  mock.module('react-native', () => ({
    Linking: { openURL: mock(async () => false) },
    Platform: { OS: 'ios' },
    RefreshControl: words,
    Pressable: ({
      ref,
      children,
      accessibilityLabel,
      onPress,
    }: Props & { accessibilityLabel: string; onPress: () => void }) => {
      buttons.set(accessibilityLabel, onPress);
      useImperativeHandle(ref, () => ({ ...choice, accessibilityLabel }), [accessibilityLabel]);
      return children;
    },
    Keyboard: {
      dismiss,
      addListener: (event: string, handler: () => void) => {
        if (event === 'keyboardDidShow') keyboard = handler;
        return { remove: mock() };
      },
    },
    AccessibilityInfo: { sendAccessibilityEvent, announceForAccessibility: mock() },
    ScrollView: ({ ref, children, onTouchStart }: Props & { onTouchStart: () => void }) => {
      touch = onTouchStart;
      // Native parents keep their refs during the child's layout effect on updates.
      useImperativeHandle(ref, () => ({ scrollTo }), []);
      return children;
    },
    View: ({ ref, children }: Props) => {
      useImperativeHandle(ref, () => field, []);
      return children;
    },
    TextInput: ({ ref, ...props }: Props & Entry) => {
      const key = props.returnKeyType;
      if (key) entries.set(key, props);
      useImperativeHandle(ref, () => (key ? { focus: () => moveCursor(key) } : input), [key]);
      return null;
    },
    StyleSheet: { create: Object },
    useWindowDimensions: () => ({ fontScale: 2 }),
  }));
  mock.module('@/components/notices', () => ({ PageNotices: () => null }));
  mock.module('@/components/ui/bar-buttons', () => ({ CLOCK_OVERLAP: 0 }));
  mock.module('@/components/ui/dictation-row', () => ({
    DictationRow: () => null,
    DictationForm: ({ children }: { children: ReactNode }) => children,
  }));
  mock.module('@/components/ui/icon', () => ({ Icon: words }));
  mock.module('@/role-color', () => ({ useRoleColor: () => 'white' }));
  mock.module('@/session/phone-session', () => ({
    signIn,
    useHeldWork: () => ({ held: [] }),
    useOutdated: () => false,
    wipe: mock(),
    useClock: () => ({ shown: { state: null } }),
    pressOutcome: mock(),
    prepareEnd: mock(),
    beginBooking: mock(),
    saveBooking: mock(),
    bindQuestion: mock(),
    useMaterial: () => ({ recent: null }),
    retryRecent: mock(),
  }));
  mock.module('@/components/use-articles', () => ({
    useStock: () => ({
      asking: !stockReady,
      article: stockReady
        ? { stockByLocation: [{ locationId: '1', locationName: 'Halle', quantityOnHand: 2 }] }
        : null,
    }),
  }));
  mock.module('@/components/outcome-gates', () => ({ OutcomeGates: words }));
  const { Screen } = await import('./screen');
  beforeEach(() => {
    active = true;
    top = 640;
    buttons.clear();
    for (const action of [scrollTo, focus, choice.focus, dismiss, sendAccessibilityEvent]) action.mockClear();
  });
  test(name, async () => {
    const { TextField } = await import('./text-field');
    const ref = createRef<{ focus: () => void }>();
    const host = textHost();
    try {
      act(() =>
        host.root.render(
          <Screen testID="report">
            <TextField ref={ref} label="Ausgeführte Arbeiten" kind="lines" onChange={mock()} error="Fehlt" />
          </Screen>,
        ),
      );
      act(() => ref.current?.focus());
      expect(focus).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({ y: 624, animated: false });
      expect(sendAccessibilityEvent).toHaveBeenCalledWith(input, 'focus');
      top = 680;
      keyboard?.();
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 664, animated: false });
      expect(dismiss).not.toHaveBeenCalled();
      const { ChoiceField } = await import('./choice-field');
      const review = () =>
        host.root.render(
          <Screen testID="review">
            <ChoiceField
              ref={ref}
              label="Entscheidung"
              placeholder="Wählen"
              options={[]}
              value=""
              onChange={mock()}
              error="Fehlt"
            />
          </Screen>,
        );
      act(review);
      top = 256;
      act(() => ref.current?.focus());
      expect(dismiss).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 240, animated: false });
      expect(sendAccessibilityEvent).toHaveBeenLastCalledWith(expect.objectContaining(choice), 'focus');
      expect(choice.focus).not.toHaveBeenCalled();
      // The stack keeps this page mounted when a different tab opens its keyboard.
      for (const focused of [false, true]) {
        active = focused;
        act(review);
        scrollTo.mockClear();
        keyboard?.();
        expect(scrollTo).not.toHaveBeenCalled();
      }
    } finally {
      host.close();
    }
  });

  test('Go keeps the cursor in an empty password and dismisses the keyboard only on valid sign-in', async () => {
    mock.module('@/embedded-variant', () => ({ EMBEDDED_VARIANT: 'test' }));
    mock.module('@/components/standalone-screen', () => ({ StandaloneScreen: words }));
    const { SignInScreen } = await import('../sign-in-screen');
    const host = textHost();
    try {
      act(() => host.root.render(<SignInScreen />));
      const email = entries.get('next');
      const password = entries.get('go');
      if (!email || !password) throw new Error('Missing sign-in fields');
      act(() => {
        email.onChangeText('monteur@example.com');
        email.onSubmitEditing();
      });
      expect(cursor).toBe('go');
      const go = () => {
        password.onSubmitEditing();
        // Native single-line inputs submit first, then blur unless the form owns focus.
        if (password.submitBehavior !== 'submit') moveCursor();
      };
      act(go);
      expect(host.text()).toContain('Bitte gib dein Passwort ein.');
      expect(cursor).toBe('go');
      expect(dismiss).not.toHaveBeenCalled();
      expect(signIn).not.toHaveBeenCalled();
      await act(async () => {
        password.onChangeText('Richtig-2026');
        tap('Passwort vergessen?');
      });
      expect(signIn).not.toHaveBeenCalled();
      expect(dismiss).not.toHaveBeenCalled();
      await act(async () => go());
      expect(cursor).toBeUndefined();
      expect(dismiss).toHaveBeenCalledTimes(1);
      expect(signIn).toHaveBeenCalledTimes(1);
      expect(signIn).toHaveBeenCalledWith('monteur@example.com', 'Richtig-2026');
    } finally {
      host.close();
    }
  });

  test('show the reason heading, then focus a newly required note even on immediate submit', async () => {
    const { OutcomeEditor } = await import('../outcome-editor');
    const host = textHost();
    try {
      top = 480;
      act(() =>
        host.root.render(
          <Screen testID="outcome">
            <OutcomeEditor jobId={crypto.randomUUID()} pack={null} held={null} canSubmit onSave={mock()} />
          </Screen>,
        ),
      );
      act(() => tap('Nicht möglich'));
      act(() => tap('Nicht möglich melden'));
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 464, animated: false });
      expect(sendAccessibilityEvent).toHaveBeenLastCalledWith(
        expect.objectContaining({ accessibilityLabel: 'Kunde nicht angetroffen' }),
        'focus',
      );
      focus.mockClear();
      act(() => {
        tap('Anderer Grund');
        tap('Nicht möglich melden');
      });
      expect(focus).toHaveBeenCalledTimes(1);
      act(() => tap('Nicht möglich melden'));
      expect(focus).toHaveBeenCalledTimes(2);
    } finally {
      host.close();
    }
  });

  test.each(['arrive', 'touch', 'blur', 'submit'])(
    'late Lager rows focus only for the pending refusal (%s)',
    async (step) => {
      const { MaterialForm } = await import('../material-form');
      const host = textHost();
      const draw = () =>
        host.root.render(
          <Screen testID="material">
            <MaterialForm
              target={{
                action: 'take',
                article: { itemId: '1', name: 'Rohr', unit: 'm' },
                jobId: '1',
                jobLabel: 'Test',
                known: null,
                line: null,
                lineId: null,
                replaces: null,
              }}
              offline={false}
              onSaved={mock()}
            />
          </Screen>,
        );
      try {
        stockReady = false;
        top = 480;
        act(draw);
        act(() => tap('Entnahme buchen'));
        expect(sendAccessibilityEvent).not.toHaveBeenCalled();
        if (step === 'touch') touch();
        if (step === 'blur') {
          active = false;
          act(draw);
          active = true;
        }
        if (step === 'submit') {
          act(() => tap('Menge verringern'));
          act(() => tap('Entnahme buchen'));
          expect(sendAccessibilityEvent).toHaveBeenLastCalledWith(input, 'focus');
          sendAccessibilityEvent.mockClear();
        }
        stockReady = true;
        act(draw);
        act(draw);
        if (step === 'arrive') {
          expect(sendAccessibilityEvent).toHaveBeenCalledTimes(1);
          expect(sendAccessibilityEvent).toHaveBeenCalledWith(
            expect.objectContaining({ accessibilityLabel: 'Halle · 2 m' }),
            'focus',
          );
          expect(scrollTo).toHaveBeenLastCalledWith({ y: 464, animated: false });
        } else expect(sendAccessibilityEvent).not.toHaveBeenCalled();
      } finally {
        host.close();
      }
    },
  );
  test('a failed time correction redraws both fields with the exact values sent', async () => {
    const { useCorrectionForm } = await import('../own-time/correction-form');
    const { ownEntryOf } = await import('../../own-time/fixtures');
    const entry = ownEntryOf('clock_out', '2026-12-22T06:24:31.000Z');
    const held = Promise.withResolvers<'offline'>();
    const forms: ReturnType<typeof useCorrectionForm>[] = [];
    function Probe() {
      forms.push(
        useCorrectionForm({
          entry,
          createId: () => crypto.randomUUID(),
          send: () => held.promise,
          announce: () => undefined,
          leave: () => undefined,
        }),
      );
      return null;
    }
    const host = textHost();
    try {
      act(() => host.root.render(<Probe />));
      const form = forms[0];
      if (!form) throw new Error('No form');
      act(() => {
        form.time.onChange('07:30');
        form.reason.onChange('Früher da');
        void form.submit();
        form.time.onChange('07:45');
        form.reason.onChange('Später da');
      });
      await act(async () => held.resolve('offline'));
      expect(forms.at(-1)).toMatchObject({
        time: { initial: '07:30' },
        reason: { initial: 'Früher da' },
        busy: false,
      });
    } finally {
      host.close();
    }
  });
}
