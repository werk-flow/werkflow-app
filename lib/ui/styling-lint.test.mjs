// check:changed scans app/globals.css
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Probes of the UI round of 2026-10-17 (UI audit of 2026-10-15): each planted
// source shows one banned spelling the effective configuration rejects and the
// sanctioned spelling it keeps.

const eslint = createProbeLinter();

/** The messages of one rule family for a source at a path. */
async function messages(source, filePath = 'components/styling-probe.tsx') {
  const [result] = await eslint.lintText(source, { filePath });
  return result.messages.filter(
    ({ ruleId }) => ruleId === 'no-restricted-syntax' || ruleId?.startsWith('ui/'),
  );
}

async function matching(source, prefix, filePath) {
  return (await messages(source, filePath)).filter(({ message }) => message.startsWith(prefix));
}

const classProbe = (classes) => `export const P = () => <div className="${classes}" />;`;

describe('styling class bans', () => {
  test('a viewport height is a dynamic unit; vh and h-screen fail', async () => {
    for (const classes of ['max-h-[80vh]', 'min-h-[calc(100vh-3rem)]', 'sm:max-h-[90vh]', 'h-screen']) {
      expect(await matching(classProbe(classes), 'Viewport-height layouts'), classes).toHaveLength(1);
    }
    for (const classes of ['max-h-[80dvh]', 'min-h-dvh', 'h-[min(780px,90dvh)]', 'w-[96vw]']) {
      expect(await matching(classProbe(classes), 'Viewport-height layouts'), classes).toHaveLength(0);
    }
  });

  test('the radius stops at rounded-lg on every corner, and every corner names its step', async () => {
    for (const classes of [
      'rounded border',
      'rounded-xl',
      'rounded-t-xl',
      'sm:rounded-2xl',
      'rounded-[4px]',
      'rounded-tl-3xl',
    ]) {
      expect(await matching(classProbe(classes), 'The corners are'), classes).toHaveLength(1);
    }
    for (const classes of ['rounded-lg', 'rounded-t-lg', 'rounded-full', 'rounded-sm', 'rounded-md']) {
      expect(await matching(classProbe(classes), 'The corners are'), classes).toHaveLength(0);
    }
  });

  test('a bare `rounded` fails as a class and passes as a word', async () => {
    for (const source of [
      'export const P = () => <div className="rounded" />;',
      'export const P = () => <div className={open ? "flex rounded" : ""} />;',
      'export const P = () => <div className={`rounded ${size}`} />;',
      'export const P = () => <Box titleClassName="rounded" />;',
      'export const recipe = cn("flex", open && "rounded");',
      'export const RECIPE = "rounded bg-muted";',
    ])
      expect((await matching(source, 'The corners are')).length, source).toBeGreaterThan(0);
    for (const source of [
      'export const title = "each amount is rounded once, half away from zero";',
      'export const title = `${amount} is rounded to the cent`;',
      'export const P = () => <p className="text-sm" title="rounded to the cent">rounded up</p>;',
    ])
      expect(await matching(source, 'The corners are'), source).toHaveLength(0);
  });

  test("only the two shadows of the theme exist; Tailwind's own render nothing", async () => {
    for (const classes of ['shadow-xs', 'border shadow-sm', 'hover:shadow-md', 'max-sm:shadow-2xl'])
      expect(await matching(classProbe(classes), 'Only what floats'), classes).toHaveLength(1);
    for (const classes of ['shadow-float', 'max-sm:shadow-pop', 'shadow-none'])
      expect(await matching(classProbe(classes), 'Only what floats'), classes).toHaveLength(0);
  });

  test('an arbitrary hex value fails under any utility and arbitrary property', async () => {
    for (const classes of [
      'shadow-[#000]',
      'from-[#ff7900]',
      'outline-[#abc]',
      '[color:#123456]',
      'bg-[#fff]',
    ]) {
      expect(await matching(classProbe(classes), 'Arbitrary hex color'), classes).toHaveLength(1);
    }
    expect(
      await matching(classProbe('bg-primary text-primary-foreground'), 'Arbitrary hex color'),
    ).toHaveLength(0);
  });

  test('a font size outside the type scale fails, arbitrary or undeclared', async () => {
    for (const classes of ['text-[10px]', 'sm:text-[11px]', 'text-[0.8rem]', '!text-[9px]', 'sm:text-3xl']) {
      expect(await matching(classProbe(classes), 'This font size is no step'), classes).toHaveLength(1);
    }
    for (const classes of ['text-2xs', 'text-xs', 'text-sm/6', 'text-2xl', 'text-[var(--size)]']) {
      expect(await matching(classProbe(classes), 'This font size is no step'), classes).toHaveLength(0);
    }
  });

  test('a font comes with its role: only the figure home names one', async () => {
    for (const classes of ['font-mono', 'sm:font-heading', 'font-figure', 'font-[Arial]', 'text-figure-key'])
      expect(await matching(classProbe(classes), 'A font comes with its role'), classes).toHaveLength(1);
    expect(await matching(classProbe('font-semibold tabular-nums'), 'A font comes')).toHaveLength(0);
    const home = `export const key = 'font-figure text-figure-key';`;
    expect(await matching(home, 'A font comes', 'components/ui/figure.ts')).toHaveLength(0);
    expect(await matching(home, 'A font comes', 'components/ui/other.ts')).toHaveLength(1);
  });

  test('focus keeps a neutral border; a focus border color fails, registry included', async () => {
    for (const classes of [
      'focus-visible:border-ring',
      'focus-within:border-ring',
      'has-focus:border-ring',
    ]) {
      expect(
        await matching(classProbe(classes), 'The focus utilities in the registry'),
        classes,
      ).toHaveLength(1);
      expect(
        await matching(
          classProbe(classes),
          'The focus utilities in the registry',
          'components/ui/probe-control.tsx',
        ),
        classes,
      ).toHaveLength(1);
    }
    expect(
      await matching(
        classProbe('focus-visible:ring-2 focus-visible:ring-ring/50'),
        'The focus utilities in the registry',
      ),
    ).toHaveLength(0);
  });

  test('a class-string module under components carries the JSX class bans', async () => {
    const source = "export const STATE_CLASSES = { done: 'bg-green-100 text-green-800' } as const;";
    expect(
      await matching(source, 'Numbered palette classes', 'components/auftraege/probe-classes.ts'),
    ).toHaveLength(1);
  });

  test('app/globals.css sets no vh length', () => {
    const stylesheet = readFileSync(resolve(import.meta.dir, '../../app/globals.css'), 'utf8');
    expect(stylesheet.match(/\b\d+(\.\d+)?vh\b/g) ?? []).toEqual([]);
  });
});

describe('screen structure', () => {
  test('a page renders no second main landmark; the shell, StandaloneScreen and SupportFrame own it', async () => {
    const source = 'export const P = () => <main className="space-y-6">Inhalt</main>;';
    expect(await matching(source, 'The app shell, StandaloneScreen and SupportFrame own')).toHaveLength(1);
    expect(
      await matching(
        source,
        'The app shell, StandaloneScreen and SupportFrame own',
        'components/shared/standalone-screen.tsx',
      ),
    ).toHaveLength(0);
    expect(
      await matching(
        source,
        'The app shell, StandaloneScreen and SupportFrame own',
        'components/sidebar/app-shell.tsx',
      ),
    ).toHaveLength(0);
  });

  test('a screen outside the shell takes its h1 from StandaloneTitle', async () => {
    const source = 'export default function P() { return <h1 className="text-3xl font-bold">Titel</h1>; }';
    for (const filePath of ['app/onboarding/start/page.tsx', 'app/upgrade/page.tsx', 'app/not-found.tsx']) {
      expect(await matching(source, 'Raw <h1>', filePath), filePath).toHaveLength(1);
    }
    expect(await matching(source, 'Raw <h1>', 'components/shared/standalone-screen.tsx')).toHaveLength(0);
  });
});

describe('forms and running actions', () => {
  test('a validation path focuses through focusFirstInvalidField, not by id', async () => {
    for (const call of [
      "document.getElementById('reason')?.focus();",
      "document.getElementById('reason').focus();",
      "document.querySelector<HTMLElement>('#dispatch-recipients')?.focus();",
    ]) {
      const source = `export function submit() { ${call} }`;
      expect(await matching(source, 'Focus a field through focusFirstInvalidField'), call).toHaveLength(1);
      expect(
        await matching(source, 'Focus a field through focusFirstInvalidField', 'components/probe-form.ts'),
        call,
      ).toHaveLength(1);
    }
    const kept = 'export function submit(ref: { current: HTMLElement | null }) { ref.current?.focus(); }';
    expect(await matching(kept, 'Focus a field through focusFirstInvalidField')).toHaveLength(0);
  });

  test('a running action is Button pending, never a Spinner swapped in by hand', async () => {
    for (const source of [
      'export const P = ({ busy }) => <Button>{busy ? <Spinner /> : <Save />}Speichern</Button>;',
      'export const P = ({ busy }) => <AlertDialogAction>{busy && <Spinner className="mr-2" />}Löschen</AlertDialogAction>;',
    ]) {
      expect(await matching(source, 'A running action is `Button pending'), source).toHaveLength(1);
    }
    for (const source of [
      'export const P = ({ busy }) => <Button pending={busy}><Save />Speichern</Button>;',
      'export const P = () => <div><Spinner label="Wird geladen" /></div>;',
    ]) {
      expect(await matching(source, 'A running action is `Button pending'), source).toHaveLength(0);
    }
  });
});

test('UI copy spells out singular and plural in text, strings and templates', async () => {
  const source = [
    'export const P = () => <div title="Dokument(e)">Verknüpfung(en)</div>;',
    'export const count = (n: number) => `${n} Kind(er)`;',
    'export const file = "Datei(n)";',
    'export const valid = (n: number) => String(n) + " Dateien (optional)";',
  ].join('\n');
  for (const path of ['app/probe.tsx', 'components/probe.tsx', 'lib/documents/probe.tsx']) {
    const errors = (await messages(source, path)).filter(
      ({ ruleId }) => ruleId === 'ui/no-placeholder-plural',
    );
    expect(errors.map(({ line }) => line)).toEqual([1, 1, 2, 3]);
  }
});

describe('no code on screen', () => {
  test('a label lookup that falls back to its own key fails', async () => {
    for (const expression of [
      'LABELS[code] ?? code',
      'LABELS[item.state as keyof typeof LABELS] ?? item.state',
      'LABELS?.[code] || code',
      'labels.get(id) ?? id',
    ]) {
      const source = `export const label = (code: string, item: { state: string }, id: string) => ${expression};`;
      expect(
        (await messages(source, 'components/probe-label.tsx')).filter(
          ({ ruleId }) => ruleId === 'ui/no-raw-code-fallback',
        ),
        expression,
      ).toHaveLength(1);
    }
    for (const expression of [
      "LABELS[code] ?? 'Status unbekannt'",
      'LABELS[code] ?? other',
      'value ?? code',
    ]) {
      const source = `export const label = (code: string, other: string, value: string) => ${expression};`;
      expect(
        (await messages(source, 'components/probe-label.tsx')).filter(
          ({ ruleId }) => ruleId === 'ui/no-raw-code-fallback',
        ),
        expression,
      ).toHaveLength(0);
    }
  });
});

// #985: hover and selection shared one token, so neither could change alone.
describe('hover and selection tokens', () => {
  const HOVER_USES_SELECTED = 'paints a hover with the selected token';
  const SELECTED_USES_HOVER = 'paints a state that is not a hover';
  const found = async (source, part, filePath) =>
    (await messages(source, filePath)).filter(({ message }) => message.includes(part));

  test('a hover, focus, highlighted or open style refuses the selected token, registry included', async () => {
    for (const classes of [
      'hover:bg-accent',
      'hover:bg-accent/60',
      'sm:hover:text-accent-foreground',
      '[a&]:hover:bg-accent',
      'group-hover/cell:border-accent',
      'focus-visible:bg-accent',
      'data-[highlighted]:bg-accent',
      'data-[state=open]:bg-accent',
      'active:bg-accent!',
      'data-[selected=false]:hover:bg-accent',
      'not-aria-selected:hover:bg-accent',
      '[&:hover:not([aria-selected=true])]:bg-accent',
    ]) {
      for (const filePath of ['components/styling-probe.tsx', 'components/ui/styling-probe.tsx'])
        expect(await found(classProbe(classes), HOVER_USES_SELECTED, filePath), classes).toHaveLength(1);
    }
    expect(
      await found(
        "export const P = () => <div className={cn(on ? 'bg-accent' : 'hover:bg-accent/60')} />;",
        HOVER_USES_SELECTED,
      ),
    ).toHaveLength(1);
  });

  test('a resting or selected style refuses the hover token', async () => {
    for (const classes of [
      'bg-hover',
      'dark:bg-hover/50',
      'text-hover-foreground',
      'aria-selected:bg-hover',
      'data-[state=selected]:bg-hover',
      'aria-pressed:hover:bg-hover',
      'aria-[selected=true]:hover:bg-hover',
      'not-hover:bg-hover',
    ])
      expect(await found(classProbe(classes), SELECTED_USES_HOVER), classes).toHaveLength(1);
  });

  test('each state keeps its own token, and a selected element may keep its fill under the pointer', async () => {
    for (const classes of [
      'hover:bg-hover hover:text-hover-foreground',
      'hover:bg-hover-ghost',
      'data-[highlighted]:bg-hover data-[state=open]:bg-hover',
      'bg-accent text-accent-foreground',
      'data-[range-middle=true]:bg-accent',
      'aria-selected:hover:bg-accent',
      'aria-[current=page]:hover:bg-accent',
      'data-[selected=false]:hover:bg-hover',
      'bg-accent/60 hover:bg-hover/70',
    ])
      expect(await found(classProbe(classes), 'token', 'components/ui/styling-probe.tsx'), classes).toEqual(
        [],
      );
  });

  test('the stylesheet hands the selected token to its utilities only, so a press takes the hover token', () => {
    const stylesheet = readFileSync(resolve(import.meta.dirname, '../../app/globals.css'), 'utf8');
    expect(stylesheet.match(/^.*var\(--accent(?:-foreground)?\).*$/gm)?.map((line) => line.trim())).toEqual([
      '--color-accent: var(--accent);',
      '--color-accent-foreground: var(--accent-foreground);',
    ]);
  });
});
