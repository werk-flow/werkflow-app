// Collects the review findings of the PRs closed in the `--days` days before `--until` (UTC) into
// findings.jsonl and summary.json under ~/scratch/review-mining/<until>/, for the mistake-mining
// skill (.claude/skills/mistake-mining/SKILL.md). The repository is public: the output stays out.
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
