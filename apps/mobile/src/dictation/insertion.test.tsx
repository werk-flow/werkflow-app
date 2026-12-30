import { afterEach, expect, mock, test } from 'bun:test';
import { act, useLayoutEffect, useRef } from 'react';
import type { TextInputProps } from 'react-native';

// Other screen tests replace TextField. Isolate the native double as in form-scroll.test.tsx.
if (process.env.PHONE_INSERTION_TEST !== '1') {
  test('uncontrolled multiline dictation contract', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_INSERTION_TEST: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  const { textHost, words } = await import('../components/fixtures');
  type Editor = ReturnType<typeof editor>;
  let mounted: Editor | undefined;

  // Simulated UI thread. Only the field, its mount lifetime and its onChange wiring are real.
  function editor(props: TextInputProps) {
    return { props, text: props.defaultValue ?? '', start: 0, end: 0, revision: 0, attempt: Symbol() };
  }
  function TextInput(props: TextInputProps) {
    const input = useRef(editor(props));
    useLayoutEffect(() => {
      input.current.props = props;
      mounted = input.current;
      return () => {
        mounted = undefined;
      };
    });
    return null;
  }
  mock.module('react-native', () => ({
    TextInput,
    View: words,
    Pressable: words,
    AccessibilityInfo: {},
    Keyboard: {},
    ScrollView: words,
    Platform: { OS: 'ios' },
    StyleSheet: { create: Object },
  }));
  mock.module('@/components/ui/icon', () => ({ Icon: words }));
  mock.module('@/role-color', () => ({ useRoleColor: () => 'white' }));
  const { TextField } = await import('../components/ui/text-field');
  let host: ReturnType<typeof textHost>;
  const changes = mock<(text: string) => void>();
  afterEach(() => {
    host.close();
    changes.mockClear();
  });

  function field(initial: string, maxLength = 100) {
    host = textHost();
    function render(key = 'A', editable = true, value = initial) {
      act(() =>
        host.root.render(
          <TextField
            key={key}
            label={key}
            kind="lines"
            initial={value}
            editable={editable}
            maxLength={maxLength}
            onChange={changes}
          />,
        ),
      );
      if (!mounted) throw new Error('Missing TextInput');
      expect(mounted.props.multiline).toBe(true);
      expect(mounted.props.value).toBeUndefined();
      return mounted;
    }
    return { input: render(), render };
  }

  // Model one native range edit. JS may receive its normal change event later.
  function replace(input: Editor, words: string) {
    const { text, start, end } = input;
    const next = text.slice(0, start) + words + text.slice(end);
    input.text = next;
    input.start = input.end = start + words.length;
    input.revision++;
    return () => input.props.onChangeText?.(next);
  }

  // Proposed native contract. The source binds this callback to one recognition attempt.
  function begin(input: Editor) {
    const { revision, start, end } = input;
    const id = Symbol();
    input.attempt = id;
    let pending: string | undefined;
    function insert() {
      if (mounted !== input || !input.props.editable || input.attempt !== id || !pending) return 'ignored';
      const { text, start, end } = input;
      if (
        start < 0 ||
        start > end ||
        end > text.length ||
        !pending.isWellFormed() ||
        !text.slice(0, start).isWellFormed() ||
        !text.slice(end).isWellFormed() ||
        text.length - (end - start) + pending.length > (input.props.maxLength ?? Infinity)
      )
        return 'review';
      input.attempt = Symbol();
      if (text.slice(start, end) === pending) return 'unchanged';
      replace(input, pending)();
      return 'inserted';
    }
    return {
      final(words: string) {
        if (pending !== undefined || input.attempt !== id || mounted !== input) return 'ignored';
        pending = words;
        if (input.revision !== revision || input.start !== start || input.end !== end) return 'review';
        return insert();
      },
      insert,
    };
  }

  test('negative control: a whole JS snapshot overwrites typing before its change reaches JS', () => {
    const { input } = field('Öl');
    const snapshot = input.props.defaultValue;
    input.start = input.end = 2;
    const deliver = replace(input, '!');
    expect(changes).not.toHaveBeenCalled();
    // Deliberately unguarded write. RN would reject a command with an older event count.
    input.text = snapshot + ' prüfen';
    deliver();
    expect(changes.mock.calls).toEqual([['Öl!']]);
    expect(input.text).toBe('Öl prüfen');
  });

  test('an identical replacement consumes the attempt without synthesizing a change', () => {
    const { input } = field('Öl');
    input.end = 2;
    const attempt = begin(input);
    expect(attempt.final('Öl')).toBe('unchanged');
    expect(attempt.final('Gas')).toBe('ignored');
    expect(changes).not.toHaveBeenCalled();
  });

  test('replace a selection once at the exact UTF-16 limit and leave the caret after the final', () => {
    const { input } = field('🔧 alt\nÖl', 11);
    input.start = 3;
    input.end = 6;
    const attempt = begin(input);
    expect(attempt.final('Tür🔩')).toBe('inserted');
    expect(attempt.final('Tür🔩')).toBe('ignored');
    expect([input.text, input.start, input.end, input.revision]).toEqual(['🔧 Tür🔩\nÖl', 8, 8, 1]);
    expect(changes.mock.calls).toEqual([[input.text]]);
  });

  test('a moved selection alone defeats a text counter and requires explicit insertion', () => {
    const { input } = field('Öl da');
    input.end = 2;
    const attempt = begin(input);
    input.start = input.end = 5;
    expect(input.revision).toBe(0);
    expect(attempt.final('!')).toBe('review');
    expect(input.text).toBe('Öl da');
    expect(changes).not.toHaveBeenCalled();
    expect(attempt.insert()).toBe('inserted');
    expect(changes.mock.calls).toEqual([['Öl da!']]);
  });

  test('native typing invalidates the final even at the same caret with JS behind', () => {
    const { input, render } = field('Öl');
    const attempt = begin(input);
    const deliver = replace(input, '1');
    input.start = input.end = 0;
    expect(attempt.final('A')).toBe('review');
    expect(attempt.final('B')).toBe('ignored');
    expect(input.text).toBe('1Öl');
    expect(changes).not.toHaveBeenCalled();
    deliver();
    expect(render('A', true, '1Öl').props.defaultValue).toBe('Öl');
    expect(attempt.insert()).toBe('inserted');
    expect(attempt.insert()).toBe('ignored');
    expect(changes.mock.calls).toEqual([['1Öl'], ['A1Öl']]);
  });

  test.each([
    [1, 2],
    [0, 1],
    [2, 2],
  ])('no split surrogate or partial final at %i..%i', (start, end) => {
    const { input } = field('🔧', 4);
    input.start = start;
    input.end = end;
    expect(begin(input).final('Öl!')).toBe('review');
    expect([input.text, input.start, input.end]).toEqual(['🔧', start, end]);
    expect(changes).not.toHaveBeenCalled();
  });

  test('lock, unlock and a different field each discard the prior target', () => {
    const { input, render } = field('A');
    const first = begin(input);
    const locked = render('A', false);
    expect(locked).not.toBe(input);
    expect(begin(locked).final('X')).toBe('ignored');
    const open = render();
    expect(first.final('X')).toBe('ignored');
    const second = begin(open);
    const other = render('B', true, 'B');
    expect(second.final('X')).toBe('ignored');
    expect([input.text, locked.text, open.text, other.text]).toEqual(['A', 'A', 'A', 'B']);
    expect(changes).not.toHaveBeenCalled();
  });

  test('retry in the same mounted field rejects the old final without consuming the new one', () => {
    const { input } = field('');
    const old = begin(input);
    const retry = begin(input);
    expect(old.final('alt')).toBe('ignored');
    expect(retry.final('neu')).toBe('inserted');
    expect(changes.mock.calls).toEqual([['neu']]);
  });
}
