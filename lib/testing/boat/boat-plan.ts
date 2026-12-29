import { type MigrationDrift, driftLine, readsSharedStack } from '../local-stack/migration-drift';

// Which groups of a printed plan run on this workstation and which on Boat, for verify-on-boat.ts.

/**
 * Groups whose medians measure this workstation's wall clock. Every other group may run on Boat:
 * lab groups count requests, payloads and renders, which repeat on any machine (CI gates on them),
 * layout groups check computed boxes, and visual groups render in the pinned Playwright image on
 * linux/amd64 (lib/testing/runner/visual-browser.ts). On a Boat `large` machine that image renders
 * the references as the workstation does: measured, at most 13 pixels an image differ, each by 1 of
 * 255, under the comparison's threshold (werk-flow/werkflow-planning#294).
 */
export const WALL_CLOCK_GROUP = /^audit:performance/;
/**
 * Groups that cost this workstation less than a Boat run's fixed upload and setup, about 95 s of
 * machine time: a SQL group takes about 1 s against the shared stack and a static gate up to 35 s.
 * Type-aware lint takes 170 to 370 s and 3 to 4 GB, the load Boat takes off. `unit:all` took over
 * 20 min on netcup on 2026-12-20, past its watchdog, and 6 min on Boat.
 */
const CHEAP_HERE = /^(?:sql:|static:(?!lint$))/;
/** The static group that type-checks the whole repository, which a small machine refuses (typeCheckRefusal). */
export const TYPE_CHECK_GROUP = 'static:typecheck';

/** The groups a printed plan runs. */
function plannedRuns(plan: string): string[] {
  return [...plan.matchAll(/^RUN +(\S+)/gm)].map((match) => match[1] ?? '');
}

/** Match the planner's one explicit execution to the exact group the machine will receive. */
export function singleSqlRun(plan: string, args: readonly string[]): boolean {
  const group = args.indexOf('--group');
  if (group < 0 || !args.includes('--fresh')) return false;
  const rows = plan.split('\n').filter((line) => /^\s*(RUN|REUSE)\b/.test(line));
  const id = /^RUN +(sql:[^,\s]+) \| Explicit selection \| \d+ proof inputs \| .+$/.exec(rows[0] ?? '')?.[1];
  return rows.length === 1 && id !== undefined && id === args[group + 1];
}

/** The first group a printed plan runs that measures this workstation's wall clock. */
export function wallClockGroup(plan: string): string | undefined {
  return plannedRuns(plan).find((id) => WALL_CLOCK_GROUP.test(id));
}

/**
 * Why a printed plan costs less here than on Boat: it runs no group, or only cheap groups of which
 * at most one is not a SQL group. Undefined when Boat may run it.
 */
export function cheapPlanReason(plan: string, refusesTypeCheck = false): string | undefined {
  const runs = plannedRuns(plan);
  if (refusesTypeCheck && runs.includes(TYPE_CHECK_GROUP)) return undefined;
  if (!runs.every((id) => CHEAP_HERE.test(id))) return undefined;
  const others = runs.filter((id) => !id.startsWith('sql:'));
  if (others.length > 1) return undefined;
  if (runs.length === 0) return 'the plan runs no group, which is cheaper here.';
  if (runs.length === 1) return `a single ${runs.join('')} is cheaper here.`;
  const sql = runs.length - others.length;
  return `${sql} SQL groups${others.length ? ` and ${others.join('')}` : ''} are cheaper here.`;
}

/**
 * Why a cheap plan runs here, or undefined when Boat may run it. A cheap plan that reads the shared
 * stack goes to Boat while that stack's migrations drift from this tree's, with one line naming the
 * drift: Boat starts a fresh stack at this tree's migrations, so the plan tests this tree's schema.
 */
export function cheapLocalReason(
  plan: string,
  readDrift: () => MigrationDrift | undefined,
  refusesTypeCheck = false,
): string | undefined {
  const cheap = cheapPlanReason(plan, refusesTypeCheck);
  if (!cheap || !readsSharedStack(plannedRuns(plan))) return cheap;
  const drift = driftLine(readDrift());
  if (!drift) return cheap;
  console.info(`[verify] ${drift} Boat runs the plan on a fresh stack at this tree's migrations.`);
  return undefined;
}

/**
 * Whether a group stays blocked on this workstation when Boat is unavailable: every group but the
 * cheap ones and the timed wall-clock groups, which run here by design. Type-aware lint,
 * `ui:contracts` and every other browser group, an untimed wall-clock group among them: run here
 * together, they overloaded the shared PC for hours. While the shared stack lacks a migration of this
 * tree, a group that reads the stack waits for Boat too: a pass or a failure would test the old schema.
 */
export function heldBackHere(id: string, untimed: boolean, stackLacksMigration: boolean): boolean {
  if (stackLacksMigration && readsSharedStack([id])) return true;
  return !CHEAP_HERE.test(id) && (untimed || !WALL_CLOCK_GROUP.test(id));
}
