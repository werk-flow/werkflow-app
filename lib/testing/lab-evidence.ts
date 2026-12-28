import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

import carryoverFile from './lab-count-reference-carryover.json';
import referenceFile from './lab-count-references.json';
import {
  carryOverLabReferences,
  compareLabStep,
  findLabReference,
  formatLabTable,
  isFailingRow,
  labCarryoverSchema,
  labReferenceProblems,
  withoutScriptFiles,
  type LabReferences,
  type LabRow,
} from './lab-counts';
import {
  LAB_ARCHIVE,
  LAB_MEASUREMENT_VERSION,
  labObservationSchema,
  type LabObservation,
} from './lab-record';
import { parseLabReferences } from './lab-reference-file';
import { LAB_STEPS, type LabStep } from './lab-steps';

export function readLabReferences(): LabReferences {
  const references = carryOverLabReferences(
    parseLabReferences(referenceFile),
    labCarryoverSchema.parse(carryoverFile),
  );
  const problems = labReferenceProblems(references, LAB_STEPS);
  if (problems.length) throw new Error(`Invalid lab references: ${problems.join('; ')}`);
  return references;
}

/** The parsed lines of one evidence file of a run; a missing file has none, a malformed line is a problem. */
function readLabLines<Line>(
  directory: string,
  file: string,
  parse: (line: unknown) => Line,
): { lines: Line[]; problems: string[] } {
  const path = resolve(directory, file);
  if (!existsSync(path)) return { lines: [], problems: [] };
  const lines: Line[] = [];
  const problems: string[] = [];
  readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .forEach((line, index) => {
      try {
        lines.push(parse(JSON.parse(line)));
      } catch (error) {
        problems.push(
          `${file} line ${index + 1} is malformed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  return { lines, problems };
}

export function readLabObservations(directory: string): {
  observations: LabObservation[];
  problems: string[];
} {
  const { lines, problems } = readLabLines(directory, LAB_ARCHIVE, (line) =>
    withoutScriptFiles(labObservationSchema.parse(line)),
  );
  return { observations: lines, problems };
}

// lab-recorder.ts writes this beside the counts. Only the counts decide whether a step fails.
const diagnosisSchema = z.object({
  stepId: z.string(),
  channel: z.array(
    z.string().regex(/^\d+ (?:confirmed|error|\S+ (?:INSERT|UPDATE|DELETE), -?\d+ ms after its commit)$/),
  ),
});

function failureMessages(
  step: LabStep,
  failures: LabRow[],
  channel: string[] | undefined,
  runKey: string,
): string[] {
  const stepId = step.id;
  const messages: string[] = [];
  if (failures.some((row) => row.status === 'regressed' || row.status === 'budget-exceeded')) {
    // A cold load joins inside the step. Every other step starts on a settled, subscribed page.
    const times = channel
      ?.flatMap((message) => /^(\d+) confirmed$/.exec(message)?.[1] ?? [])
      .slice(step.kind === 'cold-load' ? 1 : 0);
    if (times?.length)
      messages.push(
        `${stepId}: the live channel was confirmed again ${times.join(' and ')} ms into the step`,
      );
  }

  const missingRead =
    step.kind !== 'mutation' &&
    failures.some(
      (row) =>
        (row.target === 'backgroundReads' && row.status === 'ratchet-pending') ||
        (row.target.startsWith('background:') && row.status === 'shape-removed'),
    );
  const changed = channel?.some((message) => message.endsWith('after its commit'));
  if (missingRead) {
    const evidence =
      changed === undefined
        ? 'The live channel record is unavailable.'
        : changed
          ? 'A data change arrived during the step.'
          : 'No data change arrived during the step.';
    messages.push(`${stepId}: an expected background read is missing. ${evidence}`);
  }
  // One missing read can lower several counts in the same step.
  const suggestLowering = !missingRead || changed === true;
  for (const row of failures) {
    if (row.status === 'ratchet-pending') {
      const fact = `${stepId} ${row.target} fell to ${row.now}, below its floor ${row.floor} (reference ${row.reference})`;
      messages.push(
        suggestLowering
          ? `${fact}: lower the reference in this change with bun scripts/lab-counts.ts ratchet --run ${runKey}. A CI run key is not on your machine: run the group locally and ratchet that run; if it measures ${row.target} inside its tolerance, bun scripts/lab-counts.ts accept --run <that run> --step ${stepId} --target ${row.target} --reason "CI measured ${row.now}"${row.target === 'requests' ? '; that accept also takes each shape whose request count your run moved, so read the shapes it prints and name their change in the reason' : ''}`
          : fact,
      );
    } else if (row.status === 'shrank') {
      const fact = `${stepId} ${row.target} shrank to ${row.now} below its floor ${row.floor}`;
      messages.push(
        suggestLowering
          ? `${fact}: confirm nothing is missing, then bun scripts/lab-counts.ts accept --run ${runKey} --step ${stepId} --target ${row.target.split('#')[0]} --reason "<what changed>"`
          : fact,
      );
    } else {
      messages.push(
        `${stepId} ${row.target} is ${row.status}: ${row.now ?? 'absent'} against reference ${row.reference ?? 'none'} (ceiling ${row.ceiling ?? '—'})`,
      );
    }
  }
  return messages;
}

export const labEvidenceSchema = z.object({
  steps: z.number().int().nonnegative(),
  table: z.array(z.string()),
  problems: z.array(z.string()),
  overTarget: z.array(z.string()),
});
export type LabEvidenceCheck = z.infer<typeof labEvidenceSchema>;

/**
 * Judges the lab records of one group run. Missing, duplicated or malformed
 * records fail in every mode. Ceilings, budgets, floors, shape changes and a
 * required step without a reference fail when `enforceCeilings` (the runner
 * sets it in every plan: release, explicit `--group` and a change plan that
 * selected the group by scope); otherwise they are notes. A step without a
 * reference compares nothing, so it must never pass as a note. A count
 * below its floor fails too, so the change that lowered it ratchets it.
 */
export function checkLabEvidence(input: {
  directory: string;
  runKey: string;
  requiredSteps: readonly string[];
  enforceCeilings: boolean;
  references?: LabReferences;
  steps?: readonly LabStep[];
}): LabEvidenceCheck {
  const { directory, runKey, requiredSteps, enforceCeilings } = input;
  const references = input.references ?? readLabReferences();
  const { observations, problems } = readLabObservations(directory);
  const { lines: diagnoses } = readLabLines(directory, 'lab-diagnosis.ndjson', (line) =>
    diagnosisSchema.parse(line),
  );
  const overTarget: string[] = [];
  const table: string[] = [];
  for (const stepId of requiredSteps) {
    const step = (input.steps ?? LAB_STEPS).find((candidate) => candidate.id === stepId);
    if (!step) {
      problems.push(`${stepId} is required by the group but is not a registered lab step`);
      continue;
    }
    const records = observations.filter((observation) => observation.stepId === stepId);
    const [observation] = records;
    if (records.length !== 1 || !observation) {
      problems.push(`${stepId} recorded ${records.length} lab records; a run records each step once`);
      continue;
    }
    if (
      observation.stepVersion !== step.version ||
      observation.labMeasurementVersion !== LAB_MEASUREMENT_VERSION
    ) {
      problems.push(`${stepId} was recorded for another step or recorder version`);
      continue;
    }
    const reference = findLabReference(references, observation);
    if (!reference) {
      const note = `${stepId} has no reviewed lab reference for this context; record one with bun scripts/lab-counts.ts calibrate`;
      if (step.comparison === 'required' && enforceCeilings) problems.push(note);
      else overTarget.push(note);
      table.push(...formatLabTable(stepId, [], observation.wallClockMs));
      continue;
    }
    const rows = compareLabStep({ step, observation, reference });
    table.push(...formatLabTable(stepId, rows, observation.wallClockMs));
    const failures = rows.filter(isFailingRow);
    if (!failures.length) continue;
    const channel = diagnoses.find((record) => record.stepId === stepId)?.channel;
    (enforceCeilings ? problems : overTarget).push(...failureMessages(step, failures, channel, runKey));
  }
  const extra = observations.filter((observation) => !requiredSteps.includes(observation.stepId));
  for (const observation of extra) problems.push(`${observation.stepId} is not a step of this group`);
  return { steps: observations.length, table, problems, overTarget };
}
