// Rule test: tooling catches must expose failures or explain why their fallback is safe.
import { describe, expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const eslint = createProbeLinter();
const RULE = 'tooling/no-fail-open-catch';

async function reported(source: string, filePath = 'scripts/probe.ts'): Promise<number[]> {
  const [result] = await eslint.lintText(source, { filePath });
  expect(result?.messages.filter((message) => message.fatal)).toEqual([]);
  return (result?.messages ?? []).filter((message) => message.ruleId === RULE).map((message) => message.line);
}

describe(RULE, () => {
  test('refuses success-shaped returns in both catch forms', async () => {
    for (const value of [
      'true',
      '[]',
      '{}',
      'null',
      'undefined',
      'void 0',
      'Promise.resolve(true)',
      'await Promise.resolve([])',
    ]) {
      expect(
        await reported(`async function check() { try { await read(); } catch { return ${value}; } }`),
        value,
      ).toEqual([1]);
      expect(await reported(`read().catch(async () => (${value}));`), value).toEqual([1]);
    }
    expect(await reported('read().catch(() => process.exit(0));')).toEqual([1]);
    for (const body of [
      '',
      'return;',
      'process.exit(0);',
      'process.exit();',
      'console.error(error);',
      'if (optional) return []; throw error;',
    ]) {
      expect(await reported(`try { read(); } catch (error) { ${body} }`), body).toEqual([1]);
      expect(await reported(`read().catch(function(error) { ${body} });`), body).toEqual([1]);
    }
  });

  test('refuses concise logging, awaited zero exits and satisfies-wrapped success', async () => {
    for (const expression of [
      'console.error(error)',
      'log(error)',
      'machine.log(error)',
      'await process.exit(0)',
      'true satisfies boolean',
      'Promise.resolve([]) satisfies Promise<unknown[]>',
    ]) {
      expect(await reported(`read().catch(async (error) => (${expression}));`), expression).toEqual([1]);
    }
    expect(
      await reported('function check() { try { read(); } catch { return true satisfies boolean; } }'),
    ).toEqual([1]);
  });

  test('refuses returned logging calls, composite empty fallbacks and a wrapped zero exit argument', async () => {
    for (const expression of [
      'console.error(error)',
      'machine.log(error)',
      'optional ? [] : {}',
      'optional ? false : null',
      'fallback ?? []',
      '(log(error), {})',
      'process.exit(0 satisfies number)',
    ]) {
      expect(await reported(`read().catch((error) => { return ${expression}; });`), expression).toEqual([1]);
      expect(await reported(`read().catch((error) => (${expression}));`), expression).toEqual([1]);
    }
    expect(await reported('read().catch(async () => { await process.exit(0); });')).toEqual([1]);
  });

  test('follows short-circuit semantics and still refuses reachable empty fallbacks', async () => {
    for (const expression of [
      'null ?? Promise.reject(error)',
      'undefined ?? Promise.reject(error)',
      'true && Promise.reject(error)',
      'false || Promise.reject(error)',
      'false && []',
    ]) {
      expect(await reported(`read().catch((error) => (${expression}));`), expression).toEqual([]);
    }
    for (const expression of [
      'null ?? []',
      'true && {}',
      'false || null',
      'undefined && reject(error)',
      'true || reject(error)',
    ]) {
      expect(await reported(`read().catch((error) => (${expression}));`), expression).toEqual([1]);
    }
  });

  test('scans concise branches for zero exits once per exit and finds guarded logging', async () => {
    for (const expression of [
      'optional ? process.exit(0) : Promise.reject(error)',
      '(log(error), process.exit(0))',
    ]) {
      expect(await reported(`read().catch((error) => (${expression}));`), expression).toEqual([1]);
    }
    for (const body of ['if (verbose) console.error(error);', '{ if (verbose) { log(error); } else {} }']) {
      expect(await reported(`try { read(); } catch (error) { ${body} }`), body).toEqual([1]);
    }
    expect(
      await reported('try { read(); } catch (error) { if (verbose) { log(error); } else { throw error; } }'),
    ).toEqual([]);
  });

  test('keeps the log-only supervision failure from PR 603 as a failing fixture', async () => {
    // Extracted from 8e2f25d9b2adef8885874b1424a4919450b1b8eb, scripts/ci/machine-runner.ts.
    const source = [
      'try {',
      '  log(await tick(ports));',
      '} catch (error) {',
      '  log(`the tick failed: ${error instanceof Error ? error.message : String(error)}`);',
      '}',
    ].join('\n');
    expect(await reported(source, 'scripts/ci/machine-runner.ts')).toEqual([3]);
  });

  test('accepts failures and a handler-local reason, including a concise callback', async () => {
    for (const body of [
      'throw error;',
      '// eslint-disable-next-line no-restricted-syntax -- The awaiting caller receives the same rejection.\nreturn undefined;',
      'return false;',
      "return { success: false, error: 'unavailable' };",
      'process.exit(1);',
      '// -- A missing optional cache is rebuilt from the authoritative source.\nreturn null;',
      '/* -- Cleanup follows the recorded outcome and cannot change it. */',
    ]) {
      expect(
        await reported(`async function check() { try { await read(); } catch (error) { ${body} } }`),
      ).toEqual([]);
      expect(await reported(`read().catch((error) => { ${body} });`)).toEqual([]);
    }
    expect(
      await reported('read().catch(() => /* -- Invalid JSON is refused by the next schema parse. */ null);'),
    ).toEqual([]);
  });

  test('does not borrow a reason or a return from a nested callback', async () => {
    expect(
      await reported(
        'try { read(); } catch { const next = () => { /* -- Safe only here. */ return null; }; return true; }',
      ),
    ).toEqual([1]);
    expect(await reported('try { read(); } catch { const next = () => true; throw error; }')).toEqual([]);
    expect(await reported('try { read(); } catch { /* -- */ return true; }')).toEqual([1]);
    expect(
      await reported('/* -- An unrelated operation is optional. */ try { read(); } catch { return true; }'),
    ).toEqual([1]);
  });

  test('keeps nested catch reasons local to that handler', async () => {
    expect(
      await reported(
        'function check() { try { read(); } catch { try { cleanup(); } catch { /* -- Cleanup is optional. */ } return true; } }',
      ),
    ).toEqual([1]);
    expect(
      await reported(
        'function check() { try { read(); } catch { try { cleanup(); } catch { /* -- Cleanup is optional. */ return null; } throw error; } }',
      ),
    ).toEqual([]);
  });

  test('covers each tooling directory and leaves product catches to their own rule', async () => {
    for (const file of [
      'scripts/probe.ts',
      'scripts/probe.mjs',
      'lib/testing/probe.ts',
      'lib/testing/probe.test.ts',
      'ci/probe.js',
      '.claude/hooks/probe.ts',
    ]) {
      expect(await reported('try { read(); } catch {}', file), file).toEqual([1]);
    }
    expect(await reported('try { read(); } catch {}', 'lib/requests/probe.ts')).toEqual([]);
  });
});
