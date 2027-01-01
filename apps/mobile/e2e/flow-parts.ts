// Both workflow matrices and Check use these same one-based numbers.
export const FLOW_PARTS = Array.from({ length: 3 }, (_, index) => index + 1);
if (import.meta.main) console.info(`parts=${JSON.stringify(FLOW_PARTS)}`);

const OFFLINE = 'today-offline.yaml';
const SHELL = 'shell.yaml';
/** Flows that take several times as long as the others, which count 1. Android runs each twice, under a time limit. */
const LONG: Readonly<Record<string, number>> = {
  'work-report.yaml': 6,
  'dictation.yaml': 3,
  'visit-outcome.yaml': 2,
};
const length = (name: string): number => LONG[name] ?? 1;

/** Each file goes to the part with the least to do so far, the longest first. */
function dealOut(names: readonly string[]): string[][] {
  const parts = FLOW_PARTS.map(() => ({ files: new Array<string>(), load: 0 }));
  for (const name of names.toSorted().toSorted((a, b) => length(b) - length(a))) {
    const next = parts.reduce((least, part) => (part.load < least.load ? part : least));
    next.files.push(name);
    next.load += length(name);
  }
  return parts.map(({ files }) => files);
}

/** Sorts before it deals out files: each runner reads its own checkout in filesystem order. */
export function flowPlan(names: readonly string[], part: number | undefined, queue: boolean) {
  if (part !== undefined && !FLOW_PARTS.includes(part)) throw new Error(`Unknown flow part: ${part}`);
  for (const required of [OFFLINE, SHELL])
    if (!names.includes(required)) throw new Error(`Missing required flow: ${required}`);

  const files = part === undefined ? names.toSorted() : dealOut(names)[part - 1];
  if (!files?.length) throw new Error(`No flows in part ${part}`);
  // The encryption check needs the day this flow leaves behind. Even a shell run would erase it.
  const checkStore = files.includes(OFFLINE);
  const flows = checkStore ? [...files.filter((name) => name !== OFFLINE), OFFLINE] : files;
  const gestures = queue ? flows.filter((name) => name === SHELL) : flows;
  return { flows, gestures, checkStore };
}

export const KEYBOARD_CHECK = 'Keyboard ready';

// Maestro copies the driver's growing log into each flow's folder. Stop at the first
// snapshot with the error, even if a later failure has the same lines.
export function secondStart(run: {
  platform: 'ios' | 'android';
  start: 1 | 2;
  keyboard: boolean;
  flows: readonly { file: string; name: string }[];
  output: string;
  xctest: ReadonlyMap<string, string>;
}) {
  if (run.platform !== 'ios' || run.start !== 1) return;
  const results = new Map(
    Array.from(run.output.matchAll(/^\[(Passed|Failed)\] (.+) \([^)]+\)$/gm), ([, result, name]) => [
      name,
      result,
    ]),
  );
  if (run.keyboard) {
    const keyboard = run.xctest.get(KEYBOARD_CHECK);
    if (!keyboard || keyboard.includes('kAXErrorInvalidUIElement')) return;
    if (results.get(KEYBOARD_CHECK) !== 'Passed') return;
  }

  const server = '-[maestro_driver_iosUITests.maestro_driver_iosUITests testHttpServer]';
  let earlierFailure = false;
  for (const [index, { name }] of run.flows.entries()) {
    const log = run.xctest.get(name);
    if (!log) return;
    const error = /^.*: error: .*kAXErrorInvalidUIElement\b.*$/m.exec(log);
    if (error) {
      if (results.get(name) !== 'Failed' || !error[0].includes(`${server} : Failed to resolve query:`))
        return;
      // XCTest can log a request after teardown. A new request before it means the driver went on.
      const end = log.slice(error.index + error[0].length);
      const failure = end.indexOf(`Test Case '${server}' failed (`);
      if (
        failure < 0 ||
        /^(?:Test Case |Restarting )|: error: |\[FlyingFox\] .*request: /m.test(end.slice(0, failure)) ||
        !end.slice(failure).includes('Restarting after unexpected exit, crash, or test timeout')
      )
        return;
      return { name, files: run.flows.slice(index).map(({ file }) => file), earlierFailure };
    }
    if (results.get(name) !== 'Passed') earlierFailure = true;
  }
}
