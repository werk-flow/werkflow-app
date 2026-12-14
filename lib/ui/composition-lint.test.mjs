// Rule test: box recipes, heading overrides and nested Cards fail without growing the legacy baseline.
// check:changed scans {app,components}/**/*.{ts,tsx} eslint-rules/ui-{composition,status-style}-ratchet.json
import { describe, expect, test } from 'bun:test';
import { ESLint } from 'eslint';
import parser from '@typescript-eslint/parser';
import styleBaseline from '../../eslint-rules/ui-status-style-ratchet.json' with { type: 'json' };
import compositionBaseline from '../../eslint-rules/ui-composition-ratchet.json' with { type: 'json' };
import { uiRules } from '../../eslint-rules/ui-rules.mjs';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const baseline = { ...compositionBaseline, ...styleBaseline };
const kinds = {
  'ui/no-hand-built-status-pill': 'pills',
  'ui/no-dark-color-classes': 'darkColors',
  'ui/no-hand-built-box': 'boxes',
  'ui/no-raw-heading-classes': 'headings',
  'ui/no-nested-card': 'nestedCards',
};
const eslint = createProbeLinter();
async function messages(source, rule, filePath = 'components/composition-probe.tsx') {
  const [result] = await eslint.lintText(source, { filePath });
  return result.messages.filter(({ ruleId }) => ruleId === rule);
}

describe('UI composition lint', () => {
  test('bordered, rounded, padded boxes use Card outside shared components', async () => {
    for (const expression of [
      '"border rounded-lg p-4"',
      '"border rounded-lg p-0.5"',
      '{cn("rounded-lg", "border", active && "p-4")}',
      '{active ? "border rounded-lg p-4" : ""}',
    ]) {
      expect(
        await messages(`const P = () => <section className=${expression} />`, 'ui/no-hand-built-box'),
      ).toHaveLength(1);
    }
    for (const classes of [
      'border-b p-4',
      'rounded-lg p-4',
      'border rounded-lg p-0',
      'border-0 rounded-lg p-4',
      'border rounded-none p-4',
    ]) {
      expect(
        await messages(`const P = () => <div className="${classes}" />`, 'ui/no-hand-built-box'),
      ).toHaveLength(0);
    }
    expect(
      await messages(
        'const P = () => <div className="border rounded-lg p-4" />',
        'ui/no-hand-built-box',
        'components/shared/probe.tsx',
      ),
    ).toHaveLength(0);
  });

  test('local const recipes resolve aliases and respect shadowing', async () => {
    for (const expression of ['BOX', 'ALIAS', 'cn(BOX, "mt-2")']) {
      expect(
        await messages(
          `const BOX = "border rounded-lg p-4"; const ALIAS = BOX; const P = () => <section className={${expression}} />`,
          'ui/no-hand-built-box',
        ),
      ).toHaveLength(1);
    }
    expect(
      await messages(
        'const BOX = "border rounded-lg p-4"; const P = () => { const BOX = "border-0 rounded-lg p-4"; return <div className={BOX} />; }',
        'ui/no-hand-built-box',
      ),
    ).toHaveLength(0);
    expect(
      await messages(
        'const TITLE = "text-xl/7"; const P = () => <h2 className={TITLE} />',
        'ui/no-raw-heading-classes',
      ),
    ).toHaveLength(1);
    expect(
      await messages(
        'const A = B; const B = A; const P = () => <div className={A} />',
        'ui/no-hand-built-box',
      ),
    ).toHaveLength(0);
  });

  test('mutually exclusive branches never combine into an impossible box', async () => {
    for (const source of [
      'const P = () => <section className={compact ? "border p-4" : "rounded-md p-4"} />',
      'const RECIPE = compact ? "border p-4" : "rounded-md p-4"; const P = () => <section className={RECIPE} />',
      'const P = () => <section className={cn("p-4", compact ? "border" : "rounded-md")} />',
    ])
      expect(await messages(source, 'ui/no-hand-built-box')).toHaveLength(0);
    expect(
      await messages(
        'const P = () => <section className={cn("border", compact ? "rounded-md p-4" : "")} />',
        'ui/no-hand-built-box',
      ),
    ).toHaveLength(1);
  });

  test('a heading-like signature must exist within one possible recipe', async () => {
    for (const expression of [
      'RECIPE',
      'compact ? "font-semibold uppercase" : "tracking-wide text-muted-foreground"',
    ]) {
      expect(
        await messages(
          `const RECIPE = compact ? "font-semibold uppercase" : "tracking-wide text-muted-foreground"; const P = () => <span className={${expression}}>Status</span>`,
          'ui/no-raw-heading-classes',
        ),
      ).toHaveLength(0);
    }
    expect(
      await messages(
        'const RECIPE = compact ? "font-semibold uppercase tracking-wide text-muted-foreground" : ""; const P = () => <span className={RECIPE}>Status</span>',
        'ui/no-raw-heading-classes',
      ),
    ).toHaveLength(1);
  });

  test('semantic containers also use the box rule', async () => {
    for (const tag of ['form', 'fieldset', 'li', 'ul', 'header', 'footer', 'main', 'nav']) {
      expect(
        await messages(
          `const P = () => <${tag} className="border rounded-lg p-4" />`,
          'ui/no-hand-built-box',
        ),
      ).toHaveLength(1);
    }
  });

  test('heading size with a line-height modifier still belongs to the heading component', async () => {
    for (const classes of ['text-xl/7 tracking-tight', 'sm:text-xl/7', 'text-2xl/tight']) {
      expect(
        await messages(`const P = () => <h2 className="${classes}" />`, 'ui/no-raw-heading-classes'),
      ).toHaveLength(1);
    }
  });

  test('unrelated attributes and layout classes keep legacy keys stable while duplicates remain distinct', async () => {
    const source = 'const P = () => <div className="border rounded-lg p-4" />';
    const original = (await messages(source, 'ui/no-hand-built-box')).map(({ message }) => message);
    expect(
      (await messages(source.replace('<div ', '<div aria-hidden="true" '), 'ui/no-hand-built-box')).map(
        ({ message }) => message,
      ),
    ).toEqual(original);
    expect(
      (await messages(source.replace('p-4', 'p-4 mt-2 text-muted-foreground'), 'ui/no-hand-built-box')).map(
        ({ message }) => message,
      ),
    ).toEqual(original);
    const duplicates = await messages(
      'const P = () => <><div className="border rounded-lg p-4" /><div className="border rounded-lg p-4" /></>',
      'ui/no-hand-built-box',
    );
    expect(duplicates).toHaveLength(2);
    expect(duplicates[0]?.message).not.toEqual(duplicates[1]?.message);
  });

  test('an icon Button is named by its label, and an icon-only Button in another size is refused', async () => {
    const rule = 'ui/icon-button-needs-name';
    const lucide = "import { Trash2, RefreshCw } from 'lucide-react';\n";
    expect(
      await messages(
        `${lucide}const P = () => <Button size="icon" label="Löschen"><Trash2 /></Button>`,
        rule,
      ),
    ).toHaveLength(0);
    expect(
      await messages(`${lucide}const P = () => <Button size="icon" label=""><Trash2 /></Button>`, rule),
    ).toHaveLength(1);
    expect(
      await messages(
        `${lucide}const P = () => <Button size="icon"><Trash2 className={hideIcon ? "sr-only" : undefined} /></Button>`,
        rule,
      ),
    ).toHaveLength(1);
    expect(
      await messages(`${lucide}const P = () => <Button variant="ghost"><Trash2 /></Button>`, rule),
    ).toHaveLength(1);
    expect(
      await messages(`${lucide}const P = () => <Button>{busy ? <Spinner /> : <RefreshCw />}</Button>`, rule),
    ).toHaveLength(1);
    expect(await messages(`${lucide}const P = () => <Button><Trash2 /> Löschen</Button>`, rule)).toHaveLength(
      0,
    );
    expect(
      await messages(`${lucide}const P = () => <Button size={size}><Trash2 /></Button>`, rule),
    ).toHaveLength(0);
  });

  test('a right-aligned table cell is a numeric column', async () => {
    for (const tag of ['TableCell', 'TableHead']) {
      expect(
        await messages(
          `const P = () => <${tag} className="text-right font-medium">1</${tag}>`,
          'ui/table-numeric-column',
        ),
      ).toHaveLength(1);
      expect(
        await messages(`const P = () => <${tag} numeric>1</${tag}>`, 'ui/table-numeric-column'),
      ).toHaveLength(0);
    }
    expect(
      await messages(
        'const P = () => <TableActionsCell className="text-right" />',
        'ui/table-numeric-column',
      ),
    ).toHaveLength(0);
  });

  test('a phone field is a typed Input', async () => {
    expect(
      await messages('const P = () => <Input type="tel" value="" />', 'ui/typed-input-kind'),
    ).toHaveLength(1);
    expect(
      await messages('const P = () => <Input kind={PHONE_KIND} value="" />', 'ui/typed-input-kind'),
    ).toHaveLength(0);
    expect(
      await messages('const P = () => <Input type="text" value="" />', 'ui/typed-input-kind'),
    ).toHaveLength(0);
  });

  test('heading size and weight belong to the canonical headings', async () => {
    for (const tag of ['h1', 'h2', 'h3', 'h4', 'SectionTitle', 'CardTitle', 'div role="heading"']) {
      expect(
        await messages(
          `const P = () => <${tag} className="sm:text-lg font-semibold" />`,
          'ui/no-raw-heading-classes',
        ),
      ).toHaveLength(1);
    }
    expect(
      await messages(
        'const P = () => <h3 className="text-muted-foreground mt-4" />',
        'ui/no-raw-heading-classes',
      ),
    ).toHaveLength(0);
    expect(
      await messages('const P = () => <p className="text-lg font-semibold" />', 'ui/no-raw-heading-classes'),
    ).toHaveLength(0);
    expect(
      await messages(
        'const P = () => <h3 className="text-lg font-semibold" />',
        'ui/no-raw-heading-classes',
        'components/shared/section-title.tsx',
      ),
    ).toHaveLength(0);
  });

  test('a new raw heading in the UI directory still uses the heading API', async () => {
    expect(
      await messages(
        'const P = () => <h3 className="text-lg font-semibold" />',
        'ui/no-raw-heading-classes',
        'components/ui/heading-probe.tsx',
      ),
    ).toHaveLength(1);
  });

  test('a Card nested through fragments or map callbacks still fails', async () => {
    for (const child of [
      '<Card />',
      '<><div><Card /></div></>',
      '{rows.map(row => <Card key={row.id} />)}',
    ]) {
      expect(await messages(`const P = () => <Card>${child}</Card>`, 'ui/no-nested-card')).toHaveLength(1);
    }
    expect(await messages('const P = () => <><Card /><Card /></>', 'ui/no-nested-card')).toHaveLength(0);
    expect(
      await messages(
        'import { Card as Box } from "@/components/ui/card"; const P = () => <Box><Box /></Box>',
        'ui/no-nested-card',
      ),
    ).toHaveLength(1);
  });

  test('every baseline entry still describes one existing breach', async () => {
    // This scans real sources with only the three inventory rules. The probes
    // above use the effective repository configuration through createProbeLinter.
    const scanner = new ESLint({
      overrideConfigFile: true,
      allowInlineConfig: false,
      overrideConfig: [
        {
          files: ['**/*.{ts,tsx}'],
          linterOptions: { reportUnusedDisableDirectives: false },
          languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
          plugins: { ui: uiRules },
          rules: Object.fromEntries(Object.keys(kinds).map((rule) => [rule, ['error', { baseline: false }]])),
        },
      ],
    });
    const actual = { boxes: [], headings: [], nestedCards: [], pills: [], darkColors: [] };
    for (const result of await scanner.lintFiles(['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}'])) {
      for (const message of result.messages) {
        const kind = kinds[message.ruleId];
        if (!kind) throw new Error(message.message);
        actual[kind].push(message.message.slice(message.message.indexOf('[') + 1, -1));
      }
    }
    for (const values of Object.values(actual)) values.sort();
    expect(actual).toEqual(baseline);
  });
});
