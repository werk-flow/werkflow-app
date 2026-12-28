// Both workflow matrices and Check use these same one-based numbers.
export const FLOW_PARTS = Array.from({ length: 2 }, (_, index) => index + 1);
if (import.meta.main) console.info(`parts=${JSON.stringify(FLOW_PARTS)}`);

const OFFLINE = 'today-offline.yaml';
const SHELL = 'shell.yaml';

/** Sort before dealing out files: each runner reads its own checkout in filesystem order. */
export function flowPlan(names: readonly string[], part: number | undefined, queue: boolean) {
  if (part !== undefined && !FLOW_PARTS.includes(part)) throw new Error(`Unknown flow part: ${part}`);
  for (const required of [OFFLINE, SHELL])
    if (!names.includes(required)) throw new Error(`Missing required flow: ${required}`);

  const files = names
    .toSorted()
    .filter((_, index) => part === undefined || index % FLOW_PARTS.length === part - 1);
  if (!files.length) throw new Error(`No flows in part ${part}`);
  // The encryption check needs the day this flow leaves behind. Even a shell run would erase it.
  const checkStore = files.includes(OFFLINE);
  const flows = checkStore ? [...files.filter((name) => name !== OFFLINE), OFFLINE] : files;
  const gestures = queue ? flows.filter((name) => name === SHELL) : flows;
  return { flows, gestures, checkStore };
}
