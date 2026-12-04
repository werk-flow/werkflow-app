import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addressListCsv, addressListPdf } from './address-list';
import { replicaAddresses, type ReplicaAddress } from './addresses';
import { jobSheetPdf, replicaJobSheet, type ReplicaJobSheet } from './job-sheet';
import { contractPdf, replicaContract, type ReplicaContract } from './maintenance-contract';
import { offerPdf, replicaOffer, type ReplicaOffer } from './offer';
import { seededRandom } from './random';

// One deterministic set of made-up documents in the layouts of the old
// software's prints, as fixtures for the import (werk-flow/werkflow-planning#674).
// manifest.json holds each file's hash and the truth an importer test
// compares its result with: every address row with what it should become,
// the offer's positions and sums, the contract's terms and the job sheet's
// entries. The same seed and row count always give the same bytes.

export const DEFAULT_REPLICA_SEED = 674;
export const DEFAULT_REPLICA_ROWS = 60;

type ReplicaFile = { path: string; kind: string; bytes: Buffer };

type ReplicaManifest = {
  generator: 'document-replica';
  version: 1;
  seed: number;
  rows: number;
  files: readonly { path: string; kind: string; sha256: string }[];
  truth: {
    addresses: readonly ReplicaAddress[];
    offer: ReplicaOffer;
    contract: ReplicaContract;
    jobSheet: ReplicaJobSheet;
  };
};

export type ReplicaSet = { files: readonly ReplicaFile[]; manifest: ReplicaManifest };

function customerAt(addresses: readonly ReplicaAddress[], index: number): ReplicaAddress {
  const customer = addresses[index];
  if (customer === undefined) throw new Error(`replica: no address row ${index}`);
  return customer;
}

export function generateReplicaSet(options: { seed: number; rows: number }): ReplicaSet {
  if (!Number.isSafeInteger(options.seed) || !Number.isSafeInteger(options.rows) || options.rows < 0)
    throw new Error('replica: seed and rows must be whole numbers, rows not negative');
  const random = seededRandom(options.seed);
  const addresses = replicaAddresses(random, options.rows);
  // The fixed cases: a landlord with two buildings, and a tenant who orders work directly.
  const landlord = customerAt(addresses, 0);
  const tenant = customerAt(addresses, 1);
  const offer = replicaOffer(random, landlord);
  const contract = replicaContract(random, landlord, landlord.expected.siteNotes[1] ?? landlord.street);
  const jobSheet = replicaJobSheet(random, tenant);
  const files: ReplicaFile[] = [
    { path: 'adressliste.pdf', kind: 'address-list-print', bytes: addressListPdf(addresses, '01.12.2026') },
    { path: 'adressen.csv', kind: 'address-list-export', bytes: addressListCsv(addresses) },
    { path: 'kostenvoranschlag.pdf', kind: 'offer', bytes: offerPdf(offer, landlord) },
    { path: 'wartungsvertrag.pdf', kind: 'maintenance-contract', bytes: contractPdf(contract, landlord) },
    { path: 'arbeitsauftrag.pdf', kind: 'job-sheet', bytes: jobSheetPdf(jobSheet, tenant) },
  ];
  return {
    files,
    manifest: {
      generator: 'document-replica',
      version: 1,
      seed: options.seed,
      rows: addresses.length,
      files: files.map(({ path, kind, bytes }) => ({
        path,
        kind,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      })),
      truth: { addresses, offer, contract, jobSheet },
    },
  };
}

/** Writes the files and manifest.json into a new or empty folder; refuses one that holds anything. */
export function writeReplicaSet(set: ReplicaSet, folder: string): 'written' | 'folder_not_empty' {
  if (existsSync(folder) && readdirSync(folder).length > 0) return 'folder_not_empty';
  mkdirSync(folder, { recursive: true });
  for (const file of set.files) writeFileSync(join(folder, file.path), file.bytes);
  writeFileSync(join(folder, 'manifest.json'), `${JSON.stringify(set.manifest, null, 2)}\n`);
  return 'written';
}
