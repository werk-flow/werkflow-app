import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Rule test: a staging journey gives a Playwright route no options, since a one-time route sends the held
// request past the kit's route (lib/testing/staging/route.ts).
const eslint = createProbeLinter();

async function findings(source) {
  const results = await eslint.lintText(source, { filePath: 'scripts/staging/photo-link.ts' });
  return results
    .flatMap(({ messages }) => messages)
    .filter(({ ruleId, message }) => ruleId === 'no-restricted-syntax' && message.includes('`times`'));
}

test('route options are refused however they are written', async () => {
  for (const options of ['{ times: 1 }', '{ "times": 1 }', 'options'])
    expect(await findings(`void phone.route(url, handler, ${options});`), options).toHaveLength(1);
});

test("a handler's own `times` property is no route option", async () => {
  expect(
    await findings('void phone.route(url, (route) => route.fulfill({ json: { times: 1 } }));'),
  ).toHaveLength(0);
});
