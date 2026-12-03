import { z } from 'zod';
import type { GitHubRead } from './list-growth-approval';

const openIssuesSchema = z.array(
  z.array(z.object({ number: z.number().int().positive(), pull_request: z.unknown().optional() })),
);

export function openCiAlerts(repository: string, read: GitHubRead): Set<number> {
  const answer = read(
    '--paginate',
    '--slurp',
    `repos/${repository}/issues?state=open&labels=ci-alert&per_page=100`,
  );
  if (answer === undefined) throw new Error('The open CI alerts cannot be read.');
  return new Set(
    openIssuesSchema
      .parse(JSON.parse(answer))
      .flat()
      .filter((issue) => issue.pull_request === undefined)
      .map((issue) => issue.number),
  );
}

/** Like the review broker, treat a visible reference to an open ci-alert as an alert fix. */
export function referencedCiAlert(
  body: string,
  repository: string,
  open: () => ReadonlySet<number>,
): number | undefined {
  const references = body.matchAll(
    /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)\b|(?<![\w/.-])(?:([\w.-]+\/[\w.-]+))?#(\d+)\b/gi,
  );
  for (const [, urlRepository, urlNumber, shortRepository, shortNumber] of references) {
    const target = urlRepository ?? shortRepository;
    const number = Number(urlNumber ?? shortNumber);
    if ((!target || target.toLowerCase() === repository.toLowerCase()) && open().has(number)) return number;
  }
  return undefined;
}
