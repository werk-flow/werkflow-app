// Usage: bun scripts/ci/vercel-budget.ts <now in epoch seconds>, for .github/scripts/staging-budget.sh.
// Reads the answer of GET /v6/deployments as the first line, then a charge per line. Prints "within"
// or "over". The repository is public, so a failure says nothing about the answer.
import {
  type Charge,
  parseBuildStarts,
  parseCharge,
  withinBuildBudget,
} from '../../lib/testing/ci/vercel-budget';

try {
  let buildStarts: number[] | undefined;
  const charges: Charge[] = [];
  for await (const line of console) {
    if (!line.trim()) continue;
    if (!buildStarts) {
      buildStarts = parseBuildStarts(JSON.parse(line));
      continue;
    }
    const charge = parseCharge(line);
    if (charge) charges.push(charge);
  }
  const now = Number(process.argv[2]) * 1000;
  console.log(withinBuildBudget(charges, buildStarts ?? [], now) ? 'within' : 'over');
} catch {
  console.error('The charges could not be read.');
  process.exitCode = 1;
}
