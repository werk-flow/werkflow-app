// A registry Button takes its height from its `size`. A height class beside
// it made one button look different from card to card, and the registry's
// heights never reached it (werk-flow/werkflow-planning#848, decision 31):
// sm 44/30 px, default and icon 44/36 px, phone/desktop.
// `h-auto` and `size-auto` stay: text that wraps sets its own height. A
// size's desktop height (`md:h-9`) outlives a bare `h-auto`, so `h-auto`
// needs `md:h-auto` beside it, or the wrapped text is cut on desktop. A
// class behind a child selector (`[&>svg]:size-5`) sizes the child. Every
// intended height is a named size in components/ui/button.tsx, the clock
// bar's included, so the rule has no exceptions. A class constant counts
// where it is defined: in the same file, or exported by a module imported
// through `@/` or a relative path.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse as parseTypeScript } from '@typescript-eslint/parser';
import { variableOf } from './bindings.mjs';

const REPOSITORY_ROOT = resolve(import.meta.dirname, '..');
const exportCache = new Map();

// The registry button, its placeholders, and the wrappers that hand their className to it.
const ELEMENTS = new Set([
  'Button',
  'ButtonSkeleton',
  'IconButtonSkeleton',
  'RefreshButton',
  'PageActionButton',
]);
const HEIGHT_CLASS = /^(?:(?!\[&)[^\s:]+:)*!?(?:h|min-h|max-h|size)-(?!auto$)\S+$/;

/** The file an import source names, or null for a package. */
function moduleFile(fromFile, source) {
  let base = null;
  if (source.startsWith('@/')) base = resolve(REPOSITORY_ROOT, source.slice(2));
  else if (source.startsWith('.')) base = resolve(dirname(fromFile), source);
  if (!base) return null;
  return (
    [`${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts'), resolve(base, 'index.tsx')].find(existsSync) ??
    null
  );
}

/** A module's exported `const` initialisers by name, cached until the file changes. */
function exportedConstants(file) {
  let modified;
  try {
    modified = statSync(file).mtimeMs;
  } catch {
    return null;
  }
  const cached = exportCache.get(file);
  if (cached?.modified === modified) return cached.constants;
  const constants = new Map();
  try {
    const program = parseTypeScript(readFileSync(file, 'utf8'), {
      ecmaVersion: 'latest',
      sourceType: 'module',
      jsx: file.endsWith('.tsx'),
    });
    for (const statement of program.body) {
      const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : null;
      if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue;
      for (const declarator of declaration.declarations)
        if (declarator.id.type === 'Identifier' && declarator.init)
          constants.set(declarator.id.name, declarator.init);
    }
  } catch {
    // A module that does not parse fails its own lint; the importing file is not left unlinted.
    return null;
  }
  exportCache.set(file, { modified, constants });
  return constants;
}

/** The value an identifier names: a same-file `const`, or a `const` exported by the module it is imported from. */
function constantValue(identifier, context) {
  const definition = variableOf(identifier, context.sourceCode)?.defs[0];
  if (definition?.type === 'Variable' && definition.parent.kind === 'const')
    return { node: definition.node.init, local: true };
  if (definition?.type !== 'ImportBinding' || definition.node.type !== 'ImportSpecifier') return null;
  const file = moduleFile(context.filename, definition.parent.source.value);
  const imported = definition.node.imported;
  const value = file && exportedConstants(file)?.get(imported.name ?? imported.value);
  return value ? { node: value, local: false } : null;
}

/**
 * The class strings an expression can produce. An identifier in this file is
 * followed to its constant; one inside an imported module's value is not.
 */
function classStrings(node, context, seen = new Set()) {
  if (!node || seen.has(node)) return [];
  seen.add(node);
  const follow = (part) => classStrings(part, context, seen);
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'string' ? [node.value] : [];
    case 'TemplateLiteral':
      return [...node.quasis.map((quasi) => quasi.value.cooked ?? ''), ...node.expressions.flatMap(follow)];
    case 'JSXExpressionContainer':
      return follow(node.expression);
    case 'CallExpression':
      return node.arguments.flatMap(follow);
    case 'ArrayExpression':
      return node.elements.flatMap(follow);
    case 'ConditionalExpression':
      return [...follow(node.consequent), ...follow(node.alternate)];
    case 'ObjectExpression':
      // `cn({ 'h-8': compact })`: the keys are the classes.
      return node.properties.flatMap((property) => {
        if (property.type !== 'Property') return [];
        if (property.computed) return follow(property.key);
        if (property.key.type === 'Literal' && typeof property.key.value === 'string')
          return [property.key.value];
        return property.key.type === 'Identifier' ? [property.key.name] : [];
      });
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
      return follow(node.expression);
    case 'LogicalExpression':
      return [...follow(node.left), ...follow(node.right)];
    case 'Identifier': {
      const value = context && constantValue(node, context);
      return value ? classStrings(value.node, value.local ? context : null, seen) : [];
    }
    default:
      return [];
  }
}

export const buttonSizeOwnsHeightRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      auto: 'A {{element}} with `h-auto` needs `md:h-auto` too: the size sets its desktop height under `md:`, which a bare `h-auto` does not reach, so wrapped text is cut on desktop.',
      height:
        'A {{element}} takes its height from `size`; `{{token}}` overrides it. Pick the size the mockup draws (sm 44/30 px, default and icon 44/36 px, phone/desktop), or `h-auto` for text that wraps (werkflow-design skill, registry).',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier' || !ELEMENTS.has(node.name.name)) return;
        const className = node.attributes.find(
          (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'className',
        );
        if (!className?.value) return;
        const tokens = classStrings(className.value, context).flatMap((classes) => classes.split(/\s+/));
        const token = tokens.find((candidate) => HEIGHT_CLASS.test(candidate));
        if (token) context.report({ node, messageId: 'height', data: { element: node.name.name, token } });
        else if (tokens.includes('h-auto') && !tokens.includes('md:h-auto'))
          context.report({ node, messageId: 'auto', data: { element: node.name.name } });
      },
    };
  },
};
