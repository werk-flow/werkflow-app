import { expect, test } from 'bun:test';
import { sourceWords } from './source-words';

test('only JSX text and literal attributes display decoded entities', () => {
  const words = sourceWords(
    'entities.tsx',
    `
    <Text label="Ort &amp; Zeit">Material &amp; Lager</Text>;
    const label = 'Ort &amp; Zeit';
    const title = \`Material &amp; Lager\`;
  `,
  );
  expect(words).toEqual(
    new Set(['Ort & Zeit', 'Material & Lager', 'Ort &amp; Zeit', 'Material &amp; Lager']),
  );
});
