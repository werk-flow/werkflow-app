import { beforeEach, expect, mock, test } from 'bun:test';
import { act, createRef, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import type { ViewInstance } from 'react-native';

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
  /** Where each thing stands in the window: its top and its height. */
  const frames = { page: [100, 700], content: [100, 900], field: [600, 200], text: [630, 60] };
  let keyboardTop: number | undefined;
  /** What waits for the phone to draw the layout the app already knows. */
  const waiting: FrameRequestCallback[] = [];
  globalThis.requestAnimationFrame = (step) => waiting.push(step);
  const draw = () => act(async () => waiting.splice(0).forEach((step) => step(0)));
  const at = (name: keyof typeof frames) => ({
    measureInWindow: (found: (x: number, y: number, width: number, height: number) => void) => {
      const [y = 0, height = 0] = frames[name];
      found(0, y, 300, height);
    },
  });
  const input = { focus, ...at('text') };
  let onInput: Partial<Entry> = {};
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
    onFocus?: () => void;
    onBlur?: () => void;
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
  let grow: () => void;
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
      metrics: () => keyboardTop && { screenY: keyboardTop },
      addListener: (event: string, handler: () => void) => {
        if (event === 'keyboardDidShow') keyboard = handler;
        return { remove: mock() };
      },
    },
    AccessibilityInfo: { sendAccessibilityEvent, announceForAccessibility: mock() },
    ScrollView: ({ ref, children, onTouchStart }: Props & { onTouchStart: () => void }) => {
      touch = onTouchStart;
      // Native parents keep their refs during the child's layout effect on updates.
      useImperativeHandle(ref, () => ({ scrollTo, ...at('page') }), []);
      return children;
    },
    View: ({
      ref,
      children,
      style,
      onLayout,
    }: Props & { style?: { gap?: number }; onLayout?: () => void }) => {
      if (onLayout) grow = onLayout;
      // The gap between a field's label and its box tells it from the page's content.
      const name = style?.gap === 8 ? 'field' : 'content';
      useImperativeHandle(ref, () => ({ ...field, ...at(name) }), [name]);
      return children;
    },
    TextInput: ({ ref, ...props }: Props & Entry) => {
      const key = props.returnKeyType;
      if (key) entries.set(key, props);
      onInput = props;
      useImperativeHandle(ref, () => (key ? { focus: () => moveCursor(key) } : input), [key]);
      return null;
    },
    StyleSheet: { create: Object },
    Text: words,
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

  test('the open keyboard leaves the microphone under a typed text free, as long as the text fits', async () => {
    const { TextField } = await import('./text-field');
    const host = textHost();
    /** Where the page went once the keyboard was there. */
    const opened = async (kind: 'lines' | 'line', field: number[], text: number[]) => {
      Object.assign(frames, { field, text });
      scrollTo.mockClear();
      await act(async () =>
        host.root.render(
          <Screen testID="report">
            <TextField label="Notiz" kind={kind} onChange={mock()} />
          </Screen>,
        ),
      );
      await act(async () => {
        onInput.onBlur?.();
        keyboardTop = undefined;
        onInput.onFocus?.();
      });
      await draw();
      expect(scrollTo).not.toHaveBeenCalled();
      keyboardTop = 500;
      await act(async () => keyboard?.());
      expect(scrollTo).not.toHaveBeenCalled();
      await draw();
      return scrollTo.mock.lastCall?.[0]?.y;
    };
    try {
      // Its end at 800 comes to 484, a gap above the keyboard.
      expect(await opened('lines', [600, 200], [630, 60])).toBe(316);
      // It speaks and grows past the room of 400: the text stays in view, from the label on.
      expect(await opened('lines', [600, 450], [630, 60])).toBe(500);
      // Its label wraps, so the page starts below it: the microphone ends right at the keyboard.
      expect(await opened('lines', [600, 500], [900, 90])).toBe(538);
      expect(await opened('lines', [600, 600], [760, 300])).toBe(608);
      // Android's keyboard ends the page itself, here at 450.
      frames.page = [100, 350];
      expect(await opened('lines', [600, 200], [630, 60])).toBe(366);
      frames.page = [100, 700];
      expect(await opened('lines', [150, 200], [180, 60])).toBeUndefined();
      expect(await opened('lines', [150, 700], [180, 560])).toBeUndefined();
      expect(await opened('line', [600, 80], [630, 48])).toBeUndefined();
      await opened('lines', [600, 200], [630, 60]);
      // It grows while the keyboard is open, on a page that is taller than all of it.
      Object.assign(frames, { field: [600, 260] });
      await act(async () => grow());
      await draw();
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 376, animated: false });
      // An iPhone's field takes its height from an unseen copy of what is typed, the empty new line included.
      act(() => onInput.onChangeText?.('Keller 12\n'));
      expect(host.text()).toContain('Keller 12\n ');
      await act(async () => keyboard?.());
      act(() => onInput.onBlur?.());
      scrollTo.mockClear();
      await act(async () => keyboard?.());
      await draw();
      expect(scrollTo).not.toHaveBeenCalled();
    } finally {
      keyboardTop = undefined;
      host.close();
    }
  });

  test('a marked field holds the page until the person types a text that can grow', async () => {
    const { TextField } = await import('./text-field');
    const host = textHost();
    const marked = createRef<{ focus: () => void }>();
    const { useShowPart } = await import('./form-scroll');
    const { VisitSection } = await import('../visit-section');
    const card = createRef<{ show: () => void }>();
    const Card = ({ ref }: { ref: Ref<{ show: () => void }> }) => {
      const part = useRef<ViewInstance>(null);
      const showPart = useShowPart();
      useImperativeHandle(ref, () => ({ show: () => showPart(part.current) }), [showPart]);
      return (
        <VisitSection ref={part} title="Abschluss">
          {null}
        </VisitSection>
      );
    };
    try {
      await act(async () =>
        host.root.render(
          <Screen testID="report">
            <TextField ref={marked} label="Notiz" kind="lines" onChange={mock()} />
            <Card ref={card} />
          </Screen>,
        ),
      );
      act(() => marked.current?.focus());
      scrollTo.mockClear();
      await act(async () => grow());
      expect(scrollTo).toHaveBeenCalledTimes(1);
      // Under its wrapped label the microphone would stand behind the keyboard: the label gives way to it.
      Object.assign(frames, { field: [600, 500], text: [900, 90] });
      act(() => onInput.onFocus?.());
      keyboardTop = 500;
      await act(async () => keyboard?.());
      await draw();
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 538, animated: false });
      // Another part that the page holds, such as a report's card, stays.
      act(() => card.current?.show());
      await act(async () => grow());
      await draw();
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 624, animated: false });
      // The save is refused again. The field still has the cursor, so the phone tells of no new focus.
      act(() => marked.current?.focus());
      await draw();
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 538, animated: false });
      scrollTo.mockClear();
      keyboardTop = undefined;
      await act(async () => grow());
      expect(scrollTo).toHaveBeenCalledTimes(1);
      act(() => onInput.onChangeText?.('Dichtung'));
      await act(async () => grow());
      expect(scrollTo).toHaveBeenCalledTimes(1);
    } finally {
      keyboardTop = undefined;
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
