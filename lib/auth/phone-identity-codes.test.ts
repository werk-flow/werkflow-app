// The phone app and the server agree on which answer of Supabase Auth ends a session. A code only one of
// them knows would sign a person out on one side and not on the other.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuthApiError } from '@supabase/supabase-js';
import { endsSession } from '../../apps/mobile/src/session/auth';
import { isRejectedIdentity } from './identity-errors';

test('both read every code of auth-js the same way', () => {
  const declared = readFileSync(
    join(import.meta.dir, '../../node_modules/@supabase/auth-js/dist/module/lib/error-codes.d.ts'),
    'utf8',
  );
  const codes = [...declared.matchAll(/'([a-z_]+)'/g)].flatMap((match) => match[1] ?? []);
  expect(codes).toContain('refresh_token_not_found');
  const ending = (reads: typeof endsSession) =>
    codes.filter((code) => reads(new AuthApiError('', 400, code)));
  expect(ending(endsSession)).toEqual(ending(isRejectedIdentity));
  expect(ending(endsSession).length).toBeGreaterThan(0);
});
