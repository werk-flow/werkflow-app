import { expect, test } from 'bun:test';
import { readLimitedBytes, readLimitedJson, readLimitedText } from './response-body';

test('a chunked response stops and cancels before an oversized body can be consumed', async () => {
  let cancelled = false;
  let reads = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        reads += 1;
        controller.enqueue(new Uint8Array(4));
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  await expect(readLimitedBytes(new Response(body), 5)).rejects.toThrow(
    'Response body exceeds its byte limit.',
  );
  expect(reads).toBe(2);
  expect(cancelled).toBe(true);
});

test('the streaming bound counts bytes even when Content-Length claims less', async () => {
  const response = new Response('äöü', { headers: { 'Content-Length': '1' } });
  await expect(readLimitedText(response, 5)).rejects.toThrow('Response body exceeds its byte limit.');
  expect(await readLimitedText(new Response('äöü'), 6)).toBe('äöü');
});

test('JSON and split UTF-8 bytes decode only after a complete bounded read', async () => {
  const bytes = new TextEncoder().encode('"ä"');
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 2));
      controller.enqueue(bytes.slice(2));
      controller.close();
    },
  });
  expect(await readLimitedJson(new Response(body), bytes.length)).toBe('ä');
  await expect(readLimitedJson(new Response('not json'), 100)).rejects.toThrow();
  expect(await readLimitedText(new Response(null), 1)).toBe('');
  await expect(readLimitedBytes(new Response('x'), 0)).rejects.toThrow('Invalid response byte limit.');
});
