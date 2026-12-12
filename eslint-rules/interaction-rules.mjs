import { variableOf } from './bindings.mjs';

// A dialog download must show its shell before the chunk arrives.
export const interactionRules = {
  rules: {
    'lazy-dialog-shell': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          shell: 'Load dialogs through lazyDialog, which renders a dismissible shell on first open.',
        },
      },
      create(context) {
        return {
          VariableDeclarator(node) {
            if (node.init?.type !== 'CallExpression') return;
            const callee = node.init.callee;
            const identifier =
              callee.type === 'Identifier'
                ? callee
                : callee.type === 'MemberExpression' &&
                    callee.object.type === 'Identifier' &&
                    callee.property.name === 'lazy'
                  ? callee.object
                  : null;
            if (!identifier) return;
            const binding = variableOf(identifier, context.sourceCode);
            const imported = binding?.defs.find((definition) => definition.type === 'ImportBinding');
            if (!imported) return;
            const source = imported.parent.source.value;
            const isLoader =
              source === 'next/dynamic' ||
              (source === 'react' &&
                (callee.type === 'MemberExpression' || imported.node.imported?.name === 'lazy'));
            if (!isLoader) return;
            const name = node.id.type === 'Identifier' ? node.id.name : '';
            const download = node.init.arguments[0];
            if (
              !/dialog|modal|sheet/i.test(name) &&
              !(
                download &&
                /(?:dialog|modal|sheet)(?:\.[cm]?[jt]sx?)?['"]/i.test(context.sourceCode.getText(download))
              )
            )
              return;
            context.report({ node, messageId: 'shell' });
          },
        };
      },
    },
  },
};
