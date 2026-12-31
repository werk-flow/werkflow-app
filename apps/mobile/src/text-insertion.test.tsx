// check:changed scans apps/mobile/modules/text-insertion/**
import { afterEach, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { act, useImperativeHandle, type Ref } from 'react';
import type { TextInputInstance } from 'react-native';
import type { Refusal } from './text-insertion';

// Other screen tests replace TextField and React Native. Mount the real field in a fresh module registry.
if (process.env.PHONE_INSERTION_TEST !== '1') {
  test('words go into the mounted text field or come back whole', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_INSERTION_TEST: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  const { textHost, words } = await import('./components/fixtures');
  // As on the phone: each mounted input gets its own tag, and only the mounted one can be found.
  let tags = 0;
  let mounted: object = {};
  const tagOf = new Map<unknown, number>();
  const isInput = (input: object): input is TextInputInstance => tagOf.has(input);
  function TextInput({ ref }: { ref: Ref<object> }) {
    useImperativeHandle(ref, () => {
      const input = { focus: mock() };
      tagOf.set(input, ++tags);
      mounted = input;
      return input;
    }, []);
    return null;
  }
  const native = {
    note: mock(async (tag: number) => (tag === tags ? { text: '🔧 alt\nÖl', start: 3, end: 6 } : null)),
    insert: mock<(...sent: unknown[]) => Promise<string>>(async (tag) =>
      tag === tags ? 'inserted' : 'gone',
    ),
  };
  mock.module('expo', () => ({ requireNativeModule: () => native }));
  mock.module('react-native', () => ({
    Text: words,
    TextInput,
    findNodeHandle: (input: unknown) => tagOf.get(input),
    View: words,
    Pressable: words,
    ScrollView: words,
    AccessibilityInfo: {},
    Keyboard: {},
    Platform: { OS: 'ios' },
    StyleSheet: { create: Object },
  }));
  mock.module('@/components/ui/dictation-row', () => ({ DictationRow: () => null }));
  mock.module('@/components/ui/icon', () => ({ Icon: words }));
  mock.module('@/role-color', () => ({ useRoleColor: () => 'white' }));
  const { TextField } = await import('./components/ui/text-field');
  const { insertWords, notePlace } = await import('./text-insertion');

  let host: ReturnType<typeof textHost>;
  const changes = mock<(text: string) => void>();
  function show(editable = true) {
    act(() =>
      host.root.render(<TextField label="Notiz" kind="lines" editable={editable} onChange={changes} />),
    );
    if (!isInput(mounted)) throw new Error('The field has no input');
    return mounted;
  }
  function open() {
    host = textHost();
    return show();
  }
  async function noted() {
    const place = await notePlace(open());
    if (!place) throw new Error('The field is gone');
    return place;
  }
  afterEach(() => {
    host.close();
    native.insert.mockClear();
    changes.mockClear();
  });

  test('the phone gets the noted field, text and selection back with the limit of now, and tells the change itself', async () => {
    const place = await noted();
    expect(await insertWords(place, 'Tür', 2000)).toEqual({ outcome: 'inserted' });
    expect(native.insert.mock.calls).toEqual([[tags, '🔧 alt\nÖl', 3, 6, 2000, 'Tür']]);
    expect(changes).not.toHaveBeenCalled();
  });

  test('a field without a limit has none', async () => {
    await insertWords(await noted(), 'Tür');
    expect(native.insert.mock.calls).toEqual([[tags, '🔧 alt\nÖl', 3, 6, null, 'Tür']]);
  });

  test('a field that was locked and unlocked is another one, so the words come back whole', async () => {
    const place = await noted();
    show(false);
    const unlocked = show();
    expect(await insertWords(place, ' Tür\n🔩 ')).toEqual({
      outcome: 'refused',
      reason: 'gone',
      words: ' Tür\n🔩 ',
    });
    const again = await notePlace(unlocked);
    expect(again && (await insertWords(again, ' Tür\n🔩 '))).toEqual({ outcome: 'inserted' });
  });

  test('an input that left the screen offers no place', async () => {
    const old = open();
    show(false);
    expect(await notePlace(old)).toBeNull();
    expect(await notePlace(null)).toBeNull();
  });

  test('no words leave even a selection as it is', async () => {
    expect(await insertWords(await noted(), '')).toEqual({ outcome: 'inserted' });
    expect(native.insert).not.toHaveBeenCalled();
  });

  test('the app knows every reason of both phones and returns the words with each', async () => {
    const android: Refusal[] = ['gone', 'locked', 'changed', 'moved', 'split', 'full'];
    const reasons: Refusal[] = [...android, 'composing'];
    const source = (path: string) =>
      readFileSync(new URL(`../modules/text-insertion/${path}`, import.meta.url), 'utf8');
    const java = source('android/src/main/java/werkflow/insertion/FieldEdit.java');
    const answers = Array.from(java.matchAll(/return "(\w+)"/g), ([, answer]) => answer);
    expect([...new Set(answers)].sort()).toEqual([...android, 'inserted'].sort());
    const swift = /enum Insertion: String \{\s+case (.+)/
      .exec(source('ios/FieldEdit.swift'))?.[1]
      ?.split(', ');
    expect(swift?.sort()).toEqual([...reasons, 'inserted'].sort());

    const place = await noted();
    for (const reason of reasons) {
      native.insert.mockResolvedValueOnce(reason);
      expect(await insertWords(place, 'Tür 🔩')).toEqual({ outcome: 'refused', reason, words: 'Tür 🔩' });
    }
  });

  test('React Native still builds and cuts the iPhone field the way the module relies on', async () => {
    host = textHost();
    const reactNative = dirname(Bun.resolveSync('react-native/package.json', import.meta.dir));
    const field = 'React/Fabric/Mounting/ComponentViews/TextInput/RCTTextInputComponentView.mm';
    const source = await Bun.file(join(reactNative, field)).text();
    // The text view stands directly in the view that carries the tag, and its limit is not to be read there.
    expect(source).toContain('[self addSubview:_backedTextInputView];');
    expect(source).toContain('[text substringToIndex:allowedLength]');
  });
}
