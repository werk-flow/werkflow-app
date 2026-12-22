import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Rule test: the phone app names colour roles of packages/design-tokens, never a colour, and its
// text follows the size the reader set (docs/technical/architecture.md, "Phone app").
const eslint = createProbeLinter();

async function findings(source: string, filePath = 'apps/mobile/src/probe.tsx'): Promise<string[]> {
  const results = await eslint.lintText(source, { filePath });
  return results
    .flatMap((result) => result.messages)
    .filter((message) => message.ruleId === 'no-restricted-syntax')
    .map((message) => message.message);
}

const text = (props: string): string =>
  `import { Text } from 'react-native';\nexport const Probe = () => <Text ${props}>Heute</Text>;`;

const COLOR = 'A colour of the phone app is a role';
const TEXT_SIZE = 'Text follows the size the reader set';

test.each([
  ['a hex value', [`style={{ color: '#0d2038' }}`, `style={{ color: '#fff' }}`]],
  ['a hex value in a class', [`className="bg-[${'#0d2038'}]"`, `className="[color:${'#fff'}]"`]],
  ['a hex value in a template', ['style={{ boxShadow: `0 0 ${2}px #0d2038` }}']],
  [
    'a functional colour',
    [
      `style={{ color: 'rgb(13, 32, 56)' }}`,
      `style={{ color: 'hsla(214, 62%, 14%, 0.5)' }}`,
      'className="bg-[oklch(0.7_0.1_60)]"',
      'style={{ color: `rgba(0, 0, 0, ${0.5})` }}',
    ],
  ],
  [
    'a numbered palette class',
    [
      'className="bg-red-500"',
      'className="border-t-slate-200"',
      'className={`ios:active:text-blue-600 ${""}`}',
      'selectionColorClassName="accent-amber-300"',
    ],
  ],
])('%s fails in the phone app', async (_name, props) => {
  for (const prop of props) {
    const messages = await findings(text(prop));
    expect(messages.length, prop).toBeGreaterThan(0);
    for (const message of messages) expect(message, prop).toStartWith(COLOR);
  }
});

test.each([
  ['a text that ignores the text size', ['allowFontScaling={false}', '{...{ allowFontScaling: false }}']],
  [
    'a cap of the text size under 1.5',
    [
      'maxFontSizeMultiplier={1.4}',
      'maxFontSizeMultiplier={1}',
      '{...{ maxFontSizeMultiplier: 1.2 }}',
      // A name hides its number from the rule.
      'maxFontSizeMultiplier={CAP}',
    ],
  ],
])('%s fails in the phone app', async (_name, props) => {
  for (const prop of props) {
    const messages = await findings(text(prop));
    expect(messages, prop).toHaveLength(1);
    expect(messages[0], prop).toStartWith(TEXT_SIZE);
  }
});

test('a colour role, a corner, a cap of 1.5 or more and an issue number pass', async () => {
  for (const prop of [
    'className="rounded-sm bg-warning-soft text-warning-soft-foreground ios:active:bg-muted"',
    'className="border-neutral-line text-neutral"',
    'allowFontScaling',
    'maxFontSizeMultiplier={1.5}',
    '{...{ maxFontSizeMultiplier: 2 }}',
    'accessibilityLabel="Auftrag #1042"',
  ])
    expect(await findings(text(prop)), prop).toEqual([]);
});

test('the phone app keeps the rules every file carries', async () => {
  expect(await findings('export const leave = (auth: { signOut(): void }) => auth.signOut();')).toHaveLength(
    1,
  );
});
