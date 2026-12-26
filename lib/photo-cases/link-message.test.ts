import { describe, expect, test } from 'bun:test';

import { photoLinkAddresses, photoLinkMessage } from './link-message';

const url = 'https://app.example.test/fotos#Abc123';
const sender = { name: 'Haustechnik Sonnenberg GmbH', phone: '0351 1234567' };

describe('photoLinkMessage', () => {
  test('carries the whole link on its own line, the business and its phone number', () => {
    const lines = photoLinkMessage({ url, sender, occasion: 'first' }).split('\n');
    expect(lines).toContain(url);
    expect(lines.slice(-2)).toEqual(['Haustechnik Sonnenberg GmbH', 'Telefon: 0351 1234567']);
  });

  test('names no phone number the business did not save', () => {
    const message = photoLinkMessage({ url, sender: { ...sender, phone: null }, occasion: 'first' });
    expect(message.endsWith('Haustechnik Sonnenberg GmbH')).toBe(true);
  });

  test('a further link says that the photos are missing', () => {
    expect(photoLinkMessage({ url, sender, occasion: 'further' })).toContain('uns fehlen noch Ihre Fotos');
  });

  test('a link for what is missing says so and leaves the rest to its page', () => {
    expect(photoLinkMessage({ url, sender, occasion: 'missing' })).toContain(
      'uns fehlt noch etwas zu Ihrer Anfrage. Über diesen Link sehen Sie, was es ist',
    );
  });
});

describe('photoLinkAddresses', () => {
  const recipient = (phone: string | null) => photoLinkAddresses('Hallo', phone).whatsApp.split('?')[0];

  test('addresses the customer with the country code', () => {
    for (const phone of ['0171 2345678', '+49 171 2345678', '0049 171/2345678', '+49 (0)171 2345678'])
      expect(recipient(phone)).toBe('https://wa.me/491712345678');
    expect(recipient('+43 660 1234567')).toBe('https://wa.me/436601234567');
  });

  test('lets the office pick the contact without a usable number', () => {
    expect(recipient(null)).toBe('https://wa.me/');
    expect(recipient('2345678')).toBe('https://wa.me/');
    expect(photoLinkAddresses('Hallo', null).sms).toBe('sms:?&body=Hallo');
  });

  test('keeps the link whole in every address', () => {
    const message = photoLinkMessage({ url, sender, occasion: 'first' });
    const { whatsApp, mail, sms } = photoLinkAddresses(message, '0171 2345678');
    expect(new URL(whatsApp).searchParams.get('text')).toBe(message);
    expect(new URL(mail).searchParams.get('body')).toBe(message);
    expect(sms.startsWith('sms:+491712345678?&body=')).toBe(true);
    expect(decodeURIComponent(sms)).toContain(url);
  });
});
