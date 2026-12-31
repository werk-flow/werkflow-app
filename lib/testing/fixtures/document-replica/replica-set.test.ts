import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { temporaryDirectory } from '@/lib/testing/temporary-directory';
import {
  DEFAULT_REPLICA_ROWS,
  DEFAULT_REPLICA_SEED,
  generateReplicaSet,
  writeReplicaSet,
  type ReplicaSet,
} from './replica-set';

// The set the script writes by default, so the tests prove the committed defaults.
const set = generateReplicaSet({ seed: DEFAULT_REPLICA_SEED, rows: DEFAULT_REPLICA_ROWS });
const { addresses, offer, contract, jobSheet } = set.manifest.truth;

function file(current: ReplicaSet, path: string): Buffer {
  const found = current.files.find((candidate) => candidate.path === path);
  if (found === undefined) throw new Error(`no file ${path}`);
  return found.bytes;
}

/** The text drawn on each page of an uncompressed PDF from the replica writer. */
function pdfPageTexts(bytes: Buffer): string[][] {
  const streams = [...bytes.toString('latin1').matchAll(/stream\n([\s\S]*?)\nendstream/g)]
    .map((match) => match[1] ?? '')
    .filter((stream) => stream.includes(' Tj'));
  return streams.map((stream) =>
    [...stream.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((match) =>
      (match[1] ?? '').replace(/\\(.)/g, '$1'),
    ),
  );
}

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

describe('replica address list', () => {
});

describe('replica offer', () => {
});

describe('replica contract and job sheet', () => {
});

describe('writing a replica set', () => {
});
