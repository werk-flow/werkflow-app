// Planning lint rules (docs/technical/realtime-and-caching.md).

/** The columns that end a visit, with the comparison that asks for one still running after an instant or a day. */
const VISIT_END_FILTER = /\b(?:end_at|end_date_exclusive)\.gte?\./;
const VISIT_START_FILTER = /\b(?:start_at|start_date)\.lte?\./;
const LOWER_BOUNDS = new Set(['gt', 'gte']);
const UPPER_BOUNDS = new Set(['lt', 'lte']);
const VISIT_ENDS = new Set(['end_at', 'end_date_exclusive']);
const VISIT_STARTS = new Set(['start_at', 'start_date']);

/** The fixed text of a string, a template or a concatenation of them; a value it holds reads as a space. */
function fixedText(node) {
  if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : '';
  if (node.type === 'TemplateLiteral') return node.quasis.map((quasi) => quasi.value.cooked ?? '').join(' ');
  if (node.type === 'BinaryExpression' && node.operator === '+')
    return `${fixedText(node.left)}${fixedText(node.right)}`;
  return '';
}

/** The filters of the builder chain a call ends, itself included: `[comparison, column]`. */
function chainFilters(node) {
  const filters = [];
  for (let call = node; call?.type === 'CallExpression' && call.callee.type === 'MemberExpression'; ) {
    const { property, object } = call.callee;
    const [column, operator] = call.arguments;
    if (property.type === 'Identifier' && column?.type === 'Literal')
      filters.push([property.name === 'filter' ? operator?.value : property.name, column.value]);
    call = object;
  }
  return filters;
}

/**
 * No hand-written overlap filter on visits. „Starts before the period ends and ends after it starts“
 * has no lower bound on the start, so no index bounds it: the Plantafel read every visit since the
 * company started to show one week (werk-flow/werkflow-planning#340). readVisitsInPeriod
 * (lib/planning/period-visits.ts) asks the database function whose index does.
 */
const noVisitPeriodFilterRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      overlap:
        'This filter reads every visit since the company started, because nothing bounds how long a visit may be. Read the visits of a period through readVisitsInPeriod (lib/planning/period-visits.ts, docs/technical/realtime-and-caching.md).',
    },
  },
  create(context) {
    const checkText = (node) => {
      // A template or concatenation inside another one is read with the outer one.
      const { parent } = node;
      if (parent.type === 'BinaryExpression' && parent.operator === '+') return;
      const text = fixedText(node);
      if (VISIT_START_FILTER.test(text) && VISIT_END_FILTER.test(text))
        context.report({ node, messageId: 'overlap' });
    };
    return {
      Literal: checkText,
      TemplateLiteral: checkText,
      BinaryExpression: checkText,
      CallExpression(node) {
        // Report a chain once, at its last call.
        if (node.parent.type === 'MemberExpression' && node.parent.object === node) return;
        const filters = chainFilters(node);
        const bounds = (methods, columns) =>
          filters.some(([method, column]) => methods.has(method) && columns.has(column));
        if (bounds(UPPER_BOUNDS, VISIT_STARTS) && bounds(LOWER_BOUNDS, VISIT_ENDS))
          context.report({ node, messageId: 'overlap' });
      },
    };
  },
};

/** @type {import('eslint').ESLint.Plugin} */
export const planningRules = { rules: { 'no-visit-period-filter': noVisitPeriodFilterRule } };
