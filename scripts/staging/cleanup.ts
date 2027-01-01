import { isRunId } from '../../lib/testing/staging/runs';
import { isUuid } from '../../lib/validation/uuid';
import { cleanUp, loadKit } from './kit';

// `bun run staging:cleanup` removes staging runs older than a day.
// `-- --run <run id>` removes that run now (.claude/skills/staging-journey/SKILL.md), and only with
// `--actor <actor id>` also one kept for the owner's test. Each run's organizations and account go
// through the app's own deletion paths.

const [runFlag, runId, actorFlag, actorId, ...rest] = process.argv.slice(2);
const runNamed = runFlag === '--run' && runId !== undefined && isRunId(runId);
const actorNamed = actorFlag === '--actor' && actorId !== undefined && isUuid(actorId);
if ((runFlag !== undefined && !runNamed) || (actorFlag !== undefined && !actorNamed) || rest.length > 0) {
  console.error('[staging] Usage: bun run staging:cleanup [-- --run <run id> [--actor <actor id>]]');
  process.exit(2);
}
process.exitCode = (await cleanUp(loadKit(), runId ?? null, actorId ?? null)) ? 0 : 1;
