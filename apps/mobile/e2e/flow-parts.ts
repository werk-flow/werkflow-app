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

const DRIVER = '-[maestro_driver_iosUITests.maestro_driver_iosUITests testHttpServer]';

// The driver's test never ends by itself, so its failure is the driver's end. Maestro copies the interrupted
// flow's log seconds before XCTest writes that it restarts, so do not ask for that line.
// The driver survives some errors, so only the last one before its end says why it ended. A request after that
// error means the driver went on.
function driverCrashed(log: string): boolean {
  const end = log.indexOf(`Test Case '${DRIVER}' failed (`);
  if (end < 0) return false;
  const last = log.slice(log.lastIndexOf(': error: ', end), end);
  return (
    last.startsWith(`: error: ${DRIVER} : Failed to resolve query:`) &&
    /^.*kAXErrorInvalidUIElement\b/.test(last) &&
    !/^(?:Test Case |Restarting )|\[FlyingFox\] .*request: /m.test(last)
  );
}

// Maestro copies the driver's growing log into each flow's folder, so the first flow whose log holds the crash is
// the interrupted one.
export function secondStart(run: {
  platform: 'ios' | 'android';
  start: 1 | 2;
  keyboard: boolean;
  flows: readonly { file: string; name: string }[];
  output: string;
  appCrashed: boolean;
  xctest: ReadonlyMap<string, string>;
}) {
  // An app that died is a real failure, and it can take the driver with it.
  if (run.platform !== 'ios' || run.start !== 1 || run.appCrashed) return;
  const results = new Map(
    Array.from(run.output.matchAll(/^\[(Passed|Failed)\] (.+) \([^)]+\)$/gm), ([, result, name]) => [
      name,
      result,
    ]),
  );
  if (run.keyboard) {
    const keyboard = run.xctest.get(KEYBOARD_CHECK);
    if (!keyboard || driverCrashed(keyboard)) return;
    if (results.get(KEYBOARD_CHECK) !== 'Passed') return;
  }

  let earlierFailure = false;
  for (const [index, { name }] of run.flows.entries()) {
    const log = run.xctest.get(name);
    if (!log) return;
    if (driverCrashed(log)) {
      if (results.get(name) !== 'Failed') return;
      return { name, files: run.flows.slice(index).map(({ file }) => file), earlierFailure };
    }
    if (results.get(name) !== 'Passed') earlierFailure = true;
  }
}
