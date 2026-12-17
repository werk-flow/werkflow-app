// The two steps of the fingerprint check that only talk to GitHub (docs/technical/architecture.md,
// "Native changes"). Neither needs an install. `scope` runs in native-fingerprint.yml with a
// read-only token and says whether the pull request owes fingerprints. `label` runs from main in
// native-change-label.yml and reads its run from the event file, never from an argument.
// Usage: bun scripts/ci/native-change.ts <scope|label>
import { appendFileSync, readFileSync } from 'node:fs';
import {
  at,
  type GitHubRequest,
  labelNativeChange,
  numberAt,
  touchesNativeInput,
} from '../../lib/mobile/native-change-label';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
}

const github: GitHubRequest = (method, path, body) =>
  fetch(`${required('GITHUB_API_URL')}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${required('GH_TOKEN')}`,
      'x-github-api-version': '2022-11-28',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const repository = required('GITHUB_REPOSITORY');
const event: unknown = JSON.parse(readFileSync(required('GITHUB_EVENT_PATH'), 'utf8'));
const step = process.argv[2];
if (step === 'scope') {
  const owed = await touchesNativeInput(github, repository, numberAt(event, 'pull_request', 'number'));
  console.info(owed ? 'The pull request touches a native input.' : 'No native input changed.');
  appendFileSync(required('GITHUB_OUTPUT'), `owed=${owed}\n`);
} else if (step === 'label') {
  for (const line of await labelNativeChange(github, repository, at(event, 'workflow_run')))
    console.info(line);
} else throw new Error('Usage: bun scripts/ci/native-change.ts <scope|label>');
