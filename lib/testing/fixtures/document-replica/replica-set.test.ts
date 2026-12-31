import { describe, expect, test } from 'bun:test';
import { DEFAULT_REPLICA_ROWS, DEFAULT_REPLICA_SEED, generateReplicaSet } from './replica-set';

// The set the script writes by default, so the tests prove the committed defaults.
const set = generateReplicaSet({ seed: DEFAULT_REPLICA_SEED, rows: DEFAULT_REPLICA_ROWS });
const { addresses } = set.manifest.truth;

// A well-formed address under the reserved `.example` top-level domain (RFC 2606), so no
// fixture mail can reach a real mailbox.
const VALID_RESERVED_EMAIL = /^[a-z0-9]+(?:[.-][a-z0-9]+)*@[a-z0-9]+(?:-[a-z0-9]+)*\.example$/;

describe('replica document set', () => {
  test('every person, email and account is invented', () => {
    for (const address of addresses) {
      if (address.email !== '') expect(address.email).toMatch(VALID_RESERVED_EMAIL);
      if (address.iban !== '') expect(address.iban).toStartWith('DE00 ');
      if (address.phone !== '') expect(address.phone).toStartWith('0123 ');
    }
  });
});
