import { afterEach, expect, test } from 'bun:test';
import { readCustomerDraft } from './customer-draft';

// What a tab keeps of a customer's entry when the page changed under it.

const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
afterEach(() => {
  if (before) Object.defineProperty(globalThis, 'window', before);
  else Reflect.deleteProperty(globalThis, 'window');
});

test('a photo the page no longer asks for is dropped, and one to remove is kept', () => {
  const kept = { id: 'known', topic: 'heizung', slot: 'geraet', wanted: true };
  // „stelle“ belongs to other topics.
  const gone = { id: 'gone', topic: 'heizung', slot: 'stelle', wanted: true };
  const removed = { ...gone, id: 'removed', wanted: false };
  const sessionStorage = { getItem: () => JSON.stringify({ unsettled: [kept, gone, removed] }) };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { sessionStorage } });
  expect(readCustomerDraft('token').unsettled).toMatchObject([kept, removed]);
});
