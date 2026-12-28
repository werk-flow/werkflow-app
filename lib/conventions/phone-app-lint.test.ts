import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Rule test: the phone app names colour roles of packages/design-tokens, never a colour, and its
// text follows the size the reader set (docs/technical/architecture.md, "Phone app").
const eslint = createProbeLinter();

async function findings(
  source: string,
  filePath = 'apps/mobile/src/probe.tsx',
  rule = 'no-restricted-syntax',
): Promise<string[]> {
  const results = await eslint.lintText(source, { filePath });
  return results
    .flatMap((result) => result.messages)
    .filter((message) => message.ruleId === rule)
    .map((message) => message.message);
}

const text = (props: string): string =>
  `import { Text } from 'react-native';\nexport const Probe = () => <Text ${props}>Heute</Text>;`;

const COLOR = 'A colour of the phone app is a role';
const TEXT_SIZE = 'Text follows the size the reader set';

test('changing pointerEvents keeps the same native parent during a screen transition', async () => {
  const view = (props: string) => findings(`export const Probe = () => <View ${props}><Text /></View>;`);
  const changing = `pointerEvents={busy ? 'none' : 'auto'}`;
  for (const prop of ['', 'collapsable={true}', 'collapsable={busy}']) {
    expect(await view(`${prop} ${changing}`)).toEqual([expect.stringContaining('collapsable={false}')]);
  }
  expect(await view(`${changing} collapsable={false}`)).toEqual([]);
  expect(await view('pointerEvents="none"')).toEqual([]);
  expect(await view(`pointerEvents={'auto'}`)).toEqual([]);
});

test('the phone can read update details but cannot reload in the middle of a save', async () => {
  for (const source of [
    "import * as Updates from 'expo-updates'; Updates.reloadAsync();",
    "import * as Expo from 'expo-updates'; Expo['reloadAsync']();",
    "import { reloadAsync as restart } from 'expo-updates'; restart();",
    "import * as Updates from 'expo-updates'; const { reloadAsync: restart } = Updates;",
  ]) {
    expect(await findings(source), source).toEqual([expect.stringContaining('Updates.reloadAsync')]);
  }
  expect(await findings("import { runtimeVersion, updateId } from 'expo-updates';")).toEqual([]);
});

test.each([
  ['a hex value', [`style={{ color: '#0d2038' }}`, `style={{ color: '#fff' }}`]],
  ['a hex value in a class', [`className="bg-[${'#0d2038'}]"`, `className="[color:${'#fff'}]"`]],
  [
    'a hex value in a template',
    ['style={{ boxShadow: `0 0 ${2}px #0d2038` }}', 'style={{ boxShadow: `0 0 ${2}px #112233` }}'],
  ],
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
    'a palette class',
    [
      'className="bg-white"',
      'className="border-t-black/50"',
      'className="bg-taupe-500"',
      'className="text-mauve-700"',
      'className="bg-olive-100"',
      'className="border-mist-200"',
      'className="bg-red-500"',
      'className="border-t-slate-200"',
      'className={`ios:active:text-blue-600 ${""}`}',
      'selectionColorClassName="accent-amber-300"',
    ],
  ],
  ['a named colour', [`style={{ color: 'red' }}`, `style={{ backgroundColor: 'White' }}`, 'tintColor="red"']],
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

test('a colour role, a corner, no colour, a cap of 1.5 or more, no cap and a plain number pass', async () => {
  for (const prop of [
    'className="rounded-sm bg-warning-soft text-warning-soft-foreground ios:active:bg-muted"',
    'className="border-neutral-line text-neutral"',
    'className="font-black"',
    `style={{ backgroundColor: 'transparent' }}`,
    'allowFontScaling',
    'maxFontSizeMultiplier={1.5}',
    'maxFontSizeMultiplier={0}',
    '{...{ maxFontSizeMultiplier: 2 }}',
    'accessibilityLabel="Auftrag #1042"',
    'accessibilityLabel="Auftrag #123456"',
    'accessibilityLabel={`Auftrag #123456 ${""}`}',
  ])
    expect(await findings(text(prop)), prop).toEqual([]);
});

test('only the symbol component keeps its size at every text size and writes a code point', async () => {
  const symbol = `import { Text } from 'react-native';
    export const Probe = () => <Text allowFontScaling={false}>{'\\ue0f5'}</Text>;`;
  const icon = 'apps/mobile/src/components/ui/icon.tsx';
  expect(await findings(symbol, icon)).toEqual([]);
  expect(await findings(symbol, 'apps/mobile/src/components/phone-bar.tsx')).toEqual([
    expect.stringContaining(TEXT_SIZE),
    expect.stringContaining('A symbol comes from Icon'),
  ]);
  // Every other rule holds in its file too.
  expect(await findings(text('className="bg-white"'), icon)).toHaveLength(1);
  expect(await findings(text('maxFontSizeMultiplier={1}'), icon)).toHaveLength(1);
});

test('a state that changes the name Android speaks needs a label, any other state does not', async () => {
  const controls = 'apps/mobile/src/components/ui/probe.tsx';
  const unlabelled = (props: string): Promise<string[]> =>
    findings(
      `import { Pressable } from 'react-native';\nexport const Probe = () => <Pressable ${props} />;`,
      controls,
      'phone/state-needs-label',
    );
  for (const state of [
    'accessibilityState={{ busy, disabled: busy }}',
    `accessibilityState={{ 'busy': true }}`,
    `accessibilityState={{ checked: 'mixed' }}`,
    `accessibilityState={{ checked: some ? 'mixed' : all }}`,
    // The rule cannot read these, so they may hold any state.
    'accessibilityState={{ checked }}',
    'accessibilityState={state}',
    'accessibilityState={{ ...state, selected }}',
    'accessibilityState={{ [name]: true }}',
    'aria-busy',
    'aria-checked="mixed"',
  ]) {
    expect(await unlabelled(state), state).toHaveLength(1);
    expect(await unlabelled(`accessibilityLabel={label} ${state}`), state).toEqual([]);
    expect(await unlabelled(`${state} aria-label="Heute"`), state).toEqual([]);
  }
  for (const state of [
    'accessibilityState={{ selected, disabled: true }}',
    'accessibilityState={{ expanded: open }}',
    'aria-expanded={open}',
    'accessibilityState={{ checked: true }}',
    'accessibilityState={{ checked: !open }}',
    `accessibilityState={{ checked: count === 2 }}`,
    'aria-checked={false}',
    'aria-selected={selected}',
  ])
    expect(await unlabelled(state), state).toEqual([]);
});

test('the phone app keeps the rules every file carries', async () => {
  expect(await findings('export const leave = (auth: { signOut(): void }) => auth.signOut();')).toHaveLength(
    1,
  );
});
