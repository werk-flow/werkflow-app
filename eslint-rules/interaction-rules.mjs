import { variableOf } from './bindings.mjs';

// A dialog download must show its shell before the chunk arrives, and a table
// cell never swallows the click its pressed row promises.
export const interactionRules = {
  rules: {
    'table-cell-click': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          cell: "Put a row's controls in TableActionsCell; a cell's own click handler leaves its padding a dead spot under the row's pressed paint.",
        },
      },
      create(context) {
        return {
          JSXOpeningElement(node) {
            if (node.name.type !== 'JSXIdentifier' || !['TableCell', 'td'].includes(node.name.name)) return;
            for (const attribute of node.attributes)
              if (attribute.type === 'JSXAttribute' && attribute.name.name === 'onClick')
                context.report({ node: attribute, messageId: 'cell' });
          },
        };
      },
    },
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
          CallExpression(node) {
            const callee = node.callee;
            const identifier =
              callee.type === 'Identifier'
                ? callee
                : callee.type === 'MemberExpression' &&
                    callee.object.type === 'Identifier' &&
                    (callee.property.name === 'lazy' ||
                      (callee.computed &&
                        callee.property.type === 'Literal' &&
                        callee.property.value === 'lazy'))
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
            let declaration = node.parent;
            while (declaration?.type === 'CallExpression' || declaration?.type === 'ChainExpression')
              declaration = declaration.parent;
            const name =
              declaration.type === 'VariableDeclarator' && declaration.id.type === 'Identifier'
                ? declaration.id.name
                : '';
            let download = node.arguments[0];
            const visited = new Set();
            while (download?.type === 'Identifier' && !visited.has(download)) {
              visited.add(download);
              const local = variableOf(download, context.sourceCode);
              const definition = local?.defs.find((entry) => entry.type === 'Variable');
              const initializer = definition?.node.init;
              if (!initializer) break;
              download = initializer;
            }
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
