import { expect, test } from 'bun:test';
import { createTransportDiagnosticFetch, type TransportDiagnostic } from './transport-diagnostics';

test('a rejected POST is attempted once and preserves its error and request inputs', async () => {
  const cause = Object.assign(new Error('private host and token'), {
    code: 'EACCES',
    syscall: 'connect',
    address: 'private address',
  });
  const failure = new TypeError('fetch failed', { cause });
  const records: TransportDiagnostic[] = [];
  const input = 'https://user:password@example.test/private-person?token=secret';
  const init: RequestInit = { method: 'POST', body: 'private payload', headers: { authorization: 'secret' } };
  let calls = 0;
  const fetch = createTransportDiagnosticFetch({
    fetchImplementation: async (receivedInput: RequestInfo | URL, receivedInit?: RequestInit) => {
      calls += 1;
      expect(receivedInput).toBe(input);
      expect(receivedInit).toBe(init);
      throw failure;
    },
    record: (record) => {
      records.push(record);
    },
  });
  await expect(fetch(input, init)).rejects.toBe(failure);
  expect(calls).toBe(1);
  expect(records).toEqual([
    {
      event: 'test-fetch-rejected',
      method: 'POST',
      origin: 'https://example.test',
      errors: [
        { depth: 0, name: 'TypeError' },
        { depth: 1, name: 'Error', code: 'EACCES', syscall: 'connect' },
      ],
    },
  ]);
});

test('a read whose connection failed is sent a second time; a second failure is the original rejection', async () => {
  const cause = Object.assign(new Error('connect'), { code: 'ECONNRESET', syscall: 'connect' });
  const failure = new TypeError('fetch failed', { cause });
  const response = new Response('ok');
  let calls = 0;
  const records: TransportDiagnostic[] = [];
  const fetch = createTransportDiagnosticFetch({
    fetchImplementation: async () => {
      calls += 1;
      if (calls === 1) throw failure;
      return response;
    },
    record: (record) => {
      records.push(record);
    },
  });
  expect(await fetch('https://example.test/rows', { method: 'GET' })).toBe(response);
  expect(calls).toBe(2);
  expect(records).toHaveLength(1);
  calls = 0;
  const twice = createTransportDiagnosticFetch({
    fetchImplementation: async () => {
      calls += 1;
      throw failure;
    },
    record: () => undefined,
  });
  await expect(twice('https://example.test/rows')).rejects.toBe(failure);
  expect(calls).toBe(2);
  calls = 0;
  const other = new TypeError('fetch failed', {
    cause: Object.assign(new Error('name'), { code: 'ENOTFOUND' }),
  });
  const unresolvable = createTransportDiagnosticFetch({
    fetchImplementation: async () => {
      calls += 1;
      throw other;
    },
    record: () => undefined,
  });
  await expect(unresolvable('https://example.test/rows')).rejects.toBe(other);
  expect(calls).toBe(1);
});

test('nested aggregate diagnostics are bounded, cycle-safe and omit arbitrary error fields', async () => {
  const privateFailure = {
    name: 'private person',
    code: 'EMPLOYEE_PRIVATE_TOKEN',
    syscall: '/private/path',
    message: 'private message',
  };
  const nested = Object.assign(new Error('private nested message'), {
    code: 'ECONNREFUSED',
    syscall: 'connect',
  });
  const failure = new AggregateError(
    [privateFailure, nested, ...Array.from({ length: 30 }, () => new Error('private'))],
    'private',
  );
  failure.cause = failure;
  const records: TransportDiagnostic[] = [];
  const fetch = createTransportDiagnosticFetch({
    fetchImplementation: async () => {
      throw failure;
    },
    record: (record) => {
      records.push(record);
    },
  });
  await expect(fetch('not a URL containing private data', { method: 'private-method' })).rejects.toBe(
    failure,
  );
  expect(records[0]?.origin).toBeNull();
  expect(records[0]?.method).toBe('OTHER');
  expect(records[0]?.errors).toHaveLength(8);
  expect(records[0]?.errors.slice(0, 3)).toEqual([
    { depth: 0, name: 'AggregateError' },
    { depth: 1, name: 'UnknownError' },
    { depth: 1, name: 'Error', code: 'ECONNREFUSED', syscall: 'connect' },
  ]);
  expect(JSON.stringify(records)).not.toContain('private');
  expect(JSON.stringify(records)).not.toContain('EMPLOYEE_PRIVATE_TOKEN');
});
