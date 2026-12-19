// Rule test: a converted screen's file composes the pattern parts only (ui/pattern-parts-only, rule 1 of the
// drift guard), and its exceptions list names breaches that still exist.
// check:changed scans app/**/*.tsx components/**/*.tsx eslint-rules/pattern-parts-ratchet.json
import { expect, test } from 'bun:test';
import { ESLint } from 'eslint';
import parser from '@typescript-eslint/parser';
import exceptions from '../../eslint-rules/pattern-parts-ratchet.json' with { type: 'json' };
import convertedFiles from '../testing/drift/converted-files.json' with { type: 'json' };
import { uiRules } from '../../eslint-rules/ui-rules.mjs';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const RULE = 'ui/pattern-parts-only';
const CONVERTED = 'components/ki/ki-panel.tsx';
const JOINERS = "import { cn } from '@/lib/utils';\nimport { clsx } from 'clsx';\n";
const eslint = createProbeLinter();

async function findings(source, filePath = CONVERTED) {
  const [result] = await eslint.lintText(source, { filePath });
  // A probe ESLint ignored or could not parse reports no rule finding, so it would pass unlinted.
  const unlinted = result.messages.filter(({ fatal, ruleId }) => fatal || ruleId === null);
  if (unlinted.length > 0) throw new Error(unlinted.map(({ message }) => message).join('; '));
  return result.messages.filter(({ ruleId }) => ruleId === RULE);
}

test('a converted file imports no page frame, Tabs or Card', async () => {
  for (const part of ['shared/page-header', 'shared/page-shell', 'shared/page-title', 'ui/tabs', 'ui/card'])
    expect(
      await findings(`import { Part } from '@/components/${part}';\nexport const P = Part;`),
    ).toHaveLength(1);
  // Relative to components/ki/ki-panel.tsx, the probe's path.
  for (const path of ['../ui/card', '../shared/page-header', '../ui/tabs/index'])
    expect(await findings(`import { Part } from '${path}';\nexport const P = Part;`)).toHaveLength(1);
  expect(
    await findings(`import { Button } from '@/components/ui/button';\nexport const P = Button;`),
  ).toEqual([]);
});

test('a converted file renders no heading and sets no style or spread props', async () => {
  for (const element of [
    '<h4>Probe</h4>',
    '<div role="heading">Probe</div>',
    '<div role={PROBE_ROLE}>Probe</div>',
    '<div role={probeProps.role}>Probe</div>',
    '<div style={{ order: 7 }} />',
    '<div {...probeProps} />',
  ])
    expect(
      await findings(`const PROBE_ROLE = "heading"; export const P = (probeProps) => ${element};`),
    ).toHaveLength(1);
  expect(await findings('export const P = () => <div role="status">Probe</div>;')).toEqual([]);
  // A component's role prop may be the member's role, which says nothing about headings.
  expect(await findings('export const P = ({ role }) => <KiIntro role={role} />;')).toEqual([]);
  expect(
    await findings('export const P = () => <Text role={PROBE_ROLE} />; const PROBE_ROLE = "heading";'),
  ).toHaveLength(1);
});

test('layout, spacing and size classes are refused, through variants, recipes and joiners', async () => {
  for (const value of [
    '"inline-grid"',
    '"xl:gap-x-11"',
    '"-mt-13"',
    '"w-[13px]"',
    '"!pe-11"',
    '"min-h-dvh"',
    '"place-items-baseline"',
    '"inline-table"',
    '"aspect-square"',
    '"md:[display:grid]"',
    '"translate-y-7"',
    '"content-evenly"',
    '{cn("text-sm", probing && "z-30")}',
    '{probing ? "text-sm" : "overflow-x-clip"}',
    '{clsx({ "basis-7/12": probing })}',
    '{`text-sm ${probing ? "size-13" : ""}`}',
    '{PROBE_RECIPE}',
  ])
    expect(
      await findings(
        `${JOINERS}const PROBE_RECIPE = "max-w-prose"; export const P = ({ probing }) => <div className=${value} />;`,
      ),
    ).toHaveLength(1);
  expect(
    await findings('export const P = ({ probing }) => <Part contentClassName="sticky" />;'),
  ).toHaveLength(1);
  for (const value of [
    '"text-muted-foreground font-medium"',
    '{cn("text-sm", probing && "font-semibold")}',
    '{`text-sm ${probing ? "font-medium" : ""}`}',
    '{cn(PROBE_TONE, ["text-muted-foreground"], { "font-medium": probing })}',
    '"before:content-[attr(data-label)]"',
  ])
    expect(
      await findings(
        `${JOINERS}const PROBE_TONE = "text-sm"; export const P = ({ probing }) => <div className=${value} />;`,
      ),
    ).toEqual([]);
});

test('a class it cannot read is refused, never passed', async () => {
  for (const value of [
    '{IMPORTED_RECIPE}',
    '{styles.probe}',
    '{recipe({ tone: "probe" })}',
    '{`p-${probeSize}`}',
    '{`${probeSize}${probeSize}`}',
    '{"g" + "rid"}',
    '{probeClassName}',
    '{fakeJoiner()}',
    '{cn(PROBE_LIST)}',
    '{PICKED}',
  ])
    expect(
      await findings(
        [
          "import { cn } from '@/lib/utils';",
          "import { IMPORTED_RECIPE, recipe, styles } from './probe-recipes';",
          // A local joiner, a mutated list and a destructured value hide what they hold.
          'const fakeJoiner = () => "grid";',
          'const PROBE_LIST = ["text-sm"]; PROBE_LIST.push("grid");',
          'const { PICKED } = { PICKED: "grid" };',
          `export const P = ({ probeClassName, probeSize }) => <div className=${value} />;`,
        ].join('\n'),
      ),
    ).toHaveLength(1);
});

test('a file no converted screen lists is not held to the rule', async () => {
  expect(
    await findings(
      'export const P = () => <h4 className="flex" style={{}} />;',
      'components/probe/probe.tsx',
    ),
  ).toEqual([]);
});

test('a second copy of a breach gets a key of its own, so an exception covers one copy only', async () => {
  const copies = await findings(
    'export const P = () => <><span className="col-start-7" /><span className="col-start-7" /></>;',
  );
  expect(copies).toHaveLength(2);
  expect(copies[0]?.message).not.toEqual(copies[1]?.message);
});

test('every exception still describes one existing breach', async () => {
  const scanner = new ESLint({
    overrideConfigFile: true,
    allowInlineConfig: false,
    overrideConfig: [
      {
        files: ['**/*.{ts,tsx}'],
        linterOptions: { reportUnusedDisableDirectives: false },
        languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: { ui: uiRules },
        rules: { [RULE]: ['error', { baseline: false }] },
      },
    ],
  });
  const files = [...new Set(Object.values(convertedFiles).flat())];
  const actual = (await scanner.lintFiles(files))
    .flatMap(({ messages }) => messages)
    .map(({ message }) => message.slice(message.lastIndexOf('[') + 1, -1))
    .sort();
  expect(actual).toEqual(exceptions);
});
