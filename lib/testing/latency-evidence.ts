import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

import { MEASUREMENT_VERSION, MEASURED_SCENARIOS, type MeasuredScenario } from './measured-scenarios';
import {
  compareToBaseline,
  findBaseline,
  readPerformanceBaselines,
  type BaselineComparison,
  type PerformanceBaselines,
} from './performance-baselines';
import { performanceContextSchema, samePerformanceContext } from './performance-context';
import { LIVE_TARGET_MS, TIME_CORRECTION_READY_MS, responsivenessLimitMs } from './responsiveness-tolerance';

const observationSchema = z.object({
  label: z.string().min(1),
  backend: z.enum(['local', 'cloud']),
  measuredMs: z.number().finite().nonnegative(),
  targetMs: z.number().finite().positive(),
  status: z.enum(['visible', 'observation_failed', 'mutation_failed']),
  correctness: z.enum(['observed', 'not_observed', 'unconfirmed']),
  responsiveness: z.enum(['within_target', 'over_target', 'unconfirmed']),
  boundary: z.string(),
});

/** Browser-side attribution captured with a scenario; never user data. */
const scenarioAttributionSchema = z
  .object({
    navigationTtfbMs: z.number().finite().nonnegative().nullable(),
    navigationResponseEndMs: z.number().finite().nonnegative().nullable(),
    requestCount: z.number().int().nonnegative(),
    transferBytes: z.number().finite().nonnegative(),
    rscRequestCount: z.number().int().nonnegative(),
    rscBytes: z.number().finite().nonnegative(),
  })
  .strict();
export type ScenarioAttribution = z.infer<typeof scenarioAttributionSchema>;

/** One record in scenario-latencies.ndjson (the Step 2 evidence archive). */
export const scenarioObservationSchema = z.object({
  scenarioId: z.string().min(1),
  scenarioVersion: z.number().int().positive(),
  measurementVersion: z.number().int().positive(),
  boundary: z.string().min(1),
  budgetMs: z.number().finite().positive(),
  profile: z.enum(['golden-world', 'typical']),
  backend: z.enum(['local', 'cloud']),
  buildId: z.string().min(1).nullable(),
  context: performanceContextSchema,
  sample: z.number().int().positive(),
  measuredMs: z.number().finite().nonnegative(),
  status: z.enum(['visible', 'observation_failed', 'mutation_failed']),
  correctness: z.enum(['observed', 'not_observed', 'unconfirmed']),
  responsiveness: z.enum(['within_target', 'over_target', 'unconfirmed']),
  attribution: scenarioAttributionSchema.optional(),
  /**
   * Cross-session scenarios: from the commit of the submitted change until its
   * Realtime signal reached the receiving session. The provider's delivery,
   * not the product.
   */
  signalDeliveryMs: z.number().finite().nonnegative().optional(),
  recordedAt: z.string().datetime(),
});
export type ScenarioObservation = z.infer<typeof scenarioObservationSchema>;
export const SCENARIO_ARCHIVE = 'scenario-latencies.ndjson';

/** The boundary whose comparison excludes the Realtime provider's delivery time. */
const CROSS_SESSION_BOUNDARY = 'before-submit-to-visible';

/**
 * The value a reference compares. A cross-session sample waits for the
 * Realtime provider, whose idle database poll alone moved samples of one run
 * by up to half a second (planning.occurrence.cross-session, 2026-10-02). Its
 * comparison therefore leaves out the provider's delivery from commit to
 * signal; the save before the commit and the read after the signal stay in,
 * and the budget still judges the whole interval.
 */
export function comparableMs(observation: ScenarioObservation): number {
  if (observation.boundary !== CROSS_SESSION_BOUNDARY) return observation.measuredMs;
  if (observation.signalDeliveryMs === undefined)
    throw new Error(
      `${observation.scenarioId} sample ${observation.sample} carries no signal delivery time.`,
    );
  return observation.measuredMs - observation.signalDeliveryMs;
}

const comparisonSchema = z.union([
  z.object({
    status: z.enum(['within', 'improved', 'regressed']),
    referenceMs: z.number(),
    measuredMs: z.number(),
    limitMs: z.number(),
  }),
  z.object({ status: z.literal('unverified'), measuredMs: z.number(), reason: z.string() }),
]);

const scenarioComparisonSchema = z
  .object({
    scenarioId: z.string(),
    measuredMs: z.number(),
    budgetMs: z.number(),
    correctness: z.enum(['observed', 'not_observed', 'unconfirmed']),
    responsiveness: z.enum(['within_target', 'over_target', 'unconfirmed']),
    comparison: comparisonSchema,
  })
  .and(
    z.union([
      // Historical reports retain their original per-sample verdicts.
      z.object({ sample: z.number(), basis: z.literal('sample').optional() }),
      z.object({ sample: z.null(), basis: z.literal('median'), samples: z.array(scenarioObservationSchema) }),
    ]),
  );
type ScenarioComparisonResult = z.infer<typeof scenarioComparisonSchema>;

/** Embedded in the verification report; a hard-budget pass does not hide an unverified comparison. */
export const latencyEvidenceSchema = z.object({
  freshnessMeasurements: z.number().int().nonnegative(),
  readinessMeasurements: z.number().int().nonnegative(),
  scenarioMeasurements: z.number().int().nonnegative(),
  comparisons: z.array(scenarioComparisonSchema),
  problems: z.array(z.string()),
  /** Timing verdicts that are recorded, not failed: samples inside the approved tolerance, and every deadline verdict outside release mode. */
  overTarget: z.array(z.string()).default([]),
});

export type LatencyEvidenceCheck = {
  freshnessMeasurements: number;
  readinessMeasurements: number;
  scenarioMeasurements: number;
  comparisons: ScenarioComparisonResult[];
  problems: string[];
  overTarget: string[];
};

/** A caught assertion or later fast retry cannot erase earlier deadline evidence. */
export function checkLatencyEvidence(input: {
  directory: string;
  requireFreshness?: boolean;
  requireReadiness?: boolean;
  /** Scenario ids the group must record, exactly `samples` times each. */
  requiredScenarios?: readonly string[];
  baselines?: PerformanceBaselines;
  /** Explicit registry fixture for negative tests; production callers use the current registry. */
  scenarios?: readonly MeasuredScenario[];
  /**
   * False outside release mode: deadlines, budgets and reference comparisons
   * are recorded in `overTarget` and do not fail the group (decision 0007,
   * amendment 2026-10-01). Missing, malformed or incorrect evidence always fails.
   */
  enforceDeadlines?: boolean;
}): LatencyEvidenceCheck {
  const result: LatencyEvidenceCheck = {
    freshnessMeasurements: 0,
    readinessMeasurements: 0,
    scenarioMeasurements: 0,
    comparisons: [],
    problems: [],
    overTarget: [],
  };
  const deadlineProblems = input.enforceDeadlines === false ? result.overTarget : result.problems;
  const archives = [
    {
      name: 'live-latencies.ndjson',
      count: 'freshnessMeasurements',
      required: input.requireFreshness,
      targetMs: LIVE_TARGET_MS,
      boundary: 'before-submit-to-visible',
    },
    {
      name: 'readiness-latencies.ndjson',
      count: 'readinessMeasurements',
      required: input.requireReadiness,
      targetMs: TIME_CORRECTION_READY_MS,
      boundary: 'opening-action-to-usable-control',
    },
  ] as const;
  for (const archive of archives) {
    const lines = readArchiveLines(input.directory, archive.name, result.problems);
    if (lines === undefined) continue;
    if (archive.required && !lines.length)
      result.problems.push(`${archive.name}: required responsiveness evidence is missing.`);
    for (const [index, line] of lines.entries()) {
      let observation: z.infer<typeof observationSchema>;
      try {
        observation = observationSchema.parse(JSON.parse(line));
      } catch {
        result.problems.push(`${archive.name}:${index + 1}: malformed or obsolete responsiveness evidence.`);
        continue;
      }
      result[archive.count] += 1;
      const reference = `${archive.name}:${index + 1} (${observation.label})`;
      const boundaryMatches =
        observation.boundary === archive.boundary ||
        (archive.name === 'live-latencies.ndjson' && observation.boundary === 'before-submit-to-absent') ||
        (archive.name === 'readiness-latencies.ndjson' &&
          observation.boundary === 'navigation-to-usable-content');
      if (observation.targetMs !== archive.targetMs || !boundaryMatches) {
        result.problems.push(
          `${reference}: measurement does not use the required ${archive.targetMs}ms contract and timing boundary.`,
        );
      }
      if (observation.status !== 'visible' || observation.correctness !== 'observed') {
        result.problems.push(
          `${reference}: correctness was not confirmed; classify the original failure before accepting evidence.`,
        );
      }
      const limitMs = responsivenessLimitMs(archive.targetMs);
      if (observation.measuredMs > limitMs || observation.responsiveness === 'unconfirmed') {
        deadlineProblems.push(
          `${reference}: responsiveness did not pass, measured ${observation.measuredMs}ms against ${archive.targetMs}ms (tolerance limit ${limitMs}ms).`,
        );
      } else if (observation.measuredMs > archive.targetMs || observation.responsiveness === 'over_target') {
        result.overTarget.push(
          `${reference}: ${observation.measuredMs}ms over the ${archive.targetMs}ms target, inside the ${limitMs}ms tolerance limit.`,
        );
      }
    }
  }
  checkScenarioEvidence(input, result, deadlineProblems);
  return result;
}

function readArchiveLines(directory: string, name: string, problems: string[]): string[] | undefined {
  const path = resolve(directory, name);
  try {
    const contents = existsSync(path) ? readFileSync(path, 'utf8') : '';
    return contents.split(/\r?\n/).filter((line) => line.trim());
  } catch {
    // -- The recorded problem fails evidence validation; undefined is not a passing measurement.
    problems.push(`${name}: evidence could not be read.`);
    return undefined;
  }
}

/** What the scenario archive's lines add up to, per scenario id. */
type ScenarioTally = {
  samplesSeen: Map<string, Set<number>>;
  cohorts: Map<string, ScenarioObservation[]>;
  invalidScenarios: Set<string>;
};

function checkScenarioEvidence(
  input: {
    directory: string;
    requiredScenarios?: readonly string[];
    baselines?: PerformanceBaselines;
    scenarios?: readonly MeasuredScenario[];
  },
  result: LatencyEvidenceCheck,
  deadlineProblems: string[],
): void {
  const lines = readArchiveLines(input.directory, SCENARIO_ARCHIVE, result.problems);
  if (lines === undefined) return;
  const baselines = input.baselines ?? readPerformanceBaselines();
  const scenarios = input.scenarios ?? MEASURED_SCENARIOS;
  const required = new Set(input.requiredScenarios ?? []);
  const tally: ScenarioTally = { samplesSeen: new Map(), cohorts: new Map(), invalidScenarios: new Set() };
  for (const [index, line] of lines.entries())
    checkScenarioLine({
      reference: `${SCENARIO_ARCHIVE}:${index + 1}`,
      line,
      scenarios,
      tally,
      result,
      deadlineProblems,
    });
  for (const [id, observations] of tally.cohorts) {
    const scenario = scenarios.find((entry) => entry.id === id);
    const first = observations[0];
    if (!scenario || !first) continue;
    compareScenarioCohort({ scenario, observations, first, baselines, tally, result, deadlineProblems });
  }
  for (const id of required) {
    const scenario = scenarios.find((entry) => entry.id === id);
    if (!scenario) {
      result.problems.push(`Unknown required scenario ${id}.`);
      continue;
    }
    const seen = tally.samplesSeen.get(id)?.size ?? 0;
    if (seen !== scenario.samples)
      result.problems.push(
        `${SCENARIO_ARCHIVE}: required scenario ${id} recorded ${seen} of ${scenario.samples} samples.`,
      );
  }
}

/** One archive line: parsed, matched to its registered scenario and checked against it. */
function checkScenarioLine(input: {
  reference: string;
  line: string;
  scenarios: readonly MeasuredScenario[];
  tally: ScenarioTally;
  result: LatencyEvidenceCheck;
  deadlineProblems: string[];
}): void {
  const { reference, line, scenarios, tally, result, deadlineProblems } = input;
  let observation: ScenarioObservation;
  try {
    observation = scenarioObservationSchema.parse(JSON.parse(line));
  } catch {
    // -- The recorded malformed-evidence problem fails validation before this return.
    result.problems.push(`${reference}: malformed scenario evidence.`);
    return;
  }
  result.scenarioMeasurements += 1;
  const scenario = scenarios.find((entry) => entry.id === observation.scenarioId);
  if (!scenario) {
    result.problems.push(
      `${reference}: unknown scenario ${observation.scenarioId}; register it before it can qualify.`,
    );
    return;
  }
  const problemsBefore = result.problems.length;
  const cohort = tally.cohorts.get(scenario.id) ?? [];
  cohort.push(observation);
  tally.cohorts.set(scenario.id, cohort);
  const label = `${reference} (${observation.scenarioId} sample ${observation.sample})`;
  if (observation.scenarioVersion !== scenario.version)
    result.problems.push(
      `${label}: obsolete scenario version ${observation.scenarioVersion}; the registry is at ${scenario.version}.`,
    );
  if (observation.measurementVersion !== MEASUREMENT_VERSION)
    result.problems.push(
      `${label}: measurement version ${observation.measurementVersion} is not the current ${MEASUREMENT_VERSION}.`,
    );
  if (observation.boundary !== scenario.boundary)
    result.problems.push(
      `${label}: boundary ${observation.boundary} is not the registered ${scenario.boundary}.`,
    );
  if (observation.budgetMs !== scenario.budgetMs)
    result.problems.push(
      `${label}: budget ${observation.budgetMs}ms is not the approved ${scenario.budgetMs}ms.`,
    );
  if (observation.profile !== scenario.profile)
    result.problems.push(
      `${label}: profile ${observation.profile} is not the registered ${scenario.profile}.`,
    );
  const seen = tally.samplesSeen.get(scenario.id) ?? new Set<number>();
  if (seen.has(observation.sample) || observation.sample > scenario.samples)
    result.problems.push(
      `${label}: unexpected duplicate or surplus sample; the scenario declares ${scenario.samples}.`,
    );
  seen.add(observation.sample);
  tally.samplesSeen.set(scenario.id, seen);
  if (observation.status !== 'visible' || observation.correctness !== 'observed') {
    result.problems.push(
      `${label}: correctness was not confirmed; classify the original failure before accepting evidence.`,
    );
  }
  if (
    observation.boundary === CROSS_SESSION_BOUNDARY &&
    (observation.signalDeliveryMs === undefined || observation.signalDeliveryMs > observation.measuredMs)
  )
    result.problems.push(
      `${label}: a cross-session sample needs its signal delivery time within the measured interval.`,
    );
  if (observation.measuredMs > scenario.budgetMs || observation.responsiveness !== 'within_target') {
    deadlineProblems.push(
      `${label}: over budget, measured ${observation.measuredMs}ms against ${scenario.budgetMs}ms.`,
    );
    tally.invalidScenarios.add(scenario.id);
  }
  if (result.problems.length !== problemsBefore) tally.invalidScenarios.add(scenario.id);
}

/** One scenario's samples: validated as one set, then their median compared with the reviewed baseline. */
function compareScenarioCohort(input: {
  scenario: MeasuredScenario;
  observations: ScenarioObservation[];
  first: ScenarioObservation;
  baselines: PerformanceBaselines;
  tally: ScenarioTally;
  result: LatencyEvidenceCheck;
  deadlineProblems: string[];
}): void {
  const { scenario, observations, first, baselines, tally, result, deadlineProblems } = input;
  const { id } = scenario;
  const { invalidScenarios } = tally;
  checkCohortSamples({ scenario, observations, first, tally, problems: result.problems });
  const sorted = observations
    .map((entry) => (invalidScenarios.has(id) ? entry.measuredMs : comparableMs(entry)))
    .sort((left, right) => left - right);
  const midpoint = Math.floor(sorted.length / 2);
  const [lower, upper] =
    sorted.length % 2 ? [sorted[midpoint], sorted[midpoint]] : [sorted[midpoint - 1], sorted[midpoint]];
  if (lower === undefined || upper === undefined) {
    result.problems.push(`${SCENARIO_ARCHIVE}: scenario ${id} has no samples for median comparison.`);
    invalidScenarios.add(id);
    return;
  }
  const measuredMs = (lower + upper) / 2;
  const comparison: BaselineComparison = invalidScenarios.has(id)
    ? {
        status: 'unverified',
        measuredMs,
        reason: 'the complete sample set did not pass validation, correctness and every hard deadline',
      }
    : compareToBaseline({
        measuredMs,
        baseline: findBaseline({
          baselines,
          scenarioId: id,
          scenarioVersion: scenario.version,
          profile: scenario.profile,
          backend: first.backend,
          context: first.context,
        }),
        tolerance: baselines.tolerance,
        measurementVersion:
          baselines.measurementVersion === MEASUREMENT_VERSION
            ? first.measurementVersion
            : baselines.measurementVersion,
      });
  result.comparisons.push({
    scenarioId: id,
    sample: null,
    basis: 'median',
    samples: observations,
    measuredMs,
    budgetMs: scenario.budgetMs,
    correctness: observations.every((entry) => entry.status === 'visible' && entry.correctness === 'observed')
      ? 'observed'
      : 'unconfirmed',
    responsiveness: observations.every(
      (entry) => entry.measuredMs <= scenario.budgetMs && entry.responsiveness === 'within_target',
    )
      ? 'within_target'
      : 'unconfirmed',
    comparison,
  });
  if (comparison.status === 'regressed') {
    deadlineProblems.push(
      `${SCENARIO_ARCHIVE} (${id} median): regressed to ${measuredMs}ms against the reviewed ${comparison.referenceMs}ms baseline (limit ${Math.round(comparison.limitMs)}ms).`,
    );
  } else if (comparison.status === 'unverified' && scenario.comparison === 'required') {
    deadlineProblems.push(
      `${SCENARIO_ARCHIVE} (${id} median): comparison is unverified (${comparison.reason}); a required scenario cannot pass without a reviewed baseline and valid samples.`,
    );
  }
}

/** A median compares only a complete set of distinct samples from one build, backend and context. */
function checkCohortSamples(input: {
  scenario: MeasuredScenario;
  observations: ScenarioObservation[];
  first: ScenarioObservation;
  tally: ScenarioTally;
  problems: string[];
}): void {
  const { scenario, observations, first, tally, problems } = input;
  const { id } = scenario;
  const { invalidScenarios } = tally;
  if (observations.length !== scenario.samples || tally.samplesSeen.get(id)?.size !== scenario.samples) {
    problems.push(
      `${SCENARIO_ARCHIVE}: scenario ${id} needs exactly ${scenario.samples} distinct samples for median comparison.`,
    );
    invalidScenarios.add(id);
  }
  if (
    !first.buildId ||
    observations.some(
      (entry) =>
        entry.buildId !== first.buildId ||
        entry.backend !== first.backend ||
        !samePerformanceContext(entry.context, first.context),
    )
  ) {
    problems.push(
      `${SCENARIO_ARCHIVE}: scenario ${id} mixes build, backend or measurement context, or has no build identity.`,
    );
    invalidScenarios.add(id);
  }
}
