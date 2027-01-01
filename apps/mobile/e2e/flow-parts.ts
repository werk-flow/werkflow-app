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
