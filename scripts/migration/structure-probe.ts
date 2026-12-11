import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { decideOutputFolder, type OutputDecision } from '../../lib/export-profile/output-safety';
import { indexPathFor, runProbe } from '../../lib/document-structure/probe';
import { withheldKinds } from '../../lib/document-structure/render';
import { runSelfTest, selfTestToolchain } from './structure-probe-self-test';

// Reads the layout of a folder of customer documents (PDFs, phone photos)
// into a redacted structure the owner reviews before sharing (epic
// werk-flow/werkflow-planning#19). Offline: no network, only the local
// binaries pdftotext, pdftoppm, ImageMagick and Tesseract. It prints counts
// and output paths only, never document text or a file name. Run it with
// `--silent`: without it, `bun run` echoes the command line, input path included.
//
//   bun run --silent migration:structure-probe -- --in <folder> --out <folder>
//   bun run --silent migration:structure-probe -- --self-test

const USAGE = `Usage: bun run --silent migration:structure-probe -- --in <folder> --out <folder>
       bun run --silent migration:structure-probe -- --self-test

  --in <folder>   The documents (PDF, JPEG, PNG). Must be outside every Git repository.
  --out <folder>  New or empty, outside every Git repository and the input. The file-name
                  index goes beside it as <folder>.index.tsv and is never copied.
  --self-test     Runs the probe on synthetic documents through the real binaries.`;

const REFUSALS: Record<Exclude<OutputDecision, { ok: true }>['reason'], string> = {
  input_missing: 'The input folder does not exist or is not a folder.',
  input_inside_repository: 'The input folder is inside a Git repository. Move it out first.',
  output_inside_repository:
    'The output folder is inside a Git repository. Choose a folder outside every repository.',
  output_overlaps_input: 'The output folder and the input folder overlap.',
  output_not_empty: 'The output folder is not empty. Choose an empty or new folder.',
};

function selfTest(): number {
  console.log('Self-test: synthetic documents only. Nothing leaves this machine.');
  for (const line of selfTestToolchain()) console.log(`  ${line}`);
  let report: ReturnType<typeof runSelfTest>;
  try {
    report = runSelfTest();
  } catch (error) {
    // The self-test handles only synthetic documents, so its message names no customer.
    console.error(`Self-test failed: ${error instanceof Error ? error.message : 'error'}`);
    return 1;
  }
  for (const missing of report.missing) console.log(`  missing: ${missing}`);
  for (const check of report.checks) {
    console.log(`  ${check.ok ? 'pass' : 'FAIL'}  ${check.name}`);
    if (check.measured !== undefined) console.log(`        measured: ${check.measured}`);
  }
  const failed = report.checks.filter((check) => !check.ok).length;
  console.log(
    `Self-test: ${report.checks.length - failed} passed, ${failed} failed, ${report.missing.length} missing.`,
  );
  return failed === 0 && report.missing.length === 0 ? 0 : 1;
}

function probe(input: string, output: string): number {
  const decision = decideOutputFolder({
    input,
    requestedOutput: output,
    home: homedir(),
    today: getBusinessTodayIso(),
  });
  if (!decision.ok) {
    console.error(`Refused: ${REFUSALS[decision.reason]}`);
    return 2;
  }
  if (existsSync(indexPathFor(decision.folder))) {
    console.error(
      'Refused: the name index beside the output folder exists already. Choose a new output folder.',
    );
    return 2;
  }
  console.log('Probing the documents. Nothing leaves this machine.');
  const result = runProbe(input, decision.folder);
  const count = (status: string) => result.outcomes.filter((outcome) => outcome.status === status).length;
  for (const outcome of result.outcomes) {
    if (outcome.status === 'failed')
      console.log(`  ${outcome.id}: ${outcome.step} failed (exit ${outcome.exitCode ?? '?'})`);
    if (outcome.status === 'withheld') {
      console.log(`  ${outcome.id}: withheld, the self-check found ${withheldKinds(outcome.findings)}`);
      // A shape holds only A for a letter, 9 for a digit and punctuation: safe to relay.
      for (const finding of outcome.findings)
        console.log(
          `    ${finding.file} ${finding.lines.length === 1 ? 'line' : 'lines'} ${finding.lines.join(', ')}: ${finding.kind} shaped "${finding.shape}", ${finding.count}×`,
        );
    }
  }
  const unsupported = [...result.unsupported.values()].reduce((sum, value) => sum + value, 0);
  console.log(
    `${result.outcomes.length} documents: ${count('ok')} written, ${count('failed')} failed, ${count('withheld')} withheld; ${unsupported} unsupported files not read.`,
  );
  console.log(`Wrote ${join(decision.folder, 'summary.md')} and one doc-NNN folder per document.`);
  console.log(`The name index is ${result.indexPath}. It stays on this computer.`);
  console.log('Read the checklist at the end of summary.md before you copy the folder.');
  return 0;
}

function main(): number {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      in: { type: 'string' },
      out: { type: 'string' },
      'self-test': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values['self-test'] === true) return selfTest();
  if (values.help === true || values.in === undefined || values.out === undefined) {
    console.log(USAGE);
    return values.help === true ? 0 : 2;
  }
  return probe(resolve(values.in), resolve(values.out));
}

try {
  process.exitCode = main();
} catch (error) {
  // A file system error message quotes the path, and a path can name a customer.
  const code = error instanceof Error && 'code' in error ? ` (${String(error.code)})` : '';
  console.error(
    `Failed: ${error instanceof Error ? error.name : 'error'}${code}. Check the output folder before you use it.`,
  );
  process.exitCode = 1;
}
