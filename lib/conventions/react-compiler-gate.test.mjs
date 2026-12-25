import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';
import { compileOnlyReactCode } from '../../eslint-rules/react-compiler-gate.mjs';

// Rule test: the React Compiler's lint rules skip a file without React code
// (eslint-rules/react-compiler-gate.mjs) and still report in every file the compiler reads.
const eslint = createProbeLinter();

const compilerFindings = async (source, filePath) => {
  const [result] = await eslint.lintText(source, { filePath });
  const unlinted = result.messages.filter(({ fatal }) => fatal);
  if (unlinted.length > 0) throw new Error(unlinted.map(({ message }) => message).join('; '));
  return result.messages.flatMap(({ ruleId }) =>
    ruleId?.startsWith('react-hooks/') && !/rules-of-hooks|exhaustive-deps/.test(ruleId) ? [ruleId] : [],
  );
};

const SET_STATE = 'react-hooks/set-state-in-effect';

test('the compiler rules still report in a hook without JSX and in a component without a hook', async () => {
  expect(
    await compilerFindings(
      `import { useEffect, useState } from 'react';
export function useProbe() {
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(true); }, []);
  return open;
}`,
      'lib/ui/probe.ts',
    ),
  ).toEqual([SET_STATE]);
  const inRender = 'function Probe() { return <p>{Math.random()}</p>; }\nexport default Probe;';
  expect(await compilerFindings(inRender, 'components/shared/probe.tsx')).toEqual(['react-hooks/purity']);
  const selfClosed = 'function Probe() { return <hr id={String(Math.random())} />; }\nexport default Probe;';
  expect(await compilerFindings(selfClosed, 'components/shared/probe.tsx')).toEqual(['react-hooks/purity']);
});

test('the compiler rules still report where a tag closes with a space or an escape spells the hook', async () => {
  const spaced = 'function Probe() { return <hr id={String(Math.random())} / >; }\nexport default Probe;';
  expect(await compilerFindings(spaced, 'components/shared/probe.tsx')).toEqual(['react-hooks/purity']);
  const escaped =
    "import * as React from 'react';\nexport function Probe() { React.us\\u0065State(); return Math.random(); }";
  expect(await compilerFindings(escaped, 'lib/ui/probe.ts')).toEqual(['react-hooks/purity']);
});

test('the compiler rules still report in a plain function that opts in by directive', async () => {
  const optedIn = "export function probe() {\n  'use memo';\n  return Math.random();\n}";
  expect(await compilerFindings(optedIn, 'lib/ui/probe.ts')).toEqual(['react-hooks/purity']);
});

test('only a file without React code and without rule options skips the compiler', () => {
  const ran = [];
  const rule = (name) => ({ meta: {}, create: () => (ran.push(name), {}) });
  const { rules } = compileOnlyReactCode({
    rules: { purity: rule('purity'), 'exhaustive-deps': rule('deps') },
  });
  const run = (name, text, options = [], filename = 'lib/ui/probe.ts') => {
    ran.length = 0;
    rules[name].create({ options, filename, sourceCode: { text } });
    return ran.length === 1;
  };
  expect(run('purity', 'export const reuseUser = (a: number) => a < 2;')).toBe(false);
  expect(run('purity', 'export const reuseUser = 1;', [{}])).toBe(true);
  expect(run('purity', 'React.useMemo(read, [])')).toBe(true);
  expect(run('purity', 'export const plain = 1;', [], 'lib/ui/probe.tsx')).toBe(true);
  expect(run('exhaustive-deps', 'export const plain = 1;')).toBe(true);
});
