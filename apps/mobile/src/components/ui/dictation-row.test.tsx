import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act, useImperativeHandle, type ComponentProps, type ReactNode, type Ref } from 'react';

// The other screen tests replace the registry's fields. Mount the real one in a fresh module registry.
if (process.env.PHONE_DICTATION_TEST !== '1') {
  test('the microphone in the mounted text field', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_DICTATION_TEST: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  const { textHost, words } = await import('../fixtures');
  const { settled } = await import('../../session/fixtures');

  // The phone: its field with the text and the cursor, its speech engine, and the app's own state.
  let typed = '';
  const input = { focus: mock(), blur: mock() };
  const calls: string[] = [];
  let hear: (event: object) => void = () => {};
  let attempt = 0;
  let permission = { granted: true, canAskAgain: true };
  let refuses: string | null = null;
  let wake: (state: string) => void = () => {};
  let focused = true;
  let loaded: Promise<void> | undefined;
  const phoneIs = { OS: 'ios', Version: '26.0' };
  let change: (text: string) => void = () => {};
  const speech = {
    addListener: (_name: string, listener: typeof hear) => (hear = listener),
    state: async () => ({ model: 'installed' }),
    install: async () => (calls.push('install'), loaded),
    permission: async () => permission,
    askPermission: async () => (calls.push('ask'), permission),
    start: async (id: number) => void (attempt = id),
    finish: async () => void calls.push('finish'),
    cancel: async () => void calls.push('cancel'),
  };
  const insertion = {
    note: async () => ({ text: typed, start: typed.length, end: typed.length }),
    insert: async (...[, , , , limit, spoken]: [number, string, number, number, number | null, string]) => {
      calls.push(`insert up to ${limit}`);
      if (refuses) return refuses;
      typed += spoken;
      change(typed);
      return 'inserted';
    },
  };
  mock.module('expo', () => ({
    requireNativeModule: (name: string) => (name === 'WerkFlowDictation' ? speech : insertion),
  }));
  mock.module('expo-router', () => ({ useIsFocused: () => focused, useRouter: () => ({}) }));
  // What the outcome form asks for beside its fields.
  mock.module('@/session/phone-session', () => ({
    prepareEnd: mock(),
    pressOutcome: mock(),
    useClock: () => ({ shown: { state: null } }),
  }));
  mock.module('@/components/outcome-gates', () => ({ OutcomeGates: () => null }));
  mock.module('@/components/worker-feedback', () => ({ announceToWorker: mock(), forWorker: mock() }));
  mock.module('@/components/visit-section', () => ({ VisitSection: words }));
  mock.module('@/components/ui/banner', () => ({ Banner: words }));
  mock.module('@/components/ui/list-row', () => ({
    ChoiceRow: ({ label, onPress }: { label: string; onPress: () => void }) => {
      buttons.set(label, onPress);
      return label;
    },
  }));

  type Touch = { nativeEvent: { timestamp: number } };
  type ViewProps = {
    ref?: Ref<object>;
    children?: ReactNode;
    accessibilityLabel?: string;
    accessibilityState?: { disabled?: boolean };
    onStartShouldSetResponder?: () => boolean;
    onResponderGrant?: (touch: Touch) => void;
    onResponderRelease?: (touch: Touch) => void;
    onResponderTerminate?: (touch: Touch) => void;
    onAccessibilityTap?: () => void;
    onClick?: () => void;
  };
  /** The microphones on the screen by what a screen reader calls them. */
  let microphones: ViewProps[] = [];
  /** What stands beside the last microphone. */
  let beside: ViewProps = {};
  const announce = mock<(message: string) => void>();
  const openSettings = mock(async () => undefined);
  const inputs = mock<(props: { maxLength?: number; defaultValue?: string }) => void>();
  mock.module('react-native', () => ({
    AccessibilityInfo: { announceForAccessibility: announce },
    AppState: {
      currentState: 'active',
      addEventListener: (_name: string, listener: typeof wake) => (wake = listener),
    },
    findNodeHandle: (found: unknown) => (found === input ? 7 : null),
    Keyboard: {},
    Linking: { openSettings },
    Platform: phoneIs,
    Pressable: words,
    ScrollView: words,
    StyleSheet: { create: Object },
    Text: () => null,
    TextInput: ({ ref, onChangeText, ...props }: { ref: Ref<object>; onChangeText: typeof change }) => {
      inputs(props);
      change = onChangeText;
      useImperativeHandle(ref, () => input, []);
      return null;
    },
    View: (props: ViewProps) => {
      if (props.onResponderGrant) microphones.push(props);
      else if (props.onResponderRelease) beside = props;
      return props.children ?? null;
    },
  }));
  mock.module('@/components/ui/icon', () => ({ Icon: () => null }));
  mock.module('@/role-color', () => ({ useRoleColor: () => 'white' }));
  const { buttons, tap } = await import('../fixtures');
  const { TextField } = await import('./text-field');
  const { dictation } = await import('@/dictation/phone-dictation');
  const { OutcomeEditor } = await import('../outcome-editor');

  let host: ReturnType<typeof textHost>;
  const onChange = mock<(text: string) => void>();
  type Field = Partial<ComponentProps<typeof TextField>>;
  /** Draws the fields, each of them „lines“ unless it says otherwise. */
  const show = (...fields: Field[]) =>
    act(async () => {
      microphones = [];
      host.root.render(
        fields.map((field, index) => (
          <TextField key={index} label="Notiz" kind="lines" onChange={onChange} {...field} />
        )),
      );
    });
  const microphone = (label = 'Notiz') => {
    const found = microphones.findLast(({ accessibilityLabel }) =>
      accessibilityLabel?.includes(`„${label}“`),
    );
    if (!found) throw new Error(`No microphone for ${label}`);
    return found;
  };
  const step = (run: () => void) => act(async () => (run(), settled()));
  const touch = (at: number): Touch => ({ nativeEvent: { timestamp: at } });
  const quickly = (label?: string) =>
    step(() => {
      microphone(label).onResponderGrant?.(touch(1_000));
      microphone(label).onResponderRelease?.(touch(1_100));
    });
  const say = (event: object) => step(() => hear({ attempt, ...event }));

  beforeEach(() => {
    host = textHost();
    typed = '';
    calls.length = 0;
    permission = { granted: true, canAskAgain: true };
    refuses = null;
    focused = true;
    loaded = undefined;
    buttons.clear();
    for (const spy of [announce, onChange, openSettings, inputs, input.focus, input.blur]) spy.mockClear();
  });
  afterEach(() => host.close());

  test('only the kinds of a few sentences have a microphone, and it stands there from the start', async () => {
    await show({ kind: 'lines', label: 'Ausgeführte Arbeiten' }, { kind: 'reason', label: 'Grund' });
    expect(new Set(microphones.map(({ accessibilityLabel }) => accessibilityLabel))).toEqual(
      new Set(['Für „Ausgeführte Arbeiten“ diktieren', 'Für „Grund“ diktieren']),
    );
    for (const kind of [
      'email',
      'password',
      'search',
      'time',
      'day',
      'number',
      'quantity',
      'line',
    ] as const) {
      await show({ kind });
      expect(microphones, kind).toHaveLength(0);
    }
  });

  test('a tap answers at once, listens, and hands the words to the form through its own onChange', async () => {
    await show({ maxLength: 500, initial: 'Alt' });
    typed = 'Alt';
    act(() => microphone().onResponderGrant?.(touch(1_000)));
    expect(host.text()).toContain('Diktat startet …');
    await step(() => microphone().onResponderRelease?.(touch(1_100)));
    expect(host.text()).not.toContain('Sprich jetzt.');
    await say({ type: 'listening' });
    expect(host.text()).toContain('Sprich jetzt.');
    expect(announce).toHaveBeenLastCalledWith('Sprich jetzt.');
    expect(microphone().accessibilityLabel).toBe('Diktat für „Notiz“ beenden');
    await say({ type: 'interim', text: 'Zwei Dicht' });
    expect(host.text()).toContain('Zwei Dicht');
    expect(announce).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();

    await quickly();
    expect(host.text()).toContain('Mikrofon aus. Die letzten Wörter folgen …');
    await say({ type: 'final', text: 'Zwei Dichtungen' });
    expect(onChange.mock.calls).toEqual([['Alt Zwei Dichtungen']]);
    expect(calls).toEqual(['finish', 'insert up to 500']);
    expect(host.text()).not.toContain('Zwei Dichtungen');
    // The phone keeps the text: nothing writes it back, and neither the focus nor the keyboard moves.
    expect(new Set(inputs.mock.calls.map(([props]) => props.defaultValue))).toEqual(new Set(['Alt']));
    expect(input.focus).not.toHaveBeenCalled();
    expect(input.blur).not.toHaveBeenCalled();
  });

  test('a touch beside the microphone starts typing, except while the form saves', async () => {
    await show({});
    expect(beside.onStartShouldSetResponder?.()).toBe(true);
    act(() => beside.onResponderRelease?.(touch(1_000)));
    expect(input.focus).toHaveBeenCalledTimes(1);
    await show({ editable: false });
    expect(beside.onStartShouldSetResponder?.()).toBe(false);
  });

  test('a hold ends when it is let go, by the phone’s own time of the touch', async () => {
    await show({ kind: 'reason' });
    await step(() => microphone().onResponderGrant?.(touch(5_000)));
    await step(() => microphone().onResponderRelease?.(touch(5_300)));
    expect(calls).toEqual(['finish']);
    await say({ type: 'final', text: 'Zu früh gestempelt' });
    expect(calls).toEqual(['finish', 'insert up to 2000']);
  });

  test('a scroll that takes the touch at once leaves nothing behind', async () => {
    await show({});
    await step(() => microphone().onResponderGrant?.(touch(1_000)));
    await step(() => microphone().onResponderTerminate?.(touch(1_120)));
    expect(calls).toEqual(['cancel']);
    expect(host.text()).not.toContain('Diktat startet');
  });

  test.each(['onAccessibilityTap', 'onClick'] as const)(
    'a screen reader’s %s is a tap',
    async (activation) => {
      await show({});
      await step(() => microphone()[activation]?.());
      await say({ type: 'listening' });
      expect(calls).toEqual([]);
      expect(host.text()).toContain('Sprich jetzt.');
      await step(() => microphone()[activation]?.());
      expect(calls).toEqual(['finish']);
    },
  );

  test('refused words stay beside their field with a way in and a way out', async () => {
    await show({ label: 'Notiz' }, { label: 'Grund' });
    refuses = 'moved';
    await quickly('Notiz');
    await say({ type: 'final', text: 'Ventil' });
    expect(host.text()).toContain('Im Feld hat sich etwas geändert.');
    expect(host.text()).toContain('Ventil');
    expect(microphone('Notiz').onStartShouldSetResponder?.()).toBe(false);
    expect(microphone('Grund').onStartShouldSetResponder?.()).toBe(true);
    refuses = 'locked';
    await step(() => tap('Diktat einfügen'));
    expect(host.text()).toContain('Der Text wird gerade gespeichert.');
    refuses = 'full';
    await step(() => tap('Diktat einfügen'));
    expect(host.text()).toContain('Für das Diktat ist zu wenig Platz.');
    refuses = null;
    await step(() => tap('Diktat einfügen'));
    expect(onChange.mock.calls).toEqual([['Ventil']]);
    expect(host.text()).not.toContain('Diktat');

    refuses = 'changed';
    await quickly('Notiz');
    await say({ type: 'final', text: 'Rohr' });
    await step(() => tap('Diktat verwerfen'));
    expect(host.text()).not.toContain('Diktat');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test('refused words come back with a field that another answer of the form hid, and go with the form', async () => {
    const form = () =>
      act(async () =>
        host.root.render(
          <OutcomeEditor jobId="job" pack={null} held={null} canSubmit onSave={async () => 'not_saved'} />,
        ),
      );
    const answer = async (label: string) => {
      microphones = [];
      await step(() => tap(label));
    };
    const [open, note] = ['Was ist noch offen?', 'Notiz'];
    await form();
    await answer('Teilweise erledigt');
    refuses = 'moved';
    await quickly(open);
    await say({ type: 'final', text: 'Ventil' });
    await answer('Nicht möglich');
    expect(host.text()).not.toContain('Ventil');
    await answer('Kunde nicht angetroffen');
    await quickly(note);
    await say({ type: 'final', text: 'Niemand da' });
    await answer('Teilweise erledigt');
    expect(host.text()).toContain('Ventil');
    expect(host.text()).not.toContain('Niemand da');
    refuses = null;
    await step(() => tap('Diktat einfügen'));
    expect(host.text()).not.toContain('Ventil');
    await answer('Nicht möglich');
    expect(host.text()).toContain('Niemand da');

    const left = spyOn(dictation, 'leave');
    await show();
    expect(left).toHaveBeenCalledTimes(2);
    left.mockRestore();
    await form();
    await answer('Nicht möglich');
    await answer('Kunde nicht angetroffen');
    expect(host.text()).not.toContain('Niemand da');
  });

  test('while the form saves, no step starts, and refused words wait for it', async () => {
    await show({});
    await quickly();
    await say({ type: 'error', reason: 'nothingHeard', code: '' });
    const last = attempt;
    await show({ editable: false });
    await step(() => tap('Erneut versuchen'));
    expect(attempt).toBe(last);
    await show({});
    await step(() => tap('Erneut versuchen'));
    expect(attempt).toBe(last + 1);
    refuses = 'moved';
    await say({ type: 'final', text: 'Ventil' });
    await show({ editable: false });
    calls.length = 0;
    for (const label of ['Diktat einfügen', 'Diktat verwerfen']) await step(() => tap(label));
    expect(calls).toEqual([]);
    expect(host.text()).toContain('Ventil');
  });

  test('locking the field, leaving the screen and unmounting cancel at once', async () => {
    for (const leave of [
      () => show({ editable: false }),
      () => ((focused = false), show({})),
      () => show(),
    ]) {
      focused = true;
      calls.length = 0;
      await show({});
      await quickly();
      await say({ type: 'listening' });
      await leave();
      expect(calls).toEqual(['cancel']);
      await say({ type: 'final', text: 'zu spät' });
      expect(onChange).not.toHaveBeenCalled();
      expect(host.text()).not.toContain('Sprich');
    }
  });

  test('a locked field starts no dictation, and „Abbrechen“ ends one', async () => {
    await show({ editable: false });
    expect(microphone().accessibilityState).toEqual({ disabled: true });
    await step(() => microphone().onClick?.());
    expect(host.text()).not.toContain('Diktat startet');
    await show({});
    await quickly();
    await step(() => tap('Abbrechen'));
    expect(calls).toEqual(['cancel']);
    expect(host.text()).not.toContain('Diktat startet');
  });

  test('a blocked microphone leads to the settings and back', async () => {
    permission = { granted: false, canAskAgain: false };
    await show({});
    await quickly();
    expect(host.text()).toContain('Erlaube es in den Einstellungen.');
    await step(() => tap('Einstellungen öffnen'));
    expect(openSettings).toHaveBeenCalledTimes(1);
    permission = { granted: true, canAskAgain: true };
    await step(() => wake('active'));
    expect(host.text()).not.toContain('Einstellungen');
    expect(calls).toEqual([]);
  });

  test('a download that ends behind another screen is announced only when its screen is back', async () => {
    await show({});
    await quickly();
    await say({ type: 'error', reason: 'modelMissing', code: '' });
    const load = Promise.withResolvers<void>();
    loaded = load.promise;
    await step(() => tap('Deutsch herunterladen'));
    focused = false;
    await show({});
    announce.mockClear();
    await step(load.resolve);
    expect(host.text()).toContain('Du kannst jetzt auf Deutsch diktieren.');
    expect(announce).not.toHaveBeenCalled();
    focused = true;
    await show({});
    expect(announce.mock.calls).toEqual([['Du kannst jetzt auf Deutsch diktieren.']]);
  });

  test('an iPhone before iOS 26 names both permissions, as either can be missing', async () => {
    permission = { granted: false, canAskAgain: false };
    phoneIs.Version = '18.5';
    await show({});
    await quickly();
    phoneIs.Version = '26.0';
    expect(host.text()).toContain('„Mikrofon“ und „Spracherkennung“ erlauben.');
  });

  test('each problem says what helps, and its button does that', async () => {
    await show({});
    await quickly();
    await say({ type: 'error', reason: 'modelMissing', code: '' });
    expect(host.text()).toContain('Deutsch fehlt auf diesem Gerät.');
    await step(() => tap('Deutsch herunterladen'));
    expect(calls).toEqual(['install']);
    expect(host.text()).toContain('Du kannst jetzt auf Deutsch diktieren.');
    for (const [reason, sentence] of [
      ['nothingHeard', 'Nichts verstanden.'],
      ['interrupted', 'Das Diktat wurde unterbrochen.'],
      ['failed', 'Das Diktat konnte nicht übernommen werden.'],
    ] as const) {
      await quickly();
      await say({ type: 'error', reason, code: '' });
      expect(host.text()).toContain(sentence);
      const last = attempt;
      await step(() => tap('Erneut versuchen'));
      expect(attempt).toBe(last + 1);
      await step(() => tap('Abbrechen'));
    }
  });
}
