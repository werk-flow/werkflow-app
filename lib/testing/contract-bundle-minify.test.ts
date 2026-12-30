import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { compactContractBundle, CONTRACT_BUNDLE_MINIFY } from './contract-bundle-minify';

// A memo component is a named function expression nothing else calls by name, the shape syntax
// minifying strips the name from; the render recorder then finds no render of it.
test('the contract bundle shortens locals but keeps memo and plain component names', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'werkflow-contract-minify-'));
  try {
    const entry = join(directory, 'entry.ts');
    await writeFile(
      entry,
      [
        'const memo = (type: (props: object) => null) => ({ type });',
        'export function MonthDayCell(longInternalParameter: string) { return longInternalParameter; }',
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
    const original: unknown = await import(output.path);
    expect(original).toMatchObject({ recorded: { type: { name: 'AnswerBlock' } } });
    const compact = await compactContractBundle(await output.text());
    expect(compact).not.toContain('longInternalParameter');
    const served = join(directory, 'served.js');
    await writeFile(served, compact);
    const built: unknown = await import(served);
    expect(built).toMatchObject({
      recorded: { type: { name: 'AnswerBlock' } },
      MonthDayCell: { name: 'MonthDayCell' },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
