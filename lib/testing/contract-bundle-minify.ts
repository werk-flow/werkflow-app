import { transform } from 'esbuild';

// Bun's syntax pass would drop the name in memo(function AnswerBlock() {...}).
export const CONTRACT_BUNDLE_MINIFY = { whitespace: true, syntax: true, keepNames: true } as const;

/**
 * Compact the fixture once before serving it to each test. Bun's identifier pass renames
 * components even with keepNames. The render recorder looks them up by Function.name.
 */
export async function compactContractBundle(source: string): Promise<string> {
  const { code } = await transform(source, {
    minifyIdentifiers: true,
    minifyWhitespace: true,
    keepNames: true,
    charset: 'utf8',
    legalComments: 'inline',
  });
  return code;
}
