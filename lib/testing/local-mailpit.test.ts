import { expect, test } from 'bun:test';
import { localMailpitUrl } from './local-mailpit';

test('cloud targets, other ports and private-looking DNS names never select Mailpit', () => {
  for (const address of [
    'https://mbkkzuqjbdvzelqvuzcn.supabase.co',
    'http://172.24.evil.example:54321',
    'http://192.168.evil.example:54321',
    'http://172.24.20.8:8000',
    'https://127.0.0.1:54321',
  ])
    expect(localMailpitUrl(address)).toBeNull();
});
