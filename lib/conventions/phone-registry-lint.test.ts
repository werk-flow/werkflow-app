import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Rule test: outside the phone app's registry no module takes a raw control, and no screen tells
// Android and iOS apart (docs/technical/phone-design.md).
const eslint = createProbeLinter();
const SCREEN = 'apps/mobile/src/app/probe.tsx';
const REGISTRY = 'apps/mobile/src/components/ui/probe.tsx';

async function findings(rule: string, source: string, filePath = SCREEN): Promise<string[]> {
  const results = await eslint.lintText(source, { filePath });
  return results
    .flatMap((result) => result.messages)
    .filter((message) => message.ruleId === rule)
    .map((message) => message.message);
}
const controls = (source: string, filePath?: string): Promise<string[]> =>
  findings('phone/registry-controls', source, filePath);
const branches = (source: string, filePath?: string): Promise<string[]> =>
  findings('phone/no-platform-branch', source, filePath);

/** What react-native exports, read from its index: a getter for each name. */
const EXPORTS = [
  ...readFileSync('node_modules/react-native/index.js', 'utf8').matchAll(/^ {2}get (\w+)\(/gm),
].map((match) => match[1] ?? '');
/** The name says text, touch or button, but nobody can render or press it. */
const NO_CONTROL = ['unstable_TextAncestorContext'];

test('every text, field, button and touch control of react-native fails outside the registry', async () => {
  const named = EXPORTS.filter((name) => /Text|Input$|Touchable|Press|Button|Switch/.test(name));
  expect(named).toContain('TouchableOpacity');
  for (const name of named.filter((candidate) => !NO_CONTROL.includes(candidate)))
    expect(await controls(`import { ${name} } from 'react-native';`), name).toEqual([
      expect.stringContaining(`\`${name}\` of \`react-native\` stays inside the phone's registry`),
    ]);
});

test.each([
  ['renamed', `import { Text as Label } from 'react-native';`],
  ['beside a free name', `import { View, TextInput } from 'react-native';`],
  ['as a namespace', `import * as Native from 'react-native';`],
  ['as a default', `import Native from 'react-native';`],
  ['as a quoted default', `import { default as Native } from 'react-native';`],
  ['with require', `const { Text } = require('react-native');`],
  ['with a computed require', `const name = 'react-native'; const { Text } = require(name);`],
  ['with a dynamic import', `export const load = () => import('react-native');`],
  ['as a re-export', `export { Pressable } from 'react-native';`],
  ['as a re-export of everything', `export * from 'react-native';`],
  ['by an inner path', `import Text from 'react-native/Libraries/Text/Text';`],
  [
    'animated',
    `import { Animated } from 'react-native'; export const Probe = () => <Animated.Text>1</Animated.Text>;`,
  ],
  [
    'taken out of the animations',
    `import { Animated } from 'react-native'; const { Text: Label } = Animated;`,
  ],
  ['by its native name', `import { requireNativeComponent } from 'react-native';`],
  ['from uniwind', `import { Text } from 'uniwind/components';`],
  ['as a link', `import { Link } from 'expo-router';`],
  ['as a link of its own module', `import { Link } from 'expo-router/link';`],
  ['as a search field', `import { SearchBar } from 'react-native-screens';`],
  [
    'as the header’s search field',
    `import { Stack } from 'expo-router'; export const Probe = () => <Stack.SearchBar />;`,
  ],
])('a raw control fails %s', async (_way, source) => {
  expect(await controls(source)).toHaveLength(1);
});

test('each other way to a raw control is a finding of its own in one module', async () => {
  const ways: [source: string, ...named: string[]][] = [
    [`import { 'Pressable' as Press } from 'react-native';`, 'Pressable'],
    [`export { Text as Label } from 'react-native';`, 'Text'],
    [
      `import { codegenNativeComponent, NativeComponentRegistry } from 'react-native';`,
      'codegenNativeComponent',
      'NativeComponentRegistry',
    ],
    [`import Inner from '../../../../node_modules/react-native/index';`, 'node_modules/react-native/index'],
    ['const { Switch } = module.require(`react-native`);', 'react-native'],
    [`import Native = require('react-native');`, 'react-native'],
    [`import { Animated } from 'react-native'; const Line = Animated.Text;`, 'Animated.Text'],
    [`import { Badge } from 'expo-router/react-navigation';`, 'Badge'],
    [
      `import { Stack as Pages } from 'expo-router/stack'; export const Probe = () => <Pages.Toolbar.Button />;`,
      'Stack.Toolbar',
    ],
  ];
  expect(await controls(ways.map(([source]) => source).join('\n'))).toEqual(
    ways.flatMap(([, ...named]) => named.map((name) => expect.stringContaining(name))),
  );
});

test('a view that takes a touch itself fails outside the registry', async () => {
  for (const prop of [
    'onTouchEnd={go}',
    'onAccessibilityTap={go}',
    'onClick={go}',
    'onStartShouldSetResponder={go}',
    '{...{ onTouchEnd: go }}',
    "{...{ 'onTouchStartCapture': go }}",
  ]) {
    const source = `import { View } from 'react-native';\nexport const Probe = () => <View ${prop} />;`;
    expect(await controls(source), prop).toEqual([expect.stringContaining('makes a button out of a view')]);
    expect(await controls(source, REGISTRY), prop).toEqual([]);
  }
  expect(await controls(`import { PanResponder } from 'react-native';`)).toHaveLength(1);
});

test('the navigation, a hook, a JavaScript file and a file beside the registry follow the same rule', async () => {
  for (const file of [
    'src/app/_layout.tsx',
    'src/use-probe.ts',
    'src/probe.jsx',
    'src/components/ui-probe.tsx',
  ])
    expect(await controls(`import { Pressable } from 'react-native';`, `apps/mobile/${file}`)).toHaveLength(
      1,
    );
});

test('a layout part, a type, a router hook and another module pass outside the registry', async () => {
  for (const source of [
    `import { Keyboard, ScrollView, StyleSheet, View } from 'react-native';`,
    `import type { Text, PressableProps } from 'react-native';`,
    `import { View, type Text } from 'react-native';`,
    `import type * as Native from 'react-native';`,
    `import { Stack, useRouter } from 'expo-router'; export const Probe = () => <Stack.Screen />;`,
    `import { Redirect, Slot, router } from 'expo-router';`,
    `import { useHeaderHeight } from 'expo-router/react-navigation';`,
    `import { Animated } from 'react-native'; export const fade = (value, to) => Animated.timing(value, to);`,
    `export const form = { onTouched: () => {}, onPointerLost: () => {} };`,
    `import { TabSlot, useTabTrigger } from 'expo-router/ui';`,
    `import { Text } from '@/components/ui/text';`,
    `const { join } = require('node:path');`,
  ])
    expect(await controls(source), source).toEqual([]);
});

test('the registry takes a raw control by name and never passes it on', async () => {
  const wraps = `import { Pressable, Text as NativeText } from 'react-native';
    export const Probe = () => <Pressable><NativeText>Heute</NativeText></Pressable>;`;
  expect(await controls(wraps, REGISTRY)).toEqual([]);
  for (const leak of [
    `export { Pressable } from 'react-native';`,
    `export * from 'react-native';`,
    `import { Pressable } from 'react-native'; export { Pressable };`,
    `import { Text as NativeText } from 'react-native'; export { NativeText as Text };`,
    `import { TextInput } from 'react-native'; export default TextInput;`,
    `import { Pressable } from 'react-native'; export const Press = Pressable;`,
    `export const load = () => import('react-native');`,
  ])
    expect(await controls(leak, REGISTRY), leak).toHaveLength(1);
});

test('a screen that tells Android and iOS apart fails', async () => {
  for (const source of [
    `import { Platform } from 'react-native';`,
    `import { Platform as Phone } from 'expo';`,
    `import * as Expo from 'expo-modules-core';`,
    `export const ios = process.env.EXPO_OS === 'ios';`,
    `export const ios = process.env['EXPO_OS'] === 'ios';`,
    `export const Probe = () => <View className="bg-card ios:active:bg-muted" />;`,
    'export const Probe = ({ on }) => <View className={`android:p-4 ${on}`} />;',
  ])
    expect(await branches(source), source).toHaveLength(1);
  expect(await branches('export {};', 'apps/mobile/src/app/mehr/probe.ios.tsx')).toHaveLength(1);
  expect(
    await branches(`import { Platform } from 'react-native';`, 'apps/mobile/src/app/probe.jsx'),
  ).toHaveLength(1);
});

test('an inline disable cannot switch the registry off', async () => {
  const planted = `import { Text } from 'react-native';`;
  const ban = '@eslint-community/eslint-comments/no-restricted-disable';
  for (const comment of [
    '// eslint-disable-next-line phone/registry-controls -- probe',
    '/* eslint-disable phone/no-platform-branch -- probe */',
    '/* eslint-disable -- probe */',
  ])
    expect(await findings(ban, `${comment}\n${planted}`), comment).not.toEqual([]);
});
