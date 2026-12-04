// Tier 2: a failed tooling check must not become a successful fallback.
function member(node, object, property) {
  return (
    node?.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === object &&
    (node.computed ? node.property.value : node.property.name) === property
  );
}

function unwrap(node) {
  while (node?.type === 'AwaitExpression' || node?.type === 'TSSatisfiesExpression')
    node = node.type === 'AwaitExpression' ? node.argument : node.expression;
  return node;
}

function successfulExit(node) {
  node = unwrap(node);
  return (
    node?.type === 'CallExpression' &&
    member(node.callee, 'process', 'exit') &&
    (node.arguments.length === 0 || unwrap(node.arguments[0])?.value === 0)
  );
}

function successValue(node) {
  node = unwrap(node);
  if (!node) return true;
  if (node.type === 'ConditionalExpression')
    return successValue(node.consequent) || successValue(node.alternate);
  if (node.type === 'LogicalExpression') return successValue(node.left) || successValue(node.right);
  if (node.type === 'SequenceExpression') return successValue(node.expressions.at(-1));
  if (node.type === 'Literal') return node.value === true || node.value === null;
  if (node.type === 'Identifier') return node.name === 'undefined';
  if (node.type === 'UnaryExpression') return node.operator === 'void';
  if (node.type === 'ArrayExpression') return node.elements.length === 0;
  if (node.type === 'ObjectExpression') return node.properties.length === 0;
  return (
    loggingCall(node) ||
    (node.type === 'CallExpression' &&
      member(node.callee, 'Promise', 'resolve') &&
      successValue(node.arguments[0]))
  );
}

function loggingCall(expression) {
  const call = unwrap(expression);
  if (call?.type !== 'CallExpression') return false;
  return (
    (call.callee.type === 'Identifier' && /^log(?:[A-Z]|$)/.test(call.callee.name)) ||
    (call.callee.type === 'MemberExpression' &&
      (call.callee.object.name === 'console' ||
        /^log(?:[A-Z]|$)/.test(
          call.callee.computed ? call.callee.property.value : call.callee.property.name,
        )))
  );
}

function onlyLogs(statement) {
  return (
    statement.type === 'EmptyStatement' ||
    (statement.type === 'ExpressionStatement' && loggingCall(statement.expression))
  );
}

const noFailOpenCatch = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      failOpen:
        'This tooling catch turns an incomplete check into success. Rethrow, return a failure or exit nonzero. If the fallback is safe, put a `-- reason` comment inside this handler explaining why (eslint-rules/tooling-catch-rules.mjs).',
    },
  },
  create(context) {
    const source = context.sourceCode;
    const handlers = [];

    function inspect(handler) {
      const body = handler.body;
      const annotated = source.getCommentsInside(handler).some((comment) => {
        // A nested callback's reason cannot excuse its enclosing handler.
        const owner = source.getNodeByRangeIndex(comment.range[0]);
        let current = owner;
        while (current && current !== handler) {
          if (current.type === 'CatchClause' || /Function/.test(current.type)) return false;
          current = current.parent;
        }
        return /--\s+\S/.test(comment.value);
      });
      if (annotated) return;
      handlers.push({ handler, body });
    }

    function report(node) {
      context.report({ node, messageId: 'failOpen' });
    }

    return {
      CatchClause: inspect,
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type !== 'MemberExpression' ||
          (callee.computed ? callee.property.value : callee.property.name) !== 'catch'
        )
          return;
        const handler = node.arguments[0];
        if (handler?.type === 'ArrowFunctionExpression' || handler?.type === 'FunctionExpression')
          inspect(handler);
      },
      'Program:exit'() {
        for (const { handler, body } of handlers) {
          if (body.type !== 'BlockStatement') {
            if (successValue(body) || successfulExit(body)) report(handler);
            continue;
          }
          // Walk AST children through the parser's visitor keys, never nested functions.
          function visit(node) {
            if (node !== body && (node.type === 'CatchClause' || /Function/.test(node.type))) return;
            if (node.type === 'ReturnStatement' && successValue(node.argument)) report(node);
            if (node.type === 'CallExpression' && successfulExit(node)) report(node);
            for (const key of source.visitorKeys[node.type] ?? []) {
              const child = node[key];
              if (Array.isArray(child)) child.forEach((value) => value && visit(value));
              else if (child) visit(child);
            }
          }
          visit(body);
          if (body.body.every(onlyLogs)) report(handler);
        }
      },
    };
  },
};

export const toolingCatchRules = { rules: { 'no-fail-open-catch': noFailOpenCatch } };
