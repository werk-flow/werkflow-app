import { expect, spyOn, test } from 'bun:test';
import { smsParts } from './sms';

const { sendMessage } = await import('./send-message');
const { messageOutbox } = await import('./send-message-outbox');

test('SMS bills whole escaped characters and surrogate pairs at the multipart boundary', () => {
  for (const [letter, size] of [
    ['ä', 160],
    ['Δ', 160],
    ['€', 80],
    ['…', 70],
    ['📷', 35],
  ] as const) {
    expect(smsParts(letter.repeat(size))).toBe(1);
    expect(smsParts(letter.repeat(size) + 'a')).toBe(2);
  }
  expect(smsParts('a'.repeat(152) + '^' + 'a'.repeat(152))).toBe(3);
  expect(smsParts('a'.repeat(66) + '📷' + 'a'.repeat(66))).toBe(3);
  expect(smsParts('a'.repeat(306))).toBe(2);
  expect(smsParts('…'.repeat(134))).toBe(2);
});

test('hosted simulation keeps no payload and production always refuses without logging the message', () => {
  const logged: string[] = [];
  const sink = spyOn(console, 'error').mockImplementation((...line: unknown[]) =>
    logged.push(JSON.stringify(line)),
  );
  const link = 'https://example.test/fotos#private';
  const message = {
    to: '+491713920002',
    from: 'Fixture',
    text: 'Confidential ' + link,
    channel: 'sms',
    deliveryId: crypto.randomUUID(),
  } as const;
  try {
    expect(sendMessage(message, 'preview')).toEqual({ status: 'refused', code: 'message_refused' });
    expect(sendMessage({ ...message, to: '+491713920000' }, 'production')).toEqual({
      status: 'refused',
      code: 'message_not_configured',
    });
    expect(messageOutbox.messages().has(message.deliveryId)).toBe(false);
    expect(logged.join()).toContain('message_not_configured');
    for (const value of ['Confidential', link, '17139200', 'Fixture'])
      expect(logged.join()).not.toContain(value);
  } finally {
    sink.mockRestore();
  }
});
