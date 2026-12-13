// Rule test: statuses use Badge and theme colors come from tokens.
// check:changed scans {app,components}/**/*.{ts,tsx} eslint-rules/ui-status-style-ratchet.json
import { describe, expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const eslint = createProbeLinter();
async function messages(source, rule, filePath = 'components/status-style-probe.tsx') {
  const [result] = await eslint.lintText(source, { filePath });
  return result.messages.filter(({ ruleId }) => ruleId === rule);
}

describe('status styles', () => {
  test('hand-built pills use Badge, including variants and important utilities', async () => {
    for (const expression of [
      '"rounded-full px-2 py-0.5 text-xs"',
      '"group-hover:rounded-full sm:px-2 !text-xs"',
      '"rounded-full! px-2! text-xs!"',
      '{cn("rounded-full", active && "px-2 text-xs")}',
      '{RECIPE}',
    ]) {
      const source = `const RECIPE = "rounded-full px-2 text-xs"; const P = () => <span className=${expression}>Offen</span>`;
      expect(await messages(source, 'ui/no-hand-built-status-pill'), expression).toHaveLength(1);
    }
    for (const source of [
      'const P = () => <Badge className="rounded-full px-2 text-xs">Offen</Badge>',
      'const P = () => <span className="size-2 rounded-full bg-success-soft" />',
      'const P = () => <span className={small ? "rounded-full text-xs" : "px-2"}>Offen</span>',
      'const P = () => <span className="rounded-none px-2 text-xs">Offen</span>',
    ])
      expect(await messages(source, 'ui/no-hand-built-status-pill'), source).toHaveLength(0);
  });

  test('Next links also use Badge for pill recipes', async () => {
    for (const name of ['Link', 'Go'])
      expect(
        await messages(
          `import ${name} from "next/link"; const P = () => <${name} href="/anfragen" className="rounded-full bg-warning-soft px-2 text-xs">Offen</${name}>`,
          'ui/no-hand-built-status-pill',
        ),
      ).toHaveLength(1);
  });

  test('dark color variants fail in JSX, constants and recipes, in either important spelling', async () => {
    for (const token of [
      'dark:inset-ring-destructive',
      'group-hover:dark:!inset-ring-destructive',
      'dark:inset-ring-destructive!',
      'dark:bg-card',
      'dark:bg-[red]',
      'dark:text-(color:--foreground)',
      'group-hover:dark:!bg-(color:--card)',
      'dark:[color:var(--foreground)]',
      'dark:[background:var(--card)]',
      'dark:fill-none',
      'dark:stroke-none',
      'dark:[&>*]:!border-foreground',
      'group-hover:dark:!text-muted-foreground',
      'dark:group-hover:border-warning-soft!',
      'sm:dark:ring-destructive/20',
      'dark:fill-current',
      'dark:stroke-foreground',
      'dark:text-[color:var(--foreground)]',
      '[&:hover]:dark:bg-card!',
    ]) {
      for (const source of [
        `const P = () => <span className="${token}" />`,
        `const recipe = '${token}';`,
        'const recipe = `' + token + '`;',
        `const recipe = cva('base', { variants: { active: { true: '${token}' } } });`,
      ])
        expect(await messages(source, 'ui/no-dark-color-classes'), source).toHaveLength(1);
    }
    for (const token of [
      'dark:bg-[url(/test.png)]',
      'dark:text-[length:var(--text-base)]',
      'dark:text-(length:--text-base)',
      'dark:bg-(image:--paper)',
      'dark:border-x-2',
      'dark:ring-inset',
      'dark:bg-top-right',
      'dark:shadow-inner',
      'dark:hidden',
      'dark:flex',
      'dark:rotate-180',
      'dark:text-lg',
      'dark:border-2',
      'dark:inset-ring-2',
      'dark:ring-2',
      'bg-card',
      'group-hover:text-muted-foreground',
    ]) {
      expect(
        await messages(`const P = () => <span className="${token}" />`, 'ui/no-dark-color-classes'),
        token,
      ).toHaveLength(0);
    }
  });
});
