import * as fs from 'node:fs';
import { resolve } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { browserRunPaths } from './run-paths';
import { isJsonRecord } from '../../supabase/json';

/**
 * A diagnostic replay starts a failed test from its beginning on the world the failed run left
 * behind, so the writes of every stage the failed run completed are already there. Twice a replay
 * met earlier writes and failed on them (A1-41 stock movements on 2026-09-24, A5's apprentice
 * default on 2026-10-05). The replay therefore prints the stages the source run completed, read
 * from its retained trace, and a second replay of the same test on the same world is refused:
 * the first replay's writes make it no valid observation.
 */

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_FILE_HEADER = 0x04034b50;
const ZIP64_MARKER = 0xffffffff;

// Replay already holds the archive. Failure output reads only the directory and matching entries.
function zipRange(zip: Buffer | number, offset: number, length: number): Buffer {
  if (typeof zip !== 'number') return zip.subarray(offset, offset + length);
  const bytes = Buffer.alloc(length);
  if (fs.readSync(zip, bytes, 0, length, offset) !== length) throw new Error('Truncated trace');
  return bytes;
}

function* traceEntries(
  zip: Buffer | number,
  matches: (name: string) => boolean,
  budget: { remaining: number },
): Generator<Buffer> {
  let size: number;
  if (typeof zip === 'number') {
    const stat = fs.fstatSync(zip);
    if (!stat.isFile()) return;
    size = stat.size;
  } else size = zip.length;
  if (size < 22) return;
  // Playwright writes no ZIP comment. Keep support for commented archives in replay.
  const tail = typeof zip === 'number' ? zipRange(zip, size - 22, 22) : zip;
  const searchStart = Math.max(0, tail.length - 22 - 0xffff);
  let end = tail.length - 22;
  while (end >= searchStart && tail.readUInt32LE(end) !== END_OF_CENTRAL_DIRECTORY) end--;
  if (end < searchStart) return;
  const entryCount = tail.readUInt16LE(end + 10);
  const directorySize = tail.readUInt32LE(end + 12);
  const directoryStart = tail.readUInt32LE(end + 16);
  if (directoryStart === ZIP64_MARKER || directoryStart + directorySize !== size - tail.length + end) return;
  if (typeof zip === 'number' && directorySize > 8 * 1024 ** 2) return;
  const directory = zipRange(zip, directoryStart, directorySize);
  let offset = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > directory.length || directory.readUInt32LE(offset) !== CENTRAL_DIRECTORY_ENTRY) return;
    const central = directory.subarray(offset);
    const nameLength = central.readUInt16LE(28);
    offset += 46 + nameLength + central.readUInt16LE(30) + central.readUInt16LE(32);
    if (offset > directory.length) return;
    const name = central.toString('utf8', 46, 46 + nameLength);
    if (!matches(name)) continue;
    const method = central.readUInt16LE(10);
    const compressedSize = central.readUInt32LE(20);
    const rawSize = central.readUInt32LE(24);
    const localOffset = central.readUInt32LE(42);
    const cost = Math.max(compressedSize, rawSize);
    if (!rawSize || cost === ZIP64_MARKER || cost > budget.remaining || localOffset + 30 > directoryStart)
      continue;
    const local = zipRange(zip, localOffset, 30);
    if (local.readUInt32LE(0) !== LOCAL_FILE_HEADER || local.readUInt16LE(8) !== method) continue;
    const dataStart = localOffset + 30 + nameLength + local.readUInt16LE(28);
    if (dataStart + compressedSize > directoryStart || local.readUInt16LE(26) !== nameLength) continue;
    if (zipRange(zip, localOffset + 30, nameLength).toString('utf8') !== name) continue;
    if (central.readUInt16LE(8) & 1 || (method !== 0 && method !== 8)) continue;
    budget.remaining -= cost;
    const data = zipRange(zip, dataStart, compressedSize);
    try {
      const raw = method === 0 ? data : inflateRawSync(data, { maxOutputLength: rawSize });
      if (raw.length === rawSize && crc32(raw) === central.readUInt32LE(16)) yield raw;
    } catch {
      // -- A damaged stream supplies no evidence. Other contexts can still be readable.
    }
  }
}

export function readZipEntry(zip: Buffer, entryName: string): Buffer | null {
  for (const entry of traceEntries(zip, (name) => name === entryName, { remaining: ZIP64_MARKER }))
    return entry;
  return null;
}

export type TraceStages = {
  /** Titles of the top-level `test.step` stages that finished without an error, in order. */
  completed: string[];
  /** The first top-level stage that ended with an error or never ended. */
  failed: string | null;
  /** True once the test body ran anything outside its hooks, so it may have written. */
  bodyStarted: boolean;
};

function traceEvent(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line);
    return isJsonRecord(value) ? value : null;
  } catch {
    // -- Invalid lines supply no trace evidence.
    return null;
  }
}

const NETWORK_CHANGE = 'net::ERR_NETWORK_CHANGED';

function traceHasNetworkChange(path: string, budget: { remaining: number }): boolean {
  const file = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const network = (name: string) => /^(?:\d+-)?trace\.network$/.test(name);
    for (const bytes of traceEntries(file, network, budget)) {
      for (const [line] of bytes.toString('utf8').matchAll(/[^\n]+/g)) {
        if (!line.includes('_failureText')) continue;
        const event = traceEvent(line);
        if (event?.type !== 'resource-snapshot' || !isJsonRecord(event.snapshot)) continue;
        const response = event.snapshot.response;
        if (isJsonRecord(response) && response._failureText === NETWORK_CHANGE) return true;
      }
    }
    return false;
  } finally {
    fs.closeSync(file);
  }
}

/** Display only. The original failure and verification reason are inputs to retry policy. */
export function browserFailureSummary(input: {
  repositoryRoot: string;
  runKey: string;
  message: string;
}): string {
  const { message } = input;
  const instruction = 'Check the cause and classify the failure manually.';
  if (message.includes(NETWORK_CHANGE) && message.endsWith(instruction)) return message;
  try {
    const { results } = browserRunPaths(fs.realpathSync(input.repositoryRoot), input.runKey);
    if (fs.realpathSync(results) !== results) return message;
    const budget = { remaining: 16 * 1024 ** 2 };
    for (const test of fs.readdirSync(results, { withFileTypes: true })) {
      if (!test.isDirectory()) continue;
      try {
        if (!traceHasNetworkChange(resolve(results, test.name, 'trace.zip'), budget)) continue;
        const error = message.includes(NETWORK_CHANGE) ? 'this network error' : NETWORK_CHANGE;
        return [message, `Playwright trace recorded ${error}. ${instruction}`].filter(Boolean).join('\n');
      } catch {
        // -- One missing or damaged trace must not hide another test's trace.
      }
    }
  } catch {
    // -- Missing or unreadable results leave the original failure visible.
  }
  return message;
}

/** The stages of a test from the event lines of Playwright's `test.trace`. */
export function traceStages(traceText: string): TraceStages {
  const stages: { callId: string; title: string }[] = [];
  const ended = new Map<string, boolean>();
  let bodyStarted = false;
  for (const line of traceText.split('\n')) {
    const event = traceEvent(line);
    if (!event || typeof event.callId !== 'string') continue;
    if (event.type === 'after') {
      ended.set(event.callId, event.error === undefined);
      continue;
    }
    if (event.type !== 'before' || event.parentId !== undefined) continue;
    if (event.method !== 'hook' && event.method !== 'test.attach') bodyStarted = true;
    if (event.method === 'test.step' && typeof event.title === 'string')
      stages.push({ callId: event.callId, title: event.title });
  }
  return {
    completed: stages.filter((stage) => ended.get(stage.callId) === true).map((stage) => stage.title),
    failed: stages.find((stage) => ended.get(stage.callId) !== true)?.title ?? null,
    bodyStarted,
  };
}

/** The describe and title path of a test, without its leading file segment. */
function titlePath(segments: readonly string[]): string {
  return segments.slice(1).join(' › ');
}

/**
 * The stages of `testId` in a run's retained results. A failed test leaves `trace.zip` beside
 * Playwright's `error-context.md`, whose Name line identifies the test. A single trace of a run
 * whose only failed test is `testId` needs no name.
 */
export function retainedTestStages(input: {
  resultsDirectory: string;
  testId: string;
  failedTestIds: readonly string[];
}): TraceStages | null {
  if (!fs.existsSync(input.resultsDirectory)) return null;
  const traces = fs
    .readdirSync(input.resultsDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => resolve(input.resultsDirectory, entry.name))
    .filter((directory) => fs.existsSync(resolve(directory, 'trace.zip')));
  const wanted = titlePath(input.testId.split(' › '));
  const named = traces.find((directory) => {
    const contextPath = resolve(directory, 'error-context.md');
    if (!fs.existsSync(contextPath)) return false;
    const nameLine = fs
      .readFileSync(contextPath, 'utf8')
      .split('\n')
      .find((line) => line.startsWith('- Name: '));
    return (
      nameLine !== undefined && titlePath(nameLine.slice('- Name: '.length).trim().split(' >> ')) === wanted
    );
  });
  const onlyFailure =
    traces.length === 1 && input.failedTestIds.length === 1 && input.failedTestIds[0] === input.testId
      ? traces[0]
      : undefined;
  const directory = named ?? onlyFailure;
  if (!directory) return null;
  try {
    const text = readZipEntry(fs.readFileSync(resolve(directory, 'trace.zip')), 'test.trace');
    return text ? traceStages(text.toString('utf8')) : null;
  } catch {
    // -- A damaged trace only removes the optional stage notice; the replay still runs.
    return null;
  }
}

/** What a replay of `testId` meets on the retained world of `sourceRunKey`. */
export function replayStageNotice(input: {
  sourceRunKey: string;
  testId: string;
  /** The test's outcome in the source run; undefined when it never ran there. */
  sourceStatus: string | undefined;
  stages: TraceStages | null;
}): string {
  const title = input.testId.split(' › ').at(-1) ?? input.testId;
  const prefix = `Replay of "${title}" on the world of ${input.sourceRunKey}:`;
  if (input.sourceStatus === 'passed')
    return `${prefix} it passed in the source run, so every write it makes already persists in this world.`;
  if (input.sourceStatus === undefined || input.sourceStatus === 'skipped')
    return `${prefix} it did not run in the source run.`;
  if (!input.stages)
    return `${prefix} no retained trace names its stages. Assume the writes it made before the failure persist; the replay starts the test from its beginning.`;
  const last = input.stages.completed.at(-1);
  const failed = input.stages.failed ? ` It failed in "${input.stages.failed}".` : '';
  if (last)
    return `${prefix} the source run completed ${input.stages.completed.length} stage(s), the last "${last}".${failed} Their writes persist in this world, and the replay starts the test from its beginning.`;
  if (input.stages.bodyStarted)
    return `${prefix} the source run completed no stage.${failed} Writes it made before the failure persist in this world.`;
  return `${prefix} the source run failed before the test body, so it wrote nothing beyond its setup.`;
}

type ReplayRun = {
  runKey: string;
  lane: string;
  sourceRunKey?: string | null;
  /** A fresh-world diagnostic never touched the retained world. */
  diagnosticWorld?: 'retained' | 'fresh' | undefined;
  status: string;
  retainedAt?: string | null;
  cleanedAt?: string | null;
  outcomes?: readonly { id: string; status: string }[];
};

/**
 * Refuses a replay of a test that an earlier replay already executed on the same retained world.
 * Only an earlier diagnostic run that recorded an executed outcome for the test counts, so the
 * first replay, and a replay whose earlier attempt stopped before the test ran, always start.
 */
export function repeatedReplayProblem(input: {
  sourceRunKey: string;
  selectedTestIds: readonly string[];
  suite: string;
  grep: string;
  runs: readonly ReplayRun[];
}): string | undefined {
  const selected = new Set(input.selectedTestIds);
  const earlier = input.runs.filter(
    (run) =>
      run.lane === 'diagnostic' &&
      run.diagnosticWorld !== 'fresh' &&
      run.sourceRunKey === input.sourceRunKey &&
      (run.outcomes ?? []).some((outcome) => selected.has(outcome.id) && outcome.status !== 'skipped'),
  );
  if (!earlier.length) return undefined;
  const cleanups = [
    input.sourceRunKey,
    ...earlier.filter((run) => run.retainedAt && !run.cleanedAt).map((run) => run.runKey),
  ].map((runKey) => `bun run test:runs cleanup ${runKey}`);
  return [
    `Diagnostic replay refused: ${earlier.map((run) => `${run.runKey} (${run.status})`).join(', ')} already replayed this test on the retained world of ${input.sourceRunKey}. Those writes persist there, so a second replay is no valid observation.`,
    `Clean the world: ${cleanups.join(' && ')}`,
    `Then observe on a fresh world: bun run test:${input.suite}:focused --grep "${input.grep}", or bun run test:verify for the group.`,
  ].join('\n');
}
