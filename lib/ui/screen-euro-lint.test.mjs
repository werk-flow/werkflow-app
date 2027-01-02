// Rule test: screens keep the euro sign with its amount, including in flat config overrides.
import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const eslint = createProbeLinter();

async function importMessages(filePath, name, path = '@/lib/document-rendering/format') {
  const source = `import { ${name} as euro } from '${path}';\nexport const amount = euro(123);`;
  const [result] = await eslint.lintText(source, { filePath });
  const unlinted = result.messages.filter(({ fatal, ruleId }) => fatal || ruleId === null);
  expect(unlinted, filePath).toEqual([]);
  return result.messages.filter(({ ruleId }) => ruleId === 'no-restricted-imports');
}

test('screen imports of the print formatter point to formatScreenEuroCents', async () => {
  for (const file of [
    'app/(app)/probe.tsx',
    'components/rechnungen/probe.tsx',
    'components/ui/probe.tsx',
    'components/realtime/realtime-provider.tsx',
    'components/auftraege/project-detail/use-project-detail-state.ts',
  ]) {
    const relative = '../'.repeat(file.split('/').length - 1);
    for (const path of ['@/lib/document-rendering/format', `${relative}lib/document-rendering/format`]) {
      const messages = await importMessages(file, 'formatEuroCents', path);
      expect(messages, `${file} from ${path}`).toHaveLength(1);
      expect(messages[0].message).toContain('formatScreenEuroCents');
    }
  }
});

test('screen code can use the screen formatter and lib can still print', async () => {
  expect(await importMessages('components/ui/probe.tsx', 'formatScreenEuroCents')).toEqual([]);
  expect(await importMessages('lib/document-rendering/probe.ts', 'formatEuroCents')).toEqual([]);
});
