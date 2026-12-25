import { expect, spyOn, test } from 'bun:test';
import { openVerificationStep } from './verification-step';

test('the code step keeps the opened page, and an invite goes before it', async () => {
  const fetchMock = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(async () => new Response(null, { status: 200 }), {
      preconnect: globalThis.fetch.preconnect,
    }),
  );
  const opened: string[] = [];
  const router = { replace: (href: string) => opened.push(href) };
  try {
    await openVerificationStep(router, 'max@example.test', '', '/kunden?q=a&b=1');
    await openVerificationStep(router, 'max@example.test', 'code', '/kunden');
    await openVerificationStep(router, 'max@example.test', '');
  } finally {
    fetchMock.mockRestore();
  }
  expect(opened).toEqual(['/verify?next=%2Fkunden%3Fq%3Da%26b%3D1', '/verify?invite_code=code', '/verify']);
});
