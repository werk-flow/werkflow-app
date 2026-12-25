import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CorrectionResult } from '../../own-time/correction';
import { ownEntryOf } from '../../own-time/fixtures';
import { useCorrectionForm } from './correction-form';

const entry = ownEntryOf('clock_out', '2026-12-22T06:24:31.000Z');

/** A form drawn once and never again, as in components/sign-in-form.test.ts: what it sends comes from the fields' events. */
function drawnOnce(...answers: (CorrectionResult | Promise<CorrectionResult>)[]) {
  const sent: [string, string, string][] = [];
  const said: string[] = [];
  const forms: ReturnType<typeof useCorrectionForm>[] = [];
  let ids = 0;
  let left = 0;
  function Probe() {
    const form = useCorrectionForm({
      entry,
      createId: () => `operation-${(ids += 1)}`,
      send: async (operationId, { timestamp, reason }) => {
        sent.push([operationId, timestamp, reason]);
        return answers.shift() ?? 'filed';
      },
      announce: (message) => said.push(message),
      leave: () => void (left += 1),
    });
    forms.push(form);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const [form] = forms;
  if (!form) throw new Error('The form was not drawn.');
  return { form, sent, said, left: () => left };
}

test('the button right behind the last letter sends all that was typed, on the day stepped to', async () => {
  const { form, sent, said, left } = drawnOnce();
  form.time.onChange('07');
  form.time.onChange('0730');
  form.stepDay(-1);
  form.stepDay(-1);
  form.stepDay(1);
  form.reason.onChange('Früher da');
  await form.submit();
  expect(sent).toEqual([['operation-1', '2026-12-21T06:30:00.000Z', 'Früher da']]);
  expect([said.length, left()]).toEqual([1, 1]);
});

test('nothing goes out while a field is missing or the time is the recorded one', async () => {
  const { form, sent, left } = drawnOnce();
  form.reason.onChange('Früher da');
  await form.submit();
  form.time.onChange('0730');
  form.reason.onChange('');
  await form.submit();
  expect([sent, left()]).toEqual([[], 0]);
});

test('without an answer the form stays, and the next try is the same operation', async () => {
  const { form, sent, said, left } = drawnOnce('offline', 'filed');
  form.time.onChange('0730');
  form.reason.onChange('Früher da');
  await form.submit();
  expect([said.length, left()]).toEqual([1, 0]);
  await form.submit();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(left()).toBe(1);
});

test('two taps before the next drawing send one request, and an ended session says nothing', async () => {
  const held = Promise.withResolvers<CorrectionResult>();
  const { form, sent, said, left } = drawnOnce(held.promise);
  form.time.onChange('0730');
  form.reason.onChange('Früher da');
  const both = [form.submit(), form.submit()];
  held.resolve('ended');
  await Promise.all(both);
  expect([sent.length, said.length, left()]).toEqual([1, 0, 0]);
});
