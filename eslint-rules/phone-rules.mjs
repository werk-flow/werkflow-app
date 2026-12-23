// The phone app's registry (docs/technical/phone-design.md). Only a module in
// apps/mobile/src/components/ui/ draws a text or takes a touch, so every
// screen gets WerkFlow's fonts, sizes and targets from one place, and only the
// registry and the navigation tell Android and iOS apart.

import { relative, sep } from 'node:path';

const REGISTRY = 'apps/mobile/src/components/ui/';
/**
 * What draws a text, takes a touch, or makes a component that does. Everything else of a module is free.
 * A new package with such controls joins here.
 */
const CONTROLS = new Map(
  Object.entries({
    'react-native': [
      'Button',
      'NativeComponentRegistry',
      'PanResponder',
      'Pressable',
      'Switch',
      'Text',
      'TextInput',
      'TouchableHighlight',
      'TouchableNativeFeedback',
      'TouchableOpacity',
      'TouchableWithoutFeedback',
      'codegenNativeComponent',
      'requireNativeComponent',
      'unstable_NativeText',
      'usePressability',
    ],
    'react-native-screens': ['SearchBar'],
  }).map(([module, names]) => [module, new Set(names)]),
);
/** Expo Router has links, buttons and bars in many modules, so of its components only these are free. */
const ROUTER = /^expo-router(?!\/build)(?:\/|$)/;
const FREE_ROUTER_PARTS = new Set([
  'DarkTheme',
  'DefaultTheme',
  'Redirect',
  'Slot',
  'Stack',
  'TabSlot',
  'ThemeProvider',
]);
/** Controls that hang on something free, such as `Animated.Text` beside `Animated.timing`. */
const MEMBER_CONTROLS = new Map([
  ['Animated', ['Text']],
  ['Stack', ['SearchBar', 'Toolbar']],
]);
const holdsControls = (from) => CONTROLS.has(from) || ROUTER.test(from);
const isControl = (from, name) =>
  ROUTER.test(from) ? /^[A-Z]/.test(name) && !FREE_ROUTER_PARTS.has(name) : CONTROLS.get(from).has(name);
/** Paths behind those modules, which hold the same controls under other names. */
const INNER_PATHS = /(?:^|\/node_modules\/)(?:react-native|uniwind\/components|expo-router\/build)(?:\/|$)/;

/** React Native's props that turn any view into a button of its own. */
const TOUCH_PROP =
  /^on(?:AccessibilityTap|Click|Pointer(?:Cancel|Down|Enter|Leave|Move|Out|Over|Up)|Responder(?:End|Grant|Move|Reject|Release|Start|Terminate|TerminationRequest)|Touch(?:Cancel|End|Move|Start)|(?:Move|Start)ShouldSetResponder)(?:Capture)?$/;

/** The module name a node spells, or null when it is computed. */
function specifierOf(source) {
  if (source?.type === 'Literal' && typeof source.value === 'string') return source.value;
  if (source?.type === 'TemplateLiteral' && source.expressions.length === 0)
    return source.quasis[0]?.value.cooked ?? null;
  return null;
}
const nameOf = (node) => (node.type === 'Literal' ? node.value : node.name);
const pathOf = (context) => relative(context.cwd, context.filename).split(sep).join('/');

/** A module's names an import or export takes at run time: `*` stands for all of them. */
function runtimeNames(node) {
  if (node.importKind === 'type' || node.exportKind === 'type') return [];
  if (node.type === 'ExportAllDeclaration') return [{ node, name: '*' }];
  return node.specifiers
    .filter((specifier) => specifier.importKind !== 'type' && specifier.exportKind !== 'type')
    .map((specifier) => {
      if (specifier.type === 'ImportSpecifier') return { node: specifier, name: nameOf(specifier.imported) };
      if (specifier.type === 'ExportSpecifier') return { node: specifier, name: nameOf(specifier.local) };
      return { node: specifier, name: '*' };
    })
    .map((taken) => (taken.name === 'default' ? { ...taken, name: '*' } : taken));
}

const registryControlsRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      control: `\`{{name}}\` of \`{{module}}\` stays inside the phone's registry: use a control of ${REGISTRY}, or build the missing one there (docs/technical/phone-design.md).`,
      whole: `\`{{module}}\` holds raw controls, so take from it only what you name, with an import: \`import { View } from 'react-native'\` (docs/technical/phone-design.md).`,
      inner: `\`{{module}}\` is an inner path to raw controls: import from the package itself (docs/technical/phone-design.md).`,
      computed:
        'The phone app loads only a module it names in a plain string: a computed name could reach a raw control (docs/technical/phone-design.md).',
      touch: `\`{{name}}\` makes a button out of a view, without a name or a pressed look: use a control of ${REGISTRY}, or build the missing one there (docs/technical/phone-design.md).`,
      leak: `The registry never passes the raw \`{{name}}\` on: wrap it in a control (docs/technical/phone-design.md).`,
    },
  },
  create(context) {
    const inRegistry = pathOf(context).startsWith(REGISTRY);
    const report = (node, messageId, data) => context.report({ node, messageId, data });

    /** An import or export of named things. */
    function checkDeclaration(node) {
      const from = specifierOf(node.source);
      if (from === null) return;
      const taken = runtimeNames(node);
      if (!holdsControls(from)) {
        if (taken.length > 0 && INNER_PATHS.test(from)) report(node, 'inner', { module: from });
        return;
      }
      const isExport = node.type !== 'ImportDeclaration';
      for (const { node: specifier, name } of taken) {
        if (name === '*') report(specifier, 'whole', { module: from });
        else if (!isControl(from, name)) {
          if (!inRegistry) checkMembers(specifier, name, from);
        } else if (!inRegistry) report(specifier, 'control', { name, module: from });
        else if (isExport) report(specifier, 'leak', { name });
        else checkLeaks(specifier, name);
      }
    }
    /** The first control reached through a free import: `<Stack.SearchBar>`, `const { Text } = Animated`. */
    function checkMembers(specifier, name, from) {
      const members = MEMBER_CONTROLS.get(name) ?? [];
      for (const variable of members.length > 0 ? context.sourceCode.getDeclaredVariables(specifier) : [])
        for (const { identifier } of variable.references) {
          const { parent } = identifier;
          const keys = parent.id?.type === 'ObjectPattern' ? parent.id.properties.map(({ key }) => key) : [];
          const member = [parent.property, ...keys].find((key) => key && members.includes(nameOf(key)));
          if (member) return report(parent, 'control', { name: `${name}.${nameOf(member)}`, module: from });
        }
    }
    /** A raw control the registry imports and exports again, as it is or under another name. */
    function checkLeaks(specifier, name) {
      for (const variable of context.sourceCode.getDeclaredVariables(specifier))
        for (const { identifier } of variable.references) {
          const { parent } = identifier;
          const exported =
            parent.type === 'ExportSpecifier' ||
            parent.type === 'ExportDefaultDeclaration' ||
            (parent.type === 'VariableDeclarator' &&
              parent.init === identifier &&
              parent.parent.parent.type === 'ExportNamedDeclaration');
          if (exported) report(identifier, 'leak', { name });
        }
    }
    /** A module loaded as one value: `require(…)`, `import(…)` and `import x = require(…)`. */
    function checkWhole(node, source) {
      const from = specifierOf(source);
      if (from === null) report(node, 'computed');
      else if (holdsControls(from)) report(node, 'whole', { module: from });
      else if (INNER_PATHS.test(from)) report(node, 'inner', { module: from });
    }
    return {
      ':matches(JSXAttribute > JSXIdentifier.name, ObjectExpression > Property > .key)': (node) => {
        const name = nameOf(node);
        if (!inRegistry && !node.parent.computed && TOUCH_PROP.test(name)) report(node, 'touch', { name });
      },
      ImportDeclaration: checkDeclaration,
      ExportNamedDeclaration: (node) => node.source && checkDeclaration(node),
      ExportAllDeclaration: checkDeclaration,
      ImportExpression: (node) => checkWhole(node, node.source),
      TSExternalModuleReference: (node) => checkWhole(node, node.expression),
      'CallExpression[callee.name="require"]': (node) => checkWhole(node, node.arguments[0]),
      'CallExpression[callee.object.name="module"][callee.property.name="require"]': (node) =>
        checkWhole(node, node.arguments[0]),
    };
  },
};

/** The registry and the navigation, which carry the few differences between Android and iOS. */
const PLATFORM_HOMES =
  /^apps\/mobile\/src\/(?:components\/(?:ui\/.+|phone-bar|screen-header)|app\/(?:.+\/)?_layout)\.tsx$/;
/** The packages whose `Platform` names the phone's system. */
const PLATFORM_MODULE = /^(?:react-native|expo|expo-modules-core)$/;
const PLATFORM_CLASS = /(?:^|[\s:])(?:ios|android|native):/;

const platformBranchRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      branch: `A screen never tells Android and iOS apart: move the difference into a control of ${REGISTRY} or into the navigation (docs/technical/phone-design.md).`,
    },
  },
  create(context) {
    const path = pathOf(context);
    if (!/\.[jt]sx$/.test(path) || PLATFORM_HOMES.test(path)) return {};
    const report = (node) => context.report({ node, messageId: 'branch' });
    return {
      Program: (node) => /\.(?:ios|android|native)\.[jt]sx$/.test(path) && report(node),
      ImportDeclaration: (node) => {
        if (!PLATFORM_MODULE.test(node.source.value)) return;
        for (const taken of runtimeNames(node))
          if (['Platform', '*'].includes(taken.name)) report(taken.node);
      },
      'MemberExpression[property.name="EXPO_OS"], MemberExpression[property.value="EXPO_OS"]': report,
      Literal: (node) => typeof node.value === 'string' && PLATFORM_CLASS.test(node.value) && report(node),
      TemplateElement: (node) => PLATFORM_CLASS.test(node.value.raw) && report(node),
    };
  },
};

/** Whether a `checked` can only be true or false: a literal, a negation or a comparison. */
const isBoolean = (value) =>
  typeof value?.value === 'boolean' ||
  (value?.type === 'UnaryExpression' && value.operator === '!') ||
  (value?.type === 'BinaryExpression' && /^(?:[=!]==?|[<>]=?|in|instanceof)$/.test(value.operator));
/** The states on which React Native rewrites the control's name on Android. */
const changesName = (name, value) =>
  name === 'busy' || name === 'expanded' || (name === 'checked' && !isBoolean(value));

/**
 * Android has no field for „busy“ and „mixed“, so React Native writes them into the control's name
 * (`BaseViewManager.updateViewContentDescription`). It never empties a name again, so a control without
 * a label of its own is „busy“ to a screen reader from then on, whatever its text says.
 */
const stateNeedsLabelRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      label:
        'This state changes the name Android speaks, and without a label the control keeps it: add `accessibilityLabel` with its words (docs/technical/phone-design.md).',
    },
  },
  create(context) {
    const valueOf = ({ value }) => (value?.type === 'JSXExpressionContainer' ? value.expression : value);
    /** A state object the rule cannot read may hold any state. */
    const objectChangesName = (state) =>
      state?.type !== 'ObjectExpression' ||
      state.properties.some(
        (part) => part.type !== 'Property' || part.computed || changesName(nameOf(part.key), part.value),
      );
    return {
      JSXOpeningElement: ({ attributes }) => {
        const named = attributes.filter(({ type }) => type === 'JSXAttribute');
        if (named.some(({ name }) => /^(?:accessibilityLabel|aria-label)$/.test(name.name))) return;
        const state = named.find((attribute) =>
          attribute.name.name === 'accessibilityState'
            ? objectChangesName(valueOf(attribute))
            : changesName(/^aria-(\w+)$/.exec(attribute.name.name)?.[1], valueOf(attribute)),
        );
        if (state) context.report({ node: state, messageId: 'label' });
      },
    };
  },
};

/** @type {import('eslint').ESLint.Plugin} */
export const phoneRules = {
  rules: {
    'registry-controls': registryControlsRule,
    'no-platform-branch': platformBranchRule,
    'state-needs-label': stateNeedsLabelRule,
  },
};
