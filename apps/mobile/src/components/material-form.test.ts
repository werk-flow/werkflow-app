import { expect, mock, test } from 'bun:test';
import { act, createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BookingTarget } from '../material/choices';
import { articleOf, PIPE } from '../material/fixtures';

// Keep the doubles for phone storage and native controls out of the other screens' tests.
if (process.env.PHONE_MATERIAL_FORM !== '1') {
  test('the booking form offers a retry where the phone could not read its Lager', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_MATERIAL_FORM: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  const { buttons, tap, textHost } = await import('./fixtures');
  const view = ({ children }: { children?: ReactNode }) => children;
  const empty = () => null;
  const retries: (() => Promise<void>)[] = [];
  const retryRecent = mock(async () => undefined);
  let recentFailed = true;
  type Note = { initial: string; editable: boolean; error?: string; onChange: (text: string) => void };
  let note: Note | undefined;
  const saveBooking = mock<(draft: unknown, choice: { note: string }) => Promise<string>>();
  mock.module('react-native', () => ({ StyleSheet: { create: Object }, View: view }));
  mock.module('@/components/ui/banner', () => ({ Banner: empty }));
  mock.module('@/components/ui/form-scroll', () => ({ useFieldFocus: () => ({}) }));
  mock.module('@/components/ui/list-row', () => ({ ChoiceRow: empty }));
  mock.module('@/components/ui/marked-fields', () => ({
    useMarkedFields: () => ({ requestFocus: empty, cancelFocus: empty }),
  }));
  mock.module('@/components/ui/quantity-stepper', () => ({ QuantityStepper: empty }));
  mock.module('@/components/ui/skeleton', () => ({ SkeletonLine: empty }));
  mock.module('@/components/ui/text', () => ({ Text: view, Heading: view }));
  mock.module('@/components/ui/text-field', () => ({
    TextField: (props: Note) => {
      note = props;
      return null;
    },
  }));
  mock.module('@/components/worker-feedback', () => ({ announceToWorker: empty }));
  mock.module('@/components/retry-banner', () => ({
    RetryBanner: ({ retry }: { retry: () => Promise<void> }) => {
      retries.push(retry);
      return null;
    },
  }));
  mock.module('@/session/phone-session', () => ({
    articleWithStock: mock(),
    beginBooking: () => ({}),
    bindQuestion: () => () => true,
    retryRecent,
    saveBooking,
    searchArticles: mock(),
    useMaterial: () => ({ recent: null, recentFailed }),
  }));

  test('a planned take without signal retries the recent articles, a use needs no Lager', async () => {
    const { MaterialForm } = await import('./material-form');
    const show = (action: BookingTarget['action'], known: BookingTarget['known'] = null) => {
      retries.length = 0;
      renderToStaticMarkup(
        createElement(MaterialForm, {
          target: {
            action,
            jobId: 'site',
            jobLabel: 'Auftrag 1',
            lineId: 'line',
            line: null,
            known,
            article: { itemId: 'item', name: 'Rohr', unit: 'meter' },
            replaces: null,
          },
          offline: true,
          onSaved: () => undefined,
        }),
      );
    };
    show('take');
    expect(retries).toHaveLength(1);
    await retries[0]?.();
    expect(retryRecent).toHaveBeenCalledTimes(1);
    show('use');
    expect(retries).toEqual([]);
    const empty = { ...articleOf(PIPE), stockByLocation: [] };
    show('take', empty);
    expect(retries).toEqual([]);
    show('return', empty);
    expect(retries).toHaveLength(1);
    recentFailed = false;
    show('take');
    expect(retries).toEqual([]);
  });

  test('the note is locked while the phone saves it, and keeps what was typed when that fails', async () => {
    const { MaterialForm } = await import('./material-form');
    const host = textHost();
    const saved = Promise.withResolvers<string>();
    saveBooking.mockImplementationOnce(() => saved.promise);
    await act(async () =>
      host.root.render(
        createElement(MaterialForm, {
          target: {
            action: 'use',
            jobId: 'site',
            jobLabel: 'Auftrag 1',
            lineId: 'line',
            line: null,
            known: null,
            article: { itemId: 'item', name: 'Rohr', unit: 'meter' },
            replaces: null,
          },
          offline: true,
          onSaved: () => undefined,
        }),
      ),
    );
    expect(note).toMatchObject({ initial: '', editable: true });
    act(() => note?.onChange('Zwei Meter Rest'));
    await act(async () => tap('Verbrauch buchen'));
    expect(saveBooking.mock.calls[0]?.[1].note).toBe('Zwei Meter Rest');
    // The field mounts a new input when it locks and unlocks, with what is handed to it then.
    expect(note).toMatchObject({ initial: 'Zwei Meter Rest', editable: false });
    await act(async () => saved.resolve('not_saved'));
    expect(note).toMatchObject({ initial: 'Zwei Meter Rest', editable: true });
    host.close();
    buttons.clear();
  });

  test('the note says why it cannot be kept: a character, or its length', async () => {
    const { MaterialForm } = await import('./material-form');
    const { TEXT_INVALID } = await import('../report-messages');
    const host = textHost();
    const target: BookingTarget = {
      action: 'use',
      jobId: 'site',
      jobLabel: 'Auftrag 1',
      lineId: 'line',
      line: null,
      known: null,
      article: { itemId: 'item', name: 'Rohr', unit: 'meter' },
      replaces: null,
    };
    const onSaved = mock(() => undefined);
    await act(async () => host.root.render(createElement(MaterialForm, { target, offline: true, onSaved })));
    for (const [text, problem] of [
      ['Rohr\u0000neu', TEXT_INVALID],
      ['x'.repeat(2001), 'Höchstens 2000 Zeichen.'],
    ] as const) {
      saveBooking.mockImplementationOnce(async () => 'invalid_note');
      act(() => note?.onChange(text));
      expect(note?.error).toBeUndefined();
      await act(async () => tap('Verbrauch buchen'));
      expect(note?.error).toBe(problem);
    }
    expect(onSaved).not.toHaveBeenCalled();
    host.close();
    buttons.clear();
  });
}
