import { expect, mock, test } from 'bun:test';
import { act, createRef, useImperativeHandle, useState, type Ref } from 'react';
import { textHost } from '../fixtures';
import { useMarkedFields } from './marked-fields';
import type { FieldHandle } from './form-scroll';

test('each refusal focuses only the first marked control in display order, never on an edit', () => {
  const focus = mock();
  function Field({ ref, label }: { ref: Ref<FieldHandle>; label: string }) {
    useImperativeHandle(ref, () => ({ focus: () => focus(label) }));
    return null;
  }
  const form = createRef<{ submit: () => void; correct: () => void }>();
  function Form() {
    const { marked, requestFocus } = useMarkedFields();
    const [attempt, setAttempt] = useState(0);
    const [missing, setMissing] = useState(true);
    useImperativeHandle(form, () => ({
      submit: () => {
        requestFocus();
        setAttempt(attempt + 1);
      },
      correct: () => setMissing(false),
    }));
    return (
      <>
        <Field label="choice" ref={attempt && missing ? marked : null} />
        <Field label="time" ref={attempt ? marked : null} />
      </>
    );
  }
  const host = textHost();
  try {
    act(() => host.root.render(<Form />));
    act(() => form.current?.submit());
    act(() => form.current?.submit());
    act(() => form.current?.correct());
    expect(focus.mock.calls).toEqual([['choice'], ['choice']]);
    act(() => form.current?.submit());
    expect(focus.mock.calls).toEqual([['choice'], ['choice'], ['time']]);
  } finally {
    host.close();
  }
});
