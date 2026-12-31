export type RunInventoryEntry = {
  runKey: string;
  status: string;
  lane: string;
  suite: string;
  target?: string | null;
  grep?: string | null;
  world?: { runId: string } | null;
  classification?: string | null;
  retainedAt?: string | null;
  cleanedAt?: string | null;
};

type RetainedWorldState = 'none' | 'open' | 'cleaned';

function retainedWorldState(
  entry: Pick<RunInventoryEntry, 'world' | 'retainedAt' | 'cleanedAt'>,
): RetainedWorldState {
  if (!entry.world) return 'none';
  if (entry.cleanedAt) return 'cleaned';
  if (entry.retainedAt) return 'open';
  return 'none';
}

/** How many of the latest runs the list shows. */
const RECENT_LIMIT = 30;

export function formatRunInventory(entries: readonly RunInventoryEntry[]): string[] {
  const openEntries = entries.filter((entry) => retainedWorldState(entry) === 'open');
  const lines = [
    'run key | result | lane/suite/target | selection | world | retained world | classification',
  ];

  for (const entry of entries.slice(-RECENT_LIMIT)) {
    lines.push(
      [
        entry.runKey,
        entry.status,
        `${entry.lane}/${entry.suite}/${entry.target ?? 'cloud'}`,
        entry.grep ?? 'full',
        entry.world?.runId ?? 'no-world',
        retainedWorldState(entry),
        entry.classification ?? 'unclassified',
      ].join(' | '),
    );
  }

  if (openEntries.length > 0) {
    lines.push(
      `[werkflow-test] Open retained run keys: ${openEntries.map((entry) => entry.runKey).join(', ')}`,
    );
  }
  lines.push(`[werkflow-test] Open retained worlds: ${openEntries.length}`);
  return lines;
}
