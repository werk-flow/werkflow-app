import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  DEFAULT_REPLICA_ROWS,
  DEFAULT_REPLICA_SEED,
  generateReplicaSet,
  writeReplicaSet,
} from '@/lib/testing/fixtures/document-replica/replica-set';

// Writes made-up documents in the layouts of the old software's prints (an
// address list as print and as export, an offer, a maintenance contract, a
// job sheet) and manifest.json with their truth, as fixtures for the import
// (werk-flow/werkflow-planning#674). Every value is invented; the same seed
// and row count always give the same bytes.
//
//   bun run migration:replica-documents -- --out <folder> [--seed <n>] [--rows <n>]

const USAGE = `Usage: bun run migration:replica-documents -- --out <folder> [--seed <n>] [--rows <n>]

  --out <folder>  New or empty folder for the documents and manifest.json.
  --seed <n>      Whole number; default ${DEFAULT_REPLICA_SEED}.
  --rows <n>      Address rows; default ${DEFAULT_REPLICA_ROWS}, at least the fixed cases.`;

function wholeNumber(text: string | undefined, fallback: number): number | null {
  if (text === undefined) return fallback;
  return /^\d+$/.test(text) ? Number(text) : null;
}

function main(): number {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      out: { type: 'string' },
      seed: { type: 'string' },
      rows: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  const seed = wholeNumber(values.seed, DEFAULT_REPLICA_SEED);
  const rows = wholeNumber(values.rows, DEFAULT_REPLICA_ROWS);
  if (values.help === true || values.out === undefined || seed === null || rows === null) {
    console.log(USAGE);
    return values.help === true ? 0 : 2;
  }
  const folder = resolve(values.out);
  const set = generateReplicaSet({ seed, rows });
  if (writeReplicaSet(set, folder) === 'folder_not_empty') {
    console.error('Refused: the output folder is not empty. Choose an empty or new folder.');
    return 2;
  }
  for (const file of set.manifest.files) console.log(`  ${file.path}  ${file.sha256.slice(0, 12)}`);
  console.log(
    `Wrote ${set.files.length} documents and manifest.json to ${folder} (seed ${seed}, ${set.manifest.rows} address rows).`,
  );
  return 0;
}

process.exitCode = main();
