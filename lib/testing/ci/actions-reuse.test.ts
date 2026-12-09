import { expect, test } from 'bun:test';
import { actionsPassedTree } from './actions-reuse';

const COMMIT = 'c'.repeat(40);
function queueRun(conclusion: string | null, head = COMMIT) {
  return {
    head_sha: head,
    status: conclusion === null ? 'in_progress' : 'completed',
    conclusion,
    html_url: 'https://ci.example/runs/1',
  };
}

test('the Actions adapter uses compatible gh flags and requests only the landing commit', () => {
  const found = actionsPassedTree('o/r', COMMIT, (args) => {
    expect(args[0]).toBe('api');
    expect(args).toContain('--paginate');
    expect(args).toContain('--slurp');
    expect(args).not.toContain('--jq');
    const endpoint = args.find((argument) => argument.startsWith('repos/'));
    expect(endpoint).toContain(`repos/o/r/actions/workflows/ci.yml/runs?`);
    expect(endpoint).toContain(`head_sha=${COMMIT}`);
    return JSON.stringify([{ workflow_runs: [queueRun('success')] }]);
  });
  expect(found).toBe('https://ci.example/runs/1');
});

test('a newer failure or pending run on page one withdraws the older success on page two', () => {
  for (const conclusion of ['failure', null]) {
    expect(
      actionsPassedTree('o/r', COMMIT, () =>
        JSON.stringify([{ workflow_runs: [queueRun(conclusion)] }, { workflow_runs: [queueRun('success')] }]),
      ),
    ).toBeUndefined();
  }
  expect(
    actionsPassedTree('o/r', COMMIT, () =>
      JSON.stringify([
        { workflow_runs: [queueRun('failure', 'f'.repeat(40))] },
        { workflow_runs: [queueRun('success')] },
      ]),
    ),
  ).toBe('https://ci.example/runs/1');
});

test('an unreadable or malformed list grants no reuse', () => {
  for (const body of [undefined, 'not json', '{}', '[{"workflow_runs":[{}]}]'])
    expect(actionsPassedTree('o/r', COMMIT, () => body)).toBeUndefined();
});
