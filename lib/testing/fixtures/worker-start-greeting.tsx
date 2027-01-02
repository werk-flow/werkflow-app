import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const { createRoot } = await import('react-dom/client');
const listDay = { ...(await import('@/components/shared/list-day')) };
type DayProps = Parameters<typeof listDay.ListDayBody>[0];
const renders: DayProps['greeting'][] = [];
mock.module('@/components/shared/list-day', () => ({
  ...listDay,
  ListDayBody: ({ greeting }: DayProps) => {
    renders.push(greeting);
    return null;
  },
}));
const { WorkerStartBody } = await import('@/components/dashboard/worker-start-skeleton');

// Drive the real wall clock's alignment and subsequent intervals in an empty React root.
let tick: () => void = () => assert.fail('No clock subscription');
const schedule = (expectedDelay: number) => (callback: () => void, delay: number) => {
  assert.equal(delay, expectedDelay);
  tick = callback;
  return 1;
};
const body = Object.assign(new EventTarget(), {
  nodeType: 1,
  tagName: 'DIV',
  ownerDocument: new EventTarget(),
});
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  window: {
    document: { body },
    HTMLIFrameElement: class {},
    setTimeout: schedule(2_000),
    setInterval: schedule(3_600_000),
    clearTimeout: () => {},
    clearInterval: () => {},
  },
});

setSystemTime(new Date('2026-03-28T15:59:58+01:00'));
const page = <WorkerStartBody firstName="Kim">{null}</WorkerStartBody>;
renderToStaticMarkup(page);
assert.deepEqual(renders.splice(0), [{ words: 'Guten Morgen, Kim', date: null }]);
const root = createRoot(window.document.body);
await act(() => root.render(page));
const saturday = 'Samstag, 28. März';
assert.deepEqual(renders.splice(0), [{ words: 'Guten Tag, Kim', date: saturday }]);

async function hour(instant: string) {
  setSystemTime(new Date(instant));
  await act(() => tick());
  return renders.splice(0);
}

assert.deepEqual(await hour('2026-03-28T16:00:00+01:00'), []);
assert.deepEqual(await hour('2026-03-28T18:00:00+01:00'), [{ words: 'Guten Abend, Kim', date: saturday }]);
const sunday = 'Sonntag, 29. März';
assert.deepEqual(await hour('2026-03-29T00:00:00+01:00'), [{ words: 'Guten Abend, Kim', date: sunday }]);
assert.deepEqual(await hour('2026-03-29T03:00:00+02:00'), []);
assert.deepEqual(await hour('2026-03-29T05:00:00+02:00'), [{ words: 'Guten Morgen, Kim', date: sunday }]);
assert.deepEqual(await hour('2026-03-29T18:00:00+02:00'), [{ words: 'Guten Abend, Kim', date: sunday }]);
assert.deepEqual(await hour('2026-03-30T00:00:00+02:00'), [
  { words: 'Guten Abend, Kim', date: 'Montag, 30. März' },
]);
await act(() => root.unmount());
