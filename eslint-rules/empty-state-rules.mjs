// A list that renders nothing when it is empty leaves its reader guessing:
// nothing to do, not allowed, or broken (werk-flow/werkflow-planning#859).

import { variableOf } from './bindings.mjs';

const REASON = /^\s*Hidden while empty: \S+/;
const HEADINGS = new Set(['SectionTitle', 'SubpageHeader', 'CardTitle', 'CardHeader', 'h2', 'h3', 'h4']);

function isCount(node) {
  const value = node.type === 'ChainExpression' ? node.expression : node;
  return (
    value.type === 'MemberExpression' &&
    value.property.type === 'Identifier' &&
    (value.property.name === 'length' || value.property.name === 'size')
  );
}

/** `rows.length === 0` for `empty`, `rows.length > 0` for its opposite. */
function comparesCount(node, empty) {
  if (node.type !== 'BinaryExpression' || !isCount(node.left) || node.right.type !== 'Literal') return false;
  const test = `${node.operator} ${node.right.value}`;
  return (empty ? ['=== 0', '< 1', '<= 0'] : ['!== 0', '> 0', '>= 1']).includes(test);
}

/** Whether `node` can hold because a list is empty (`empty`) or only when it has rows. */
function asksForRows(node, empty, sourceCode, seen = new Set()) {
  const ask = (part, wanted = empty) => asksForRows(part, wanted, sourceCode, seen);
  if (comparesCount(node, empty)) return true;
  if (!empty && isCount(node)) return true;
  if (node.type === 'UnaryExpression' && node.operator === '!') return ask(node.argument, !empty);
  if (node.type === 'LogicalExpression') return ask(node.left) || ask(node.right);
  if (node.type === 'ConditionalExpression') return ask(node.consequent) || ask(node.alternate);
  if (node.type !== 'Identifier') return false;
  const variable = variableOf(node, sourceCode);
  const definition = variable?.defs.length === 1 ? variable.defs[0] : undefined;
  if (definition?.type !== 'Variable' || definition.parent.kind !== 'const' || seen.has(variable))
    return false;
  if (definition.node.id.type !== 'Identifier' || !definition.node.init) return false;
  seen.add(variable);
  return ask(definition.node.init);
}

function isNull(node) {
  return node?.type === 'Literal' && node.value === null;
}

function returnsNull(statement) {
  const last = statement.type === 'BlockStatement' ? statement.body.at(-1) : statement;
  return last?.type === 'ReturnStatement' && isNull(last.argument);
}

/** Whether the JSX below `node` starts a section of its own: its heading goes with its rows. */
function holdsHeading(node, visitorKeys) {
  if (node.type === 'JSXOpeningElement' && HEADINGS.has(node.name.name)) return true;
  return (visitorKeys[node.type] ?? []).some((key) =>
    [node[key]].flat().some((child) => child && holdsHeading(child, visitorKeys)),
  );
}

/** A component by its name; a lower-case helper that returns text or data hides no region. */
function componentName(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === 'FunctionDeclaration') return current.id?.name;
    if (current.type === 'FunctionExpression' || current.type === 'ArrowFunctionExpression')
      return current.parent.type === 'VariableDeclarator' && current.parent.id.type === 'Identifier'
        ? current.parent.id.name
        : undefined;
  }
  return undefined;
}

/**
 * A component that returns nothing for an empty list, and a section whose
 * heading disappears with its rows, say why in a comment right above:
 * `Hidden while empty: <reason>`. Without a reason, the region shows an
 * `EmptyState`.
 */
export const emptyListSaysWhyRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      silent:
        'This region renders nothing when its list is empty, so nobody learns why. Render <EmptyState> with a reason and the next step. If nobody would miss the region, write why right above: "Hidden while empty: <reason>" (werkflow-design, "Add a list or a table").',
    },
  },
  create(context) {
    const { sourceCode } = context;

    function saysWhy(node) {
      let line = node.loc.start.line - 1;
      const comments = sourceCode.getAllComments();
      for (;;) {
        const above = comments.find((comment) => comment.loc.end.line === line);
        if (!above) return false;
        if (REASON.test(above.value)) return true;
        line = above.loc.start.line - 1;
      }
    }

    function checkHidden(node, test, hidden) {
      if (!asksForRows(test, false, sourceCode) || !holdsHeading(hidden, sourceCode.visitorKeys)) return;
      if (!saysWhy(node)) context.report({ node, messageId: 'silent' });
    }

    return {
      IfStatement(node) {
        if (!returnsNull(node.consequent) || !asksForRows(node.test, true, sourceCode)) return;
        if (/^[A-Z]/.test(componentName(node) ?? '') && !saysWhy(node))
          context.report({ node, messageId: 'silent' });
      },
      LogicalExpression(node) {
        if (node.operator === '&&') checkHidden(node, node.left, node.right);
      },
      ConditionalExpression(node) {
        if (isNull(node.alternate)) checkHidden(node, node.test, node.consequent);
        if (isNull(node.consequent) && asksForRows(node.test, true, sourceCode))
          if (holdsHeading(node.alternate, sourceCode.visitorKeys) && !saysWhy(node))
            context.report({ node, messageId: 'silent' });
      },
    };
  },
};
