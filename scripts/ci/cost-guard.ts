import { execFileSync, spawnSync } from 'node:child_process';
import { verifyIntegrationCost } from '../../lib/testing/ci/cost-guard';
import {
  commitLine,
  readCommitBinding,
  readQueueBindings,
  type GitHubRead,
} from '../../lib/testing/ci/list-growth-approval';
import { pullRequestsOf } from '../../lib/testing/ci/measurement';
import type { IntegrationCost } from '../../lib/testing/selection/integration-cost';

type NoticeInput = {
  cost: IntegrationCost;
  fullReason: string | undefined;
  repository: string;
  environment: NodeJS.ProcessEnv;
};

function queuePulls(input: NoticeInput, name: string, read: GitHubRead): number[] {
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: input.repository, encoding: 'utf8' }).trim();
  const base = input.environment.CI_BASE_SHA;
  if (!base) throw new Error('The queue base was not supplied.');
  const mergeBase = git('merge-base', base, 'HEAD');
  const line = commitLine(git('rev-list', '--parents', '--topo-order', `${mergeBase}..HEAD`), mergeBase);
  if ('unreadable' in line) throw new Error(line.unreadable);
  const queue = readQueueBindings(name, read);
  if ('unreadable' in queue) throw new Error(queue.unreadable);
  return [
    ...new Set(
      line.map((commit) => {
        const binding = readCommitBinding(name, commit, queue, read);
        if (!binding) throw new Error(`No pull request binds queue commit ${commit}.`);
        if ('unreadable' in binding) throw new Error(binding.unreadable);
        return binding.pr;
      }),
    ),
  ];
}

export function costNotice(input: NoticeInput): string {
  const { environment, repository, cost, fullReason } = input;
  if (environment.CI_EVENT !== 'pr' && environment.CI_EVENT !== 'integration') return '';
  const name = environment.GITHUB_REPOSITORY ?? 'werk-flow/werkflow-app';
  const read: GitHubRead = (...args) => {
    const answer = spawnSync('gh', ['api', ...args], { cwd: repository, encoding: 'utf8' });
    return answer.status === 0 ? answer.stdout : undefined;
  };
  return verifyIntegrationCost({
    cost,
    fullReason,
    repository: name,
    read,
    pulls: () => {
      const named = pullRequestsOf(environment.CI_PRS);
      if ('unreadable' in named) throw new Error(named.unreadable);
      // A GitHub queue ref names its tail PR only. The stand-in runner names its entire batch.
      if (environment.CI_EVENT === 'integration' && environment.GITHUB_ACTIONS === 'true') {
        const batch = queuePulls(input, name, read);
        if (named.length !== 1 || !named.every((pr) => batch.includes(pr)))
          throw new Error('The queue commits do not include the entry named by this run.');
        return batch;
      }
      return named;
    },
  });
}
