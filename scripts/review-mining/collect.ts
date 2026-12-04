// Collects every review finding of the pull requests closed in a window into a JSON Lines file
// outside the repository, for the mistake-mining skill (.claude/skills/mistake-mining/SKILL.md).
//
//   bun scripts/review-mining/collect.ts [--days 30] [--until YYYY-MM-DD] [--repo owner/name] [--out <folder>]
//
// The window is the `--days` days before `--until` (default: today, UTC). The output folder
// defaults to ~/scratch/review-mining/<until>/ and receives findings.jsonl and summary.json.
// Reads GitHub only; the repository is public, so the output never goes into it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { collectFindings, windowEnding } from '../../lib/review-mining/collect';
import { ghReader } from '../../lib/review-mining/github';

const { values } = parseArgs({
  options: {
    days: { type: 'string', default: '30' },
    until: { type: 'string', default: new Date().toISOString().slice(0, 10) },
    repo: { type: 'string', default: 'werk-flow/werkflow-app' },
    out: { type: 'string' },
  },
});

const window = windowEnding(values.until, Number(values.days));
const folder = resolve(values.out ?? join(homedir(), 'scratch', 'review-mining', values.until));
const repositoryRoot = resolve(import.meta.dir, '../..');
if (folder === repositoryRoot || folder.startsWith(`${repositoryRoot}/`))
  throw new Error('The output holds review text; write it outside the repository');

console.log(
  `[review-mining] collecting ${values.repo} PRs closed ${window.since.toISOString()} to ${window.until.toISOString()}`,
);
const { rows, summary } = await collectFindings(ghReader(values.repo), window);
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, 'findings.jsonl'), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
writeFileSync(join(folder, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
console.log(`[review-mining] ${rows.length} findings in ${join(folder, 'findings.jsonl')}`);
