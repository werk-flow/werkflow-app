import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { CONTRACT_BUNDLE_MINIFY } from './contract-bundle-minify';

// A memo component is a named function expression nothing else calls by name, the shape syntax
// minifying strips the name from; the render recorder then finds no render of it.
test('the contract bundle keeps the name of a memo component', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'werkflow-contract-minify-'));
  try {
    const entry = join(directory, 'entry.ts');
    await writeFile(
      entry,
      [
        'const memo = (type: (props: object) => null) => ({ type });',
        'export const recorded = memo(function AnswerBlock() { return null; });',
      ].join('\n'),
    );
    const build = await Bun.build({
      entrypoints: [entry],
      outdir: join(directory, 'out'),
      target: 'bun',
      format: 'esm',
      minify: CONTRACT_BUNDLE_MINIFY,
    });
    expect(build.success).toBe(true);
    const [output] = build.outputs;
    if (!output) throw new Error('The build wrote no output.');
    const built: unknown = await import(output.path);
    expect(built).toMatchObject({ recorded: { type: { name: 'AnswerBlock' } } });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
