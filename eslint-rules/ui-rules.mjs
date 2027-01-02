// check:changed scans lib/testing/drift/converted/*.json
// Product-UI lint rules (design canon, werkflow-design skill). Each rule
// names the incident or canon rule that motivated it so the why travels with
// the no (decision 0005).

import { readdirSync, readFileSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import statusStyleBaseline from './ui-status-style-ratchet.json' with { type: 'json' };
import compositionBaseline from './ui-composition-ratchet.json' with { type: 'json' };
import patternPartsBaseline from './pattern-parts-ratchet.json' with { type: 'json' };
import convertedScreens from '../lib/testing/drift/converted-files.json' with { type: 'json' };

import { variableOf } from './bindings.mjs';
import { buttonSizeOwnsHeightRule } from './button-height-rules.mjs';
import { emptyListSaysWhyRule } from './empty-state-rules.mjs';

const REPOSITORY_ROOT = resolve(import.meta.dirname, '..');

const SPACED_CONTAINER_CLASS = /(?:^|\s)(?:gap-|space-y-|space-x-|items-center|flex-row|sr-only)/;

function jsxElementName(node) {
  if (!node || node.type !== 'JSXElement') return null;
  const name = node.openingElement.name;
  if (name.type === 'JSXIdentifier') return name.name;
  if (name.type === 'JSXMemberExpression' && name.property.type === 'JSXIdentifier') {
    return name.property.name;
  }
  return null;
}

function classNameLiteral(node) {
  const attribute = node.openingElement.attributes.find(
    (candidate) =>
      candidate.type === 'JSXAttribute' &&
      candidate.name.type === 'JSXIdentifier' &&
      candidate.name.name === 'className',
  );
  if (!attribute || !attribute.value) return null;
  if (attribute.value.type === 'Literal') return String(attribute.value.value);
  if (attribute.value.type === 'JSXExpressionContainer') {
    const expression = attribute.value.expression;
    if (expression.type === 'Literal') return String(expression.value);
    if (expression.type === 'TemplateLiteral') {
      return expression.quasis.map((quasi) => quasi.value.raw).join(' ');
    }
    // cn(...) and friends: collect every string literal argument.
    if (expression.type === 'CallExpression') {
      return expression.arguments.flatMap((argument) => collectStringLiterals(argument)).join(' ');
    }
  }
  return null;
}

function collectStringLiterals(node) {
  if (!node) return [];
  if (node.type === 'Literal' && typeof node.value === 'string') return [node.value];
  if (node.type === 'TemplateLiteral') return node.quasis.map((quasi) => quasi.value.raw);
  if (node.type === 'LogicalExpression') {
    return [...collectStringLiterals(node.left), ...collectStringLiterals(node.right)];
  }
  if (node.type === 'ConditionalExpression') {
    return [...collectStringLiterals(node.consequent), ...collectStringLiterals(node.alternate)];
  }
  return [];
}

/**
 * A `<Label>` must sit inside `Field` (the canonical stack) or inside a
 * container whose className spaces its children (`gap-*`, `space-y-*`,
 * `items-center` for inline checkbox rows). A `Label` in a bare `div` renders
 * glued to its control — the 2026-09-03 regression in the P1-13/P1-15 forms.
 */
const labelInSpacedContainerRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      useField:
        'Label-plus-control stacks use Field so naming, required state and errors stay connected (werkflow-design: every field is a Field).',
      bareContainer:
        '<Label> sits in a container with no spacing, so it touches its control. Use <Field label=...> from components/ui/field (design canon: every field is a Field), or give the container gap-2 / space-y-2.',
    },
  },
  create(context) {
    const controlNames = new Set([
      'Input',
      'Textarea',
      'Select',
      'SearchableSelect',
      'SearchableMultiSelect',
      'DatePicker',
      'TimeInput',
      'DurationHoursInput',
      'QuantityStepper',
      'DateTimeField',
      'input',
      'textarea',
      'select',
    ]);
    function containsUnownedControl(node) {
      if (!node || typeof node !== 'object') return false;
      const name = jsxElementName(node);
      if (name === 'Field') return false;
      if (controlNames.has(name)) return true;
      return (context.sourceCode.visitorKeys[node.type] ?? []).some((key) => {
        const child = node[key];
        return Array.isArray(child) ? child.some(containsUnownedControl) : containsUnownedControl(child);
      });
    }
    return {
      JSXElement(node) {
        if (jsxElementName(node) !== 'Label') return;
        for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
          if (jsxElementName(ancestor) === 'Field') return;
        }
        let parent = node.parent;
        while (parent && (parent.type === 'JSXFragment' || parent.type === 'JSXExpressionContainer')) {
          parent = parent.parent;
        }
        if (!parent || parent.type !== 'JSXElement') return;
        const parentName = jsxElementName(parent);
        if (parentName === 'Field') return;
        if (parent.children.some((child) => child !== node && containsUnownedControl(child))) {
          context.report({ node: node.openingElement, messageId: 'useField' });
          return;
        }
        const classes = classNameLiteral(parent);
        if (classes !== null && SPACED_CONTAINER_CLASS.test(classes)) return;
        // A Label that wraps its control (checkbox rows) is fine: the label is
        // the container. Only report when the Label is a sibling of a control.
        const siblings = parent.children.filter(
          (child) => child.type === 'JSXElement' || child.type === 'JSXExpressionContainer',
        );
        if (siblings.length < 2) return;
        context.report({ node: node.openingElement, messageId: 'bareContainer' });
      },
    };
  },
};

/**
 * Lucide icons take the global 1.75 stroke from app/globals.css; a strokeWidth
 * prop per icon drifts the weight (werkflow-design: Icons). SVG primitives
 * such as the progress ring's own <circle> keep the attribute.
 */
const noLucideStrokeWidthRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      strokeWidth:
        'Lucide icons take the global 1.75 stroke from app/globals.css; drop the strokeWidth prop (werkflow-design skill: Icons). A deliberate exception uses a utility class such as [stroke-width:3].',
    },
  },
  create(context) {
    const lucideIcons = new Set();
    const lucideNamespaces = new Set();
    return {
      ImportDeclaration(node) {
        if (node.source.value !== 'lucide-react') return;
        for (const specifier of node.specifiers) {
          (specifier.type === 'ImportNamespaceSpecifier' ? lucideNamespaces : lucideIcons).add(
            specifier.local.name,
          );
        }
      },
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'strokeWidth') return;
        const name = node.parent.name;
        const isLucide =
          (name.type === 'JSXIdentifier' && lucideIcons.has(name.name)) ||
          (name.type === 'JSXMemberExpression' &&
            name.object.type === 'JSXIdentifier' &&
            lucideNamespaces.has(name.object.name));
        if (isLucide) context.report({ node, messageId: 'strokeWidth' });
      },
    };
  },
};

// `disabled` and `Button pending` both disable the control, so both answer
// to the pending-only rules below.
function disablingExpressions(openingElement) {
  return ['disabled', 'pending']
    .map((name) => jsxAttribute(openingElement, name))
    .filter((attribute) => attribute?.value?.type === 'JSXExpressionContainer');
}

function jsxAttribute(openingElement, name) {
  return openingElement.attributes.find(
    (candidate) =>
      candidate.type === 'JSXAttribute' &&
      candidate.name.type === 'JSXIdentifier' &&
      candidate.name.name === name,
  );
}

function staticAttributeValue(attribute) {
  if (!attribute || !attribute.value) return null;
  if (attribute.value.type === 'Literal') return String(attribute.value.value);
  if (attribute.value.type === 'JSXExpressionContainer' && attribute.value.expression.type === 'Literal') {
    return String(attribute.value.expression.value);
  }
  return null;
}

// Naming convention for the flags a submit button may be disabled on. A
// pending flag names the running request (isSaving, isPending, submitting,
// busy.isBusy("x"), anyBusy, isLoading). An availability flag names an action
// that does not exist right now, not a field the user still has to fill
// (formDisabled, readOnly, !hydrated, !canEdit). A `*Dirty` flag keeps its
// name in a local condition, but a submit never waits on it: a save without a
// change stays pressable and says there is nothing to save (the settings
// saves, walkthrough of 2026-10).
const PENDING_FLAG =
  /pending|busy|saving|submitting|loading|sending|deleting|uploading|working|resetting|redirecting|starting|previewing|adding|challenging|resolving|refreshing|extending|creating|importing/i;
const AVAILABILITY_FLAG = /disabled$|^readOnly$|^hydrated$|^canEdit$|dirty$/i;
const SUBMIT_AVAILABILITY_FLAG = /disabled$|^readOnly$|^hydrated$|^canEdit$/i;

const CONDITION_TYPES = new Set([
  'LogicalExpression',
  'UnaryExpression',
  'BinaryExpression',
  'ConditionalExpression',
]);

function isHookCall(node, hookName) {
  if (node?.type !== 'CallExpression') return false;
  const { callee } = node;
  if (callee.type === 'Identifier') return callee.name === hookName;
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.type === 'Identifier' &&
    callee.property.name === hookName
  );
}

// The value an arrow function computes: its expression body, or the argument
// of a body that is a single `return`.
function arrowResult(node) {
  if (node?.type !== 'ArrowFunctionExpression') return null;
  if (node.body.type !== 'BlockStatement') return node.body;
  const [statement] = node.body.body;
  return node.body.body.length === 1 && statement.type === 'ReturnStatement' ? statement.argument : null;
}

// What a const computes when the rules can read it: a condition, the result
// of `useMemo(() => <condition>, deps)`, or an arrow's result (`const
// canSubmit = () => ...` called as `canSubmit()`). The useMemo `canSubmit` of
// the dispatch dialog hid its gate from both rules (UI audit of 2026-10-17).
function computedCondition(init) {
  if (CONDITION_TYPES.has(init?.type)) return init;
  if (isHookCall(init, 'useMemo')) return arrowResult(init.arguments[0]);
  return arrowResult(init);
}

// A flag computed in the same file (`const submitDisabled = submitting ||
// reason.trim().length < 8`, a `useMemo` over the same condition) is judged
// by the condition it computes, so a `*Disabled` or neutral name cannot hide
// a validation hint. A pending name, a named availability flag (canEdit,
// readOnly, hydrated, *Dirty), a prop, a hook result and a destructured value
// keep their name; a `*Disabled` prop is judged where the parent passes it.
function conditionResolver(context) {
  const seen = new Set();
  return (identifier) => {
    const { name } = identifier;
    if (PENDING_FLAG.test(name) || seen.has(name)) return null;
    if (AVAILABILITY_FLAG.test(name) && !/disabled$/i.test(name)) return null;
    for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
      const variable = scope.set.get(name);
      if (!variable) continue;
      const [definition] = variable.defs;
      if (
        variable.defs.length !== 1 ||
        definition.type !== 'Variable' ||
        definition.parent.kind !== 'const' ||
        definition.node.id.type !== 'Identifier'
      )
        return null;
      const condition = computedCondition(definition.node.init);
      if (!condition) return null;
      seen.add(name);
      return condition;
    }
    return null;
  };
}

// The value of a local `const [value, setValue] = useState(...)`: what the
// user typed or chose in this component.
function isLocalStateValue(identifier, context) {
  for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (!variable) continue;
    const [definition] = variable.defs;
    return (
      variable.defs.length === 1 &&
      definition.type === 'Variable' &&
      definition.node.id.type === 'ArrayPattern' &&
      definition.node.id.elements[0] === definition.name &&
      isHookCall(definition.node.init, 'useState')
    );
  }
  return false;
}

function referencedFlagNames(node, resolve, names = []) {
  if (!node || typeof node !== 'object') return names;
  switch (node.type) {
    case 'Identifier': {
      const condition = resolve(node);
      if (condition) return referencedFlagNames(condition, resolve, names);
      names.push(node.name);
      return names;
    }
    case 'MemberExpression':
      // `form.formState.isDirty` and `busy.anyBusy` are named by their last segment.
      names.push(!node.computed && node.property.type === 'Identifier' ? node.property.name : '<computed>');
      return names;
    case 'CallExpression':
      // `Boolean(isSaving)` only coerces: the wrapped expression names the flag.
      if (node.callee.type === 'Identifier' && node.callee.name === 'Boolean' && node.arguments.length === 1)
        return referencedFlagNames(node.arguments[0], resolve, names);
      // `busy.isBusy("state")`: the callee names the flag, the arguments select it.
      return referencedFlagNames(node.callee, resolve, names);
    case 'Literal':
      return names;
    case 'UnaryExpression':
      return referencedFlagNames(node.argument, resolve, names);
    case 'LogicalExpression':
    case 'BinaryExpression':
      referencedFlagNames(node.left, resolve, names);
      return referencedFlagNames(node.right, resolve, names);
    case 'ConditionalExpression':
      referencedFlagNames(node.test, resolve, names);
      referencedFlagNames(node.consequent, resolve, names);
      return referencedFlagNames(node.alternate, resolve, names);
    default:
      names.push('<expression>');
      return names;
  }
}

/**
 * "The submit button is never disabled as a validation hint" (design canon,
 * Forms and Enter): a disabled submit makes the user hunt for the missing
 * field and is skipped by keyboard and screen readers. It stays enabled and
 * the submit handler marks the fields through `Field error` and focuses the
 * first one (`focusFirstInvalidField`, lib/ui/field-validation). About forty
 * buttons gated on `reason.trim().length < 3` or `!selectedId` were converted
 * on 2026-10-01. The named exception (at most two obvious required fields)
 * carries an inline disable with its reason.
 */
const submitDisabledOnlyWhilePendingRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      validationHint:
        "A submit button is disabled only while its request is pending. `{{name}}` is not a pending or availability flag (PENDING_FLAG / SUBMIT_AVAILABILITY_FLAG in eslint-rules/ui-rules.mjs): keep the button enabled; on submit, show the missing field through Field's `error` and focus it, or say that there is nothing to save (werkflow-design skill: Forms and Enter).",
    },
  },
  create(context) {
    const report = (expression, node) => {
      const offending = referencedFlagNames(expression, conditionResolver(context)).find(
        (name) => !PENDING_FLAG.test(name) && !SUBMIT_AVAILABILITY_FLAG.test(name),
      );
      if (offending) context.report({ node, messageId: 'validationHint', data: { name: offending } });
    };
    return {
      JSXOpeningElement(node) {
        // A form component's `submitDisabled` prop ends on its submit button:
        // judge it where the parent computes it.
        for (const attribute of disabledProps(node, /^submit[A-Z]?\w*Disabled$/))
          report(attribute.value.expression, attribute);
        if (node.name.type !== 'JSXIdentifier' || !/^(Button|button|PlainButton)$/.test(node.name.name))
          return;
        if (staticAttributeValue(jsxAttribute(node, 'type')) !== 'submit') return;
        for (const disabled of disablingExpressions(node)) report(disabled.value.expression, disabled);
      },
    };
  },
};

// The `*Disabled` props a parent passes to a component (`<ReasonForm
// submitDisabled={!reason.trim()} />`): the component trusts its prop name, so
// the rules judge the value at the call site.
function disabledProps(openingElement, pattern) {
  const { name } = openingElement;
  const isComponent =
    (name.type === 'JSXIdentifier' && /^[A-Z]/.test(name.name)) || name.type === 'JSXMemberExpression';
  if (!isComponent) return [];
  return openingElement.attributes.filter(
    (attribute) =>
      attribute.type === 'JSXAttribute' &&
      attribute.name.type === 'JSXIdentifier' &&
      pattern.test(attribute.name.name) &&
      attribute.value?.type === 'JSXExpressionContainer',
  );
}

const COUNT_COMPARISON = new Set(['===', '==', '!==', '!=', '<', '<=', '>', '>=']);
const COUNT_NAME = /(count|length|size)$/i;

function countOperand(node) {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier')
    return node.property.name;
  return null;
}

function isInputCount(node) {
  const name = countOperand(node);
  return name !== null && COUNT_NAME.test(name) && !PENDING_FLAG.test(name);
}

// `items.length === 0`, `!items.length`, `ids.size < 1`, `changeCount === 0`,
// and the positive spellings a `canSubmit` uses (`items.length > 0`): the
// button waits for something to be chosen or entered. A running count
// (`uploadingCount > 0`) is a pending flag.
function emptinessCheck(node) {
  if (node.type === 'UnaryExpression' && node.operator === '!') return isInputCount(node.argument);
  if (node.type !== 'BinaryExpression' || !COUNT_COMPARISON.has(node.operator)) return false;
  if (node.right.type !== 'Literal' || (node.right.value !== 0 && node.right.value !== 1)) return false;
  return isInputCount(node.left);
}

// `!file`, `file === null`, `value === ''` over a local useState value: a
// field the user still has to fill. The positive spelling a `canSubmit` uses
// (`file !== null`) counts too, as `items.length > 0` does for counts.
function missingStateValue(node, context) {
  const operand =
    node.type === 'UnaryExpression' && node.operator === '!'
      ? node.argument
      : node.type === 'BinaryExpression' &&
          ['===', '==', '!==', '!='].includes(node.operator) &&
          ((node.right.type === 'Literal' && (node.right.value === null || node.right.value === '')) ||
            (node.right.type === 'Identifier' && node.right.name === 'undefined'))
        ? node.left
        : null;
  if (operand?.type !== 'Identifier') return false;
  if (PENDING_FLAG.test(operand.name) || AVAILABILITY_FLAG.test(operand.name)) return false;
  return isLocalStateValue(operand, context);
}

// Form input the user still has to provide: typed text (`reason.trim()`), a
// choice (`selectedId`, `selectedDocumentIds.size`), an empty collection or
// count, or an unset local state value, also behind a local condition
// (`const missingReason = !reason.trim()`) or a `useMemo`.
function validityInput(node, resolve, context) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'Identifier' && /^selected($|[A-Z])/.test(node.name)) return node.name;
  if (node.type === 'Identifier') return validityInput(resolve(node), resolve, context);
  if (emptinessCheck(node) || missingStateValue(node, context)) return context.sourceCode.getText(node);
  if (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.property.type === 'Identifier' &&
    /^selected($|[A-Z])/.test(node.property.name)
  )
    return node.property.name;
  if (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'trim'
  )
    return '.trim()';
  for (const key of ['object', 'callee', 'argument', 'left', 'right', 'test', 'consequent', 'alternate']) {
    // A value whose member is read (`activeRows.length`) is data, not a flag:
    // only its own name can say it is a choice.
    if (key === 'object' && node.object?.type === 'Identifier') {
      if (/^selected($|[A-Z])/.test(node.object.name)) return node.object.name;
      continue;
    }
    const found = validityInput(node[key], resolve, context);
    if (found) return found;
  }
  for (const argument of node.type === 'CallExpression' ? node.arguments : []) {
    const found = validityInput(argument, resolve, context);
    if (found) return found;
  }
  return null;
}

/**
 * The submit rule's sibling for action buttons (`onClick`, no `type="submit"`):
 * a dialog's "Verknüpfen", "Hinzufügen" or "Speichern" disabled until a
 * choice is made or a reason is typed hides what is missing just like a
 * disabled submit (CodeRabbit review of 2026-10-03: the promote, match,
 * link, add-requirement and project-assignment buttons). The button stays
 * enabled, the click marks the field and focuses it (`focusFirstInvalidField`).
 * A batch bar that acts on the current selection may disable on an empty
 * selection, with an inline disable that names the reason.
 */
const actionDisabledOnlyWhilePendingRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      validationHint:
        "An action button is disabled only while its request is pending. `{{input}}` is form input the user still has to provide: keep the button enabled, mark the field through Field's `error` and focus it on click (werkflow-design skill: Forms and Enter).",
    },
  },
  create(context) {
    const report = (expression, node) => {
      const input = validityInput(expression, conditionResolver(context), context);
      if (input) context.report({ node, messageId: 'validationHint', data: { input } });
    };
    return {
      JSXOpeningElement(node) {
        // `saveDisabled`, `actionDisabled` and the like end on a component's
        // action button; the submit rule judges `submit*Disabled`.
        for (const attribute of disabledProps(node, /^(?!submit)[a-z]\w*Disabled$/))
          report(attribute.value.expression, attribute);
        if (node.name.type !== 'JSXIdentifier' || !/^(Button|button|PlainButton)$/.test(node.name.name))
          return;
        if (staticAttributeValue(jsxAttribute(node, 'type')) === 'submit') return;
        for (const disabled of disablingExpressions(node)) report(disabled.value.expression, disabled);
      },
    };
  },
};

/** An empty or valueless `aria-label` names nothing; a dynamic value is trusted. */
function namesElement(attribute) {
  if (!attribute || !attribute.value) return false;
  const staticValue = staticAttributeValue(attribute);
  return staticValue === null || staticValue.trim() !== '';
}

/** Names `lucide-react` exports to their local identifiers in this file. */
function lucideIdentifiers(context) {
  const names = new Set(['Spinner']);
  for (const statement of context.sourceCode.ast.body) {
    if (statement.type !== 'ImportDeclaration' || statement.source.value !== 'lucide-react') continue;
    for (const specifier of statement.specifiers) {
      if (specifier.type === 'ImportSpecifier') names.add(specifier.local.name);
    }
  }
  return names;
}

/** An expression that renders only icons: an icon element, or a choice between such. */
function rendersOnlyIcons(expression, icons) {
  if (!expression) return false;
  if (expression.type === 'JSXElement') {
    const name = expression.openingElement.name;
    return name.type === 'JSXIdentifier' && icons.has(name.name);
  }
  if (expression.type === 'ConditionalExpression')
    return rendersOnlyIcons(expression.consequent, icons) && rendersOnlyIcons(expression.alternate, icons);
  if (expression.type === 'LogicalExpression') return rendersOnlyIcons(expression.right, icons);
  return false;
}

/** A Button whose children are all icons: nothing on screen names it. */
function isIconOnly(node, icons) {
  const children = (node.parent.type === 'JSXElement' ? node.parent.children : []).filter(
    (child) => !(child.type === 'JSXText' && child.value.trim() === ''),
  );
  return (
    children.length > 0 &&
    children.every((child) =>
      child.type === 'JSXExpressionContainer'
        ? rendersOnlyIcons(child.expression, icons)
        : rendersOnlyIcons(child, icons),
    )
  );
}

/**
 * An icon-only button is the `Button` icon size with its `label`: the label
 * is the German accessible name and the desktop tooltip (`title`), and the
 * Button type requires it for an icon size. Unnamed remove and clear controls
 * in the Aufträge filter bar were announced as "Schaltfläche" (UI audit,
 * 2026-10-01); 33 named ones had no tooltip (werk-flow/werkflow-planning#923).
 * An empty label names nothing; a dynamic one is trusted.
 */
const iconButtonNeedsNameRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      unnamed:
        'An icon Button (size="{{size}}") needs a German `label` naming its action; it becomes the accessible name and the desktop tooltip (werkflow-design skill: Shape, type and focus).',
      iconOnly:
        'This Button shows only an icon. Give it an icon size and a German `label` (`<Button size="icon" label="…">`), so it gets an accessible name and a desktop tooltip.',
    },
  },
  create(context) {
    let icons;
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'Button') return;
        const sizeAttribute = jsxAttribute(node, 'size');
        const size = staticAttributeValue(sizeAttribute);
        if (size?.startsWith('icon')) {
          if (!namesElement(jsxAttribute(node, 'label')))
            context.report({ node, messageId: 'unnamed', data: { size } });
          return;
        }
        // A size chosen at runtime may be an icon size; the Button type then requires the label.
        if (sizeAttribute && size === null) return;
        icons ??= lucideIdentifiers(context);
        if (isIconOnly(node, icons)) context.report({ node, messageId: 'iconOnly' });
      },
    };
  },
};

/**
 * A right-aligned table cell is a number column: `TableCell numeric` and
 * `TableHead numeric` carry the alignment, tabular figures, no wrapping and
 * the dash for a missing value (werk-flow/werkflow-planning#923, N14). A cell
 * of row controls is `TableActionsCell`. A class built at runtime is trusted.
 */
const tableNumericColumnRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      handBuilt:
        'A right-aligned {{tag}} is a number column: pass `numeric` instead of `text-right`, so it gets tabular figures, no wrapping and a dash when the value is missing. A cell of row controls is TableActionsCell.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier' || !/^Table(Cell|Head)$/.test(node.name.name)) return;
        if (node.parent.type !== 'JSXElement' && node.parent.type !== 'JSXFragment') return;
        const classes = node.parent.type === 'JSXElement' ? classNameLiteral(node.parent) : null;
        if (classes && /(^|\s)text-right(\s|$)/.test(classes))
          context.report({ node, messageId: 'handBuilt', data: { tag: node.name.name } });
      },
    };
  },
};

/**
 * A phone field is `Input kind={PHONE_KIND}`: it gets the phone keyboard and, when
 * it is left, a normalized number and a short-number hint
 * (lib/ui/forgiving-input.ts). A hand-set `type="tel"` gets neither.
 */
const typedInputKindRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      handBuilt:
        'A phone field is `Input kind={PHONE_KIND}`, not `type="tel"`: the kind normalizes the number when the field is left and flags one that is too short.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'Input') return;
        const type = node.attributes.find(
          (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'type',
        );
        if (type && staticControlValue(type) === 'tel') context.report({ node, messageId: 'handBuilt' });
      },
    };
  },
};

/**
 * Raw `<button>` and raw text `<input>` are registry-owned (components/ui):
 * `Button` or `PlainButton` set the type and the focus ring, `Input` inside
 * `Field` carries the label, the error and the ARIA wiring. 63 raw buttons
 * without a type and one unlabeled raw search input were converted on
 * 2026-10-01. File pickers and hidden form values stay raw.
 */
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'tel', 'url', 'password']);

/** A static attribute value, a template literal without expressions included; null when it is built at runtime. */
function staticControlValue(attribute) {
  const expression = attribute?.value?.type === 'JSXExpressionContainer' ? attribute.value.expression : null;
  if (expression?.type === 'TemplateLiteral' && expression.expressions.length === 0)
    return expression.quasis[0]?.value.cooked ?? null;
  return staticAttributeValue(attribute);
}

const HIDING_PROPS = new Set(['className', 'hidden', 'style']);

/** A spread of an object literal whose fixed keys leave the hiding props alone, such as `{...{ webkitdirectory: '' }}`. */
function isInertSpread(attribute) {
  const argument = attribute.argument;
  return (
    argument.type === 'ObjectExpression' &&
    argument.properties.every(
      (property) =>
        property.type === 'Property' &&
        !property.computed &&
        !HIDING_PROPS.has(
          property.key.type === 'Identifier' ? property.key.name : String(property.key.value),
        ),
    )
  );
}

/**
 * A file input on screen shows the browser's own „Choose File No file chosen“
 * in the browser's language. A picker hidden behind a button proves it by a
 * class that is exactly `hidden` or `sr-only`, or a `hidden` attribute that
 * is always on. Any other class may show it again (`hidden md:block`,
 * `sr-only focus:not-sr-only`), as may a class built at runtime,
 * `hidden={open}`, an inline `style` or a spread that can override them.
 * `aria-hidden` hides it from assistive technology only, not from the eye, so
 * it does not count.
 */
function isHiddenFileInput(node) {
  if (jsxAttribute(node, 'style')) return false;
  if (
    node.attributes.some((attribute) => attribute.type === 'JSXSpreadAttribute' && !isInertSpread(attribute))
  )
    return false;
  const hidden = jsxAttribute(node, 'hidden');
  if (hidden && (hidden.value === null || staticControlValue(hidden) === 'true')) return true;
  const classes = staticControlValue(jsxAttribute(node, 'className'))?.trim();
  return classes === 'hidden' || classes === 'sr-only';
}

const noRawControlsRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      button:
        'Raw <button> outside components/ui: use Button for an action or PlainButton (components/ui/plain-button) for a clickable region. Both set the type and the focus ring.',
      input:
        'Raw text <input> outside components/ui: use Input inside Field (components/ui/input, components/ui/field). Only hidden inputs and hidden file pickers stay raw.',
      file: 'A visible file input reads „Choose File No file chosen“ in the browser\'s language: use FileInput inside Field (components/ui/file-input). A picker behind its own button stays a raw <input type="file"> with className "hidden" or "sr-only".',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier') return;
        if (node.name.name === 'button') {
          context.report({ node, messageId: 'button' });
          return;
        }
        if (node.name.name !== 'input' && node.name.name !== 'Input') return;
        // The other native types (date, number, checkbox, ...) have their own
        // registry bans; a dynamic type is left to review.
        const typeAttribute = jsxAttribute(node, 'type');
        // The browser reads the type case-insensitively.
        const type = staticControlValue(typeAttribute)?.toLowerCase() ?? null;
        if (type === 'file') {
          // The registry Input always renders a visible box.
          if (node.name.name === 'Input' || !isHiddenFileInput(node))
            context.report({ node, messageId: 'file' });
          return;
        }
        if (node.name.name === 'Input') return;
        // An empty static type falls back to text in the browser.
        if (typeAttribute ? type === '' || TEXT_INPUT_TYPES.has(type) : true)
          context.report({ node, messageId: 'input' });
      },
    };
  },
};

/**
 * A `<p>` holds phrasing content only. The HTML parser closes an open
 * paragraph at the start tag of a block element, so the browser's DOM no
 * longer matches the server markup and React cannot hydrate it: a skeleton
 * `div` inside a `p` raised React #418 on the approvals tab (2026-10-02).
 * The registry components listed here render a block element themselves.
 */
const BLOCK_ELEMENTS = new Set([
  'div',
  'p',
  'ul',
  'ol',
  'table',
  'section',
  'article',
  'header',
  'footer',
  'nav',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'blockquote',
  'hr',
  'dl',
  'figure',
  'Skeleton',
  'Card',
  'ErrorText',
  'SectionError',
  'SectionErrorView',
  'EmptyState',
  'Field',
]);

const noBlockInParagraphRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      blockInParagraph:
        '<{{name}}> renders a block element inside a <p>: the HTML parser closes the paragraph and the server markup no longer hydrates. Use a <div> for the outer element or a <span> inside.',
    },
  },
  create(context) {
    return {
      JSXElement(node) {
        const name = jsxElementName(node);
        if (!name || !BLOCK_ELEMENTS.has(name)) return;
        // The nearest enclosing block decides: report only the outermost block inside a <p>.
        for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
          if (ancestor.type === 'JSXAttribute') return;
          const ancestorName = jsxElementName(ancestor);
          if (!ancestorName || !BLOCK_ELEMENTS.has(ancestorName)) continue;
          if (ancestorName === 'p') context.report({ node, messageId: 'blockInParagraph', data: { name } });
          return;
        }
      },
    };
  },
};

// A setter of a pending flag: setIsSaving, setBusy, setDeleting.
const PENDING_SETTER =
  /^set(?=[A-Z])\w*?(?:Pending|Busy|Loading|Saving|Submitting|Deleting|Sending|Uploading|Removing|Creating|Updating|Working)\w*$/;

function isFunctionNode(node) {
  return (
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression'
  );
}

function pendingFlagCall(node) {
  if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier') return null;
  if (!PENDING_SETTER.test(node.callee.name) || node.arguments.length !== 1) return null;
  const [argument] = node.arguments;
  if (argument.type !== 'Literal' || typeof argument.value !== 'boolean') return null;
  return { name: node.callee.name, value: argument.value, node };
}

// The function's own nodes, without the nodes of nested functions.
function ownNodes(fn, visitorKeys) {
  const nodes = [];
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (isFunctionNode(node)) return;
    nodes.push(node);
    for (const key of visitorKeys[node.type] ?? []) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  };
  visit(fn.body);
  return nodes;
}

function containsNode(outer, inner) {
  return Boolean(outer) && inner.range[0] >= outer.range[0] && inner.range[1] <= outer.range[1];
}

function isCatchCall(node) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'catch'
  );
}

// A callback whose call result is chained into `.catch(...)` rejects into that
// handler (`busy.run(id, async () => …).catch(…)`), which owns the failure.
function rejectionCaughtByChain(fn) {
  let call = fn.parent;
  if (call?.type !== 'CallExpression' || !call.arguments.includes(fn)) return false;
  while (call.parent?.type === 'MemberExpression' && call.parent.object === call) {
    const member = call.parent;
    if (member.parent?.type !== 'CallExpression' || member.parent.callee !== member) return false;
    if (isCatchCall(member.parent)) return true;
    call = member.parent;
  }
  return false;
}

/**
 * A pending flag set before an await and reset only on the success path stays
 * true when the call rejects: the control spins forever and blocks a retry or
 * the dialog close (CodeRabbit review of 2026-10-03: the schedule, condition,
 * personnel and vacation forms and the member actions). The reset belongs in a
 * `finally`, or in the `catch` as well as after the await.
 */
const pendingResetOnFailureRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      successOnlyReset:
        '`{{name}}(true)` is reset only after an await that can reject, so the control stays pending when the call fails. Reset it in a `finally`, or in the `catch` as well (werkflow-design skill: No silent failures).',
    },
  },
  create(context) {
    function check(fn) {
      if (!fn.body || fn.body.type !== 'BlockStatement' || rejectionCaughtByChain(fn)) return;
      const nodes = ownNodes(fn, context.sourceCode.visitorKeys);
      const flags = nodes.map(pendingFlagCall).filter(Boolean);
      // `await x.catch(…)` cannot reject.
      const awaits = nodes.filter((node) => node.type === 'AwaitExpression' && !isCatchCall(node.argument));
      const tries = nodes.filter((node) => node.type === 'TryStatement');
      for (const start of flags.filter((flag) => flag.value)) {
        const resets = flags.filter(
          (flag) => !flag.value && flag.name === start.name && flag.node.range[0] > start.node.range[0],
        );
        if (resets.length === 0) continue;
        const resetsIn = (block) => resets.some((reset) => containsNode(block, reset.node));
        const lastReset = Math.max(...resets.map((reset) => reset.node.range[0]));
        const unprotected = awaits.some(
          (awaitNode) =>
            awaitNode.range[0] > start.node.range[0] &&
            awaitNode.range[0] < lastReset &&
            !tries.some(
              (tryNode) =>
                containsNode(tryNode.block, awaitNode) &&
                (resetsIn(tryNode.finalizer) || resetsIn(tryNode.handler)),
            ),
        );
        if (unprotected)
          context.report({ node: start.node, messageId: 'successOnlyReset', data: { name: start.name } });
      }
    }
    return {
      FunctionDeclaration: check,
      FunctionExpression: check,
      ArrowFunctionExpression: check,
    };
  },
};

// Control props through which a user edits a state: the registry's change
// handlers, and a setter handed to a child form section (`setForm={setForm}`).
const EDIT_PROP = /^(?:onChange|onValueChange|onCheckedChange|onInput|set[A-Z]\w*)$/;

/** Each `const [state, setState] = useState(…)` of the file: setter variable to state variable and name. */
function stateSettersOf(program, sourceCode) {
  const setters = new Map();
  walk(program, sourceCode.visitorKeys, (node) => {
    if (node.type !== 'VariableDeclarator' || node.id.type !== 'ArrayPattern') return;
    const callee = node.init?.type === 'CallExpression' ? node.init.callee : null;
    const name = callee?.type === 'MemberExpression' ? callee.property.name : callee?.name;
    const [state, setter] = node.id.elements;
    if (name !== 'useState' || state?.type !== 'Identifier' || setter?.type !== 'Identifier') return;
    setters.set(variableOf(setter, sourceCode), {
      variable: variableOf(state, sourceCode),
      name: state.name,
    });
  });
  return setters;
}

/** The identifiers `node` reads, property names excluded. */
function identifiersIn(node, visitorKeys) {
  const identifiers = [];
  walk(node, visitorKeys, (inner) => {
    const parent = inner.parent;
    const propertyName = parent?.type === 'MemberExpression' && parent.property === inner && !parent.computed;
    if (inner.type === 'Identifier' && !propertyName) identifiers.push(inner);
  });
  return identifiers;
}

/** The values of the props whose name matches `pattern`. */
function propValues(program, visitorKeys, pattern) {
  const values = [];
  walk(program, visitorKeys, (node) => {
    if (node.type !== 'JSXAttribute' || node.name.type !== 'JSXIdentifier') return;
    if (pattern.test(node.name.name) && node.value?.type === 'JSXExpressionContainer')
      values.push(node.value);
  });
  return values;
}

// The function a local name holds (`const changeName = (event) => …`), whose body a prop then runs.
function localFunctionOf(variable) {
  const definition = variable?.defs[0]?.node;
  if (definition?.type === 'FunctionDeclaration') return definition;
  const init = definition?.type === 'VariableDeclarator' ? definition.init : null;
  return init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression' ? init : null;
}

/**
 * Setters of the states a user types into. A change handler, the local
 * function it names, or a handed-down setter prop reads the setter's binding;
 * and a control shows the state as its value: by binding, or by name through
 * the parameter of a child form section that receives it.
 */
function fieldSettersOf(program, sourceCode) {
  const { visitorKeys } = sourceCode;
  const changed = new Set();
  for (const value of propValues(program, visitorKeys, EDIT_PROP)) {
    for (const identifier of identifiersIn(value, visitorKeys)) {
      const variable = variableOf(identifier, sourceCode);
      changed.add(variable);
      const handler = localFunctionOf(variable);
      if (handler)
        identifiersIn(handler.body, visitorKeys).forEach((inner) =>
          changed.add(variableOf(inner, sourceCode)),
        );
    }
  }
  const shownVariables = new Set();
  const shownParameters = new Set();
  for (const value of propValues(program, visitorKeys, /^(?:value|checked|values)$/)) {
    for (const identifier of identifiersIn(value, visitorKeys)) {
      const variable = variableOf(identifier, sourceCode);
      if (variable?.defs[0]?.type === 'Parameter') shownParameters.add(identifier.name);
      else shownVariables.add(variable);
    }
  }
  const fields = new Map();
  for (const [setter, state] of stateSettersOf(program, sourceCode)) {
    const shown = shownVariables.has(state.variable) || shownParameters.has(state.name);
    if (changed.has(setter) && shown) fields.set(setter, state.name);
  }
  return fields;
}

function walk(node, visitorKeys, visit) {
  if (!node || typeof node.type !== 'string') return;
  visit(node);
  for (const key of visitorKeys[node.type] ?? []) {
    const child = node[key];
    if (Array.isArray(child)) child.forEach((item) => walk(item, visitorKeys, visit));
    else walk(child, visitorKeys, visit);
  }
}

// A callback of `.then`, `.catch` or `.finally` runs after the answer as a whole.
function isAnswerCallback(fn) {
  const call = fn.parent;
  return (
    call?.type === 'CallExpression' &&
    call.arguments.includes(fn) &&
    call.callee.type === 'MemberExpression' &&
    call.callee.property.type === 'Identifier' &&
    ['then', 'catch', 'finally'].includes(call.callee.property.name)
  );
}

// An updater that reads the current value decides per edit; one that ignores it overwrites.
function readsCurrentValue(argument, visitorKeys) {
  if (argument.type !== 'ArrowFunctionExpression' && argument.type !== 'FunctionExpression') return false;
  const [param] = argument.params;
  if (param?.type !== 'Identifier') return param !== undefined;
  let read = false;
  walk(argument.body, visitorKeys, (node) => {
    if (node.type === 'Identifier' && node.name === param.name) read = true;
  });
  return read;
}

/**
 * A save's answer that sets a form field by hand overwrites what the user
 * typed while the save ran: the fields stay editable, and the success or
 * failure handler lands later (the article price form, the offer editor and
 * the KI composer: werk-flow/werkflow-planning#811). The shared form path
 * `useFormDraft` (`hooks/use-form-draft.ts`) applies an answer only to a
 * draft unchanged since the send. Reported: after an await, or in a `.then`,
 * `.catch` or `.finally` callback, the setter of a field given a value or an
 * updater that ignores the current value. A field is a state a control shows
 * as its `value` or `checked` and a change handler sets. Out of sight: a form
 * kept in a `.ts` hook, and a field reset inside an updater that also reads
 * the current value.
 */
const saveAnswerKeepsNewerEditsRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      overwrite:
        '`{{setter}}` sets the edited field `{{state}}` after the save answers, so it overwrites what the user typed meanwhile. Keep the form in `useFormDraft` (hooks/use-form-draft.ts) and call `saved(sent, next)`, which leaves a draft changed since the send as it is.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const { visitorKeys } = sourceCode;
    let fields = new Map();
    function check(fn) {
      const whole = isAnswerCallback(fn);
      if (!fn.async && !whole) return;
      const nodes = ownNodes(fn, visitorKeys);
      const awaits = nodes.filter((node) => node.type === 'AwaitExpression');
      for (const call of nodes) {
        if (call.type !== 'CallExpression' || call.callee.type !== 'Identifier') continue;
        const setter = variableOf(call.callee, sourceCode);
        if (!fields.has(setter) || call.arguments.length !== 1) continue;
        const afterAnswer = whole || awaits.some((node) => node.range[0] < call.range[1]);
        if (!afterAnswer || readsCurrentValue(call.arguments[0], visitorKeys)) continue;
        context.report({
          node: call,
          messageId: 'overwrite',
          data: { setter: call.callee.name, state: fields.get(setter) },
        });
      }
    }
    return {
      Program(program) {
        fields = fieldSettersOf(program, sourceCode);
      },
      FunctionDeclaration: check,
      FunctionExpression: check,
      ArrowFunctionExpression: check,
    };
  },
};

function isCaptureOption(node) {
  if (!node) return false;
  if (node.type === 'Literal') return node.value === true;
  return (
    node.type === 'ObjectExpression' &&
    node.properties.some(
      (property) =>
        property.type === 'Property' &&
        property.key.type === 'Identifier' &&
        property.key.name === 'capture' &&
        property.value.type === 'Literal' &&
        property.value.value === true,
    )
  );
}

function resolveFunction(node, scope) {
  if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') return node;
  if (node.type !== 'Identifier') return null;
  for (let current = scope; current; current = current.upper) {
    const variable = current.set.get(node.name);
    if (!variable) continue;
    const definition = variable.defs[0]?.node;
    if (definition?.type === 'FunctionDeclaration') return definition;
    if (definition?.type === 'VariableDeclarator') return definition.init ?? null;
    return null;
  }
  return null;
}

/**
 * A page-wide keydown listener (`window` or `document`, bubble phase) runs
 * after every dialog, menu and drag that handled the same key, so it must skip
 * a key they consumed (`event.defaultPrevented`): Escape that cancelled a drag
 * also closed the Parkplatz panel, and Escape that closed the account menu
 * also closed the mobile drawer (third review pass and the follow-up sweep).
 * A capture-phase listener runs first and owns the key instead.
 */
const globalKeyHandlerRespectsConsumedRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      consumedKey:
        'A bubble-phase keydown listener on `{{target}}` must return when `event.defaultPrevented` is true: a dialog, menu or drag that already handled the key consumed it (werkflow-design skill: Interaction canon).',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type !== 'MemberExpression' ||
          callee.property.type !== 'Identifier' ||
          callee.property.name !== 'addEventListener' ||
          callee.object.type !== 'Identifier' ||
          !['window', 'document'].includes(callee.object.name)
        )
          return;
        const [type, listener, options] = node.arguments;
        if (type?.type !== 'Literal' || type.value !== 'keydown' || !listener || isCaptureOption(options))
          return;
        const handler = resolveFunction(listener, context.sourceCode.getScope(node));
        if (handler && context.sourceCode.getText(handler).includes('defaultPrevented')) return;
        context.report({ node, messageId: 'consumedKey', data: { target: callee.object.name } });
      },
    };
  },
};

// A flag that names a running write. Reads (loading, refreshing, previewing,
// searching) stay out: a dialog that waits for its options must still close.
const WRITE_PENDING_FLAG =
  /pending|busy|saving|submitting|sending|deleting|uploading|working|resetting|creating|importing|adding|removing|updating|applying|linking|confirming|running|starting|redirecting/i;
const READ_FLAG = /load|refresh|preview|search|settl/i;

// A progressive flag names a running operation too (isDissolving, isArchiving).
const PROGRESSIVE_FLAG = /^is[A-Z]\w*ing$/;
const UI_STATE_FLAG = /editing|dragging|hovering|showing|opening|closing/i;

// A setter (setPendingAction) writes the flag; only a read guards a close.
function isWritePendingName(name) {
  if (/^set[A-Z]/.test(name) || READ_FLAG.test(name) || UI_STATE_FLAG.test(name)) return false;
  return WRITE_PENDING_FLAG.test(name) || PROGRESSIVE_FLAG.test(name);
}

function identifierNames(node, visitorKeys, names = []) {
  if (!node || typeof node.type !== 'string') return names;
  if (node.type === 'Identifier') names.push(node.name);
  for (const key of visitorKeys[node.type] ?? []) {
    const child = node[key];
    if (Array.isArray(child)) child.forEach((item) => identifierNames(item, visitorKeys, names));
    else identifierNames(child, visitorKeys, names);
  }
  return names;
}

// A local function or function-valued const; a parameter (a handler the
// parent passed in) resolves to nothing.
function localFunction(node, scope) {
  if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') return node;
  if (node.type !== 'Identifier') return null;
  for (let current = scope; current; current = current.upper) {
    const variable = current.set.get(node.name);
    if (!variable) continue;
    const [definition] = variable.defs;
    if (definition?.type === 'FunctionName') return definition.node;
    const init = definition?.type === 'Variable' ? definition.node.init : null;
    return init && (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')
      ? init
      : null;
  }
  return null;
}

function containsAwait(node, visitorKeys) {
  if (!node || typeof node.type !== 'string') return false;
  if (node.type === 'AwaitExpression') return true;
  return (visitorKeys[node.type] ?? []).some((key) => {
    const child = node[key];
    return Array.isArray(child)
      ? child.some((item) => containsAwait(item, visitorKeys))
      : containsAwait(child, visitorKeys);
  });
}

const DIALOG_ROOTS = new Set(['Dialog', 'AlertDialog']);

/**
 * A dialog that waits for its server answer passes `pending` to its root:
 * `Dialog` and `AlertDialog` then refuse Escape, an outside click, the X
 * button and Cancel until the result lands, so a failure cannot hit a closed
 * dialog (werkflow-design skill: Dialog close and success). Hand-written
 * `onOpenChange` guards left the X enabled while the request ran (the evidence,
 * work-template, lifecycle and personnel dialogs, 2026-10-04). The rule
 * reports a root without `pending` whose `onOpenChange` reads a pending flag,
 * whose controls are disabled by a write's pending flag, or whose confirm
 * action awaits.
 */
const dialogPendingWhileWaitingRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      guard:
        '<{{name}}> guards `onOpenChange` on `{{flag}}` by hand, which leaves the close button enabled. Pass `pending={…}` to the root and drop the guard (werkflow-design skill: Dialog close and success).',
      waits:
        '<{{name}}> waits for a request (`{{flag}}`) but has no `pending` prop, so Escape, an outside click and the close button can close it before the answer lands. Pass `pending={…}` bound to the running request (werkflow-design skill: Dialog close and success).',
    },
  },
  create(context) {
    const { visitorKeys } = context.sourceCode;
    function pendingNameIn(node) {
      return identifierNames(node, visitorKeys).find(isWritePendingName) ?? null;
    }
    // The first write flag or awaiting confirm inside the dialog, without nested dialogs.
    function waitingSignal(element, resolve) {
      let found = null;
      const visit = (node) => {
        if (found || !node || typeof node.type !== 'string') return;
        const elementName = jsxElementName(node) ?? '';
        // A nested dialog answers for itself; the trigger opens the dialog and may spin for a
        // request that runs after a confirmation closed it at once.
        if (node !== element && (DIALOG_ROOTS.has(elementName) || elementName.endsWith('Trigger'))) return;
        if (node.type === 'JSXOpeningElement') {
          for (const disabled of disablingExpressions(node)) {
            const flag = referencedFlagNames(disabled.value.expression, resolve).find(isWritePendingName);
            if (flag && !found) found = flag;
          }
          const name = node.name.type === 'JSXIdentifier' ? node.name.name : null;
          const onClick = jsxAttribute(node, 'onClick');
          if (!found && name === 'AlertDialogAction' && onClick?.value?.type === 'JSXExpressionContainer') {
            const handler = localFunction(onClick.value.expression, context.sourceCode.getScope(node));
            if (handler && (handler.async || containsAwait(handler.body, visitorKeys)))
              found = 'await in AlertDialogAction';
          }
        }
        for (const key of visitorKeys[node.type] ?? []) {
          const child = node[key];
          if (Array.isArray(child)) child.forEach(visit);
          else visit(child);
        }
      };
      visit(element);
      return found;
    }
    return {
      JSXElement(node) {
        const name = jsxElementName(node);
        if (!DIALOG_ROOTS.has(name ?? '') || node.openingElement.name.type !== 'JSXIdentifier') return;
        const opening = node.openingElement;
        if (jsxAttribute(opening, 'pending')) return;
        if (opening.attributes.some((attribute) => attribute.type === 'JSXSpreadAttribute')) return;
        const onOpenChange = jsxAttribute(opening, 'onOpenChange');
        if (onOpenChange?.value?.type === 'JSXExpressionContainer') {
          const handler = localFunction(onOpenChange.value.expression, context.sourceCode.getScope(opening));
          const flag = handler ? pendingNameIn(handler.body) : null;
          if (flag) {
            context.report({ node: opening, messageId: 'guard', data: { name, flag } });
            return;
          }
        }
        const flag = waitingSignal(node, conditionResolver(context));
        if (flag) context.report({ node: opening, messageId: 'waits', data: { name, flag } });
      },
    };
  },
};

const EFFECT_HOOKS = new Set(['useEffect', 'useLayoutEffect']);
// Globals a derivation may read without touching an external system.
const PURE_GLOBALS = new Set([
  'undefined',
  'Math',
  'Number',
  'String',
  'Boolean',
  'Array',
  'Object',
  'JSON',
  'Set',
  'Map',
  'NaN',
  'Infinity',
  'Date',
]);

function calledHookName(callee) {
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier')
    return callee.property.name;
  return null;
}

function findScopeVariable(scope, name) {
  for (let current = scope; current; current = current.upper) {
    const variable = current.set.get(name);
    if (variable) return variable;
  }
  return null;
}

function hookCallDefinition(variable, hook) {
  const [definition] = variable?.defs ?? [];
  if (definition?.type !== 'Variable') return null;
  const { init } = definition.node;
  return init?.type === 'CallExpression' && calledHookName(init.callee) === hook ? definition.node : null;
}

// `const [value, setValue] = useState(…)`: the variable is the setter.
function isStateSetter(variable) {
  const declarator = hookCallDefinition(variable, 'useState');
  return (
    declarator?.id.type === 'ArrayPattern' &&
    declarator.id.elements[1]?.type === 'Identifier' &&
    declarator.id.elements[1].name === variable.name
  );
}

function rangeWithin(outer, inner) {
  return inner.range[0] >= outer.range[0] && inner.range[1] <= outer.range[1];
}

function isPropertyName(node) {
  const parent = node.parent;
  if (parent?.type === 'MemberExpression') return parent.property === node && !parent.computed;
  if (parent?.type === 'Property') return parent.key === node && !parent.computed && !parent.shorthand;
  return false;
}

function isCurrentRead(node) {
  return (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.property.type === 'Identifier' &&
    node.property.name === 'current'
  );
}

// `Date.now()` and `new Date()`: the wall clock, read during the effect.
function isClockRead(node) {
  if (node.type === 'NewExpression')
    return node.callee.type === 'Identifier' && node.callee.name === 'Date' && node.arguments.length === 0;
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'Date' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'now'
  );
}

// `const ref = useRef(value)` whose `.current` is only read or given `value`
// again: the latest-callback ref, a mirror of one render value.
function isMirrorRef(variable) {
  const declarator = hookCallDefinition(variable, 'useRef');
  if (!declarator || declarator.init.arguments.length !== 1) return false;
  const [initial] = declarator.init.arguments;
  if (initial.type !== 'Identifier') return false;
  return variable.references.every((reference) => {
    if (reference.init) return true;
    const member = reference.identifier.parent;
    if (member?.type !== 'MemberExpression' || member.object !== reference.identifier) return false;
    if (!isCurrentRead(member)) return false;
    const use = member.parent;
    if (use?.type === 'UpdateExpression') return false;
    if (use?.type === 'UnaryExpression' && use.operator === 'delete') return false;
    if (use?.type !== 'AssignmentExpression' || use.left !== member) return true;
    return use.operator === '=' && use.right.type === 'Identifier' && use.right.name === initial.name;
  });
}

/**
 * An effect that only copies props or state into state (`useEffect(() =>
 * setLiveJob(job), [job])`) renders twice for every change, and inside a
 * hydrated Suspense boundary its update can starve behind a route transition
 * while React rebases every later update into a new value: an effect keyed on
 * that value then commits forever (the render loop that kept the processor
 * busy, `tests/ui-contracts/hydration-settle.spec.ts`).
 * `react-hooks/set-state-in-effect` misses exactly this shape: the compiler's
 * derived-computation check matches it first and throws, and the plugin drops
 * that finding because `react-hooks/no-deriving-state-in-effects` is off; the
 * throw also skips every other compiler check of that component. The compiler
 * also skips a whole component that suppresses a `react-hooks` rule. Derive the
 * value during render, or adopt a changed prop during render with a tracked
 * previous value. Setter calls behind `if` guards count, and so do local
 * `const` declarations that feed them and updater functions
 * (`setX((current) => f(current, job))`); a constant reset is left to
 * `set-state-in-effect`.
 *
 * Refs: a ref whose `.current` only ever receives the value it was created
 * with (`const getIdRef = useRef(getId)`, `getIdRef.current = getId`) mirrors
 * a render value, the latest-callback pattern, so reading it is reading props.
 * Any other ref (a DOM node, a timer, a value an event or a fetch wrote, a ref
 * handed to JSX or a function) holds external state and makes the effect real
 * synchronisation.
 *
 * The clock: an effect that seeds state from `Date.now()` or `new Date()`
 * shows a false value in the first frame. Seed in render with a lazy
 * `useState` initializer, or read `useMountedWallClockTick`, and tick in an
 * effect; a timer callback that sets the clock is external synchronisation and
 * passes.
 *
 * `exceptions` names an effect that cannot change yet by its file and its
 * setters, with the reason. The list only shrinks: an entry whose effect no
 * longer reports is itself reported as stale.
 */
const noDerivedStateEffectRule = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          exceptions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['file', 'setters', 'reason'],
              properties: {
                file: { type: 'string', minLength: 1 },
                setters: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
                reason: { type: 'string', minLength: 20 },
              },
            },
          },
        },
      },
    ],
    messages: {
      staleException:
        'The no-derived-state-effect exception for {{setters}} in this file no longer matches an effect: remove it from the rule options in eslint.config.mjs.',
      derived:
        'This effect only copies props or state into state ({{setters}}). Derive the value during render, or adopt a changed prop during render with a tracked previous value (docs/technical/realtime-and-caching.md, Checklist): an effect update can starve under hydration scheduling and loop.',
      clockSeed:
        'This effect seeds state from the clock ({{setters}}), so the first frame shows a false value. Seed it in render (a lazy useState initializer, or useMountedWallClockTick from hooks/use-wall-clock-tick.ts) and tick in an effect.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const { visitorKeys } = sourceCode;
    const file = relative(REPOSITORY_ROOT, context.filename).replaceAll('\\', '/');
    const exceptions = (context.options[0]?.exceptions ?? [])
      .filter((exception) => exception.file === file)
      .map((exception) => ({ key: exception.setters.join(','), used: false }));
    // An excepted effect is matched by its setters; true when the report is excepted.
    function excepted(setterNames) {
      const exception = exceptions.find(({ key, used }) => !used && key === setterNames.join(','));
      if (exception) exception.used = true;
      return exception !== undefined;
    }
    // A value fed by the owner's props or state or by the clock: no external
    // ref, no external read, no async work. `local` holds the effect's own
    // declarations, whose initializers are judged on their own.
    function feedsFromRender(argument, owner, local) {
      const found = { pure: true, readsOwner: false, readsClock: false };
      const visit = (node) => {
        if (!found.pure || !node || typeof node.type !== 'string') return;
        const verdict = judgeNode(node, argument, owner, local);
        if (verdict === 'impure') found.pure = false;
        if (verdict === 'owner') found.readsOwner = true;
        if (verdict === 'clock') found.readsClock = true;
        if (verdict !== 'descend') return;
        for (const key of visitorKeys[node.type] ?? []) {
          const child = node[key];
          if (Array.isArray(child)) child.forEach(visit);
          else visit(child);
        }
      };
      visit(argument);
      return found;
    }
    // 'descend' visits the children; every other verdict ends the branch.
    function judgeNode(node, argument, owner, local) {
      if (node.type === 'AwaitExpression' || node.type === 'YieldExpression') return 'impure';
      if (isClockRead(node)) return 'clock';
      if (node.type === 'NewExpression') {
        const constructs = node.callee.type === 'Identifier' ? node.callee.name : '';
        return PURE_GLOBALS.has(constructs) && isGlobalName(node.callee) ? 'descend' : 'impure';
      }
      if (isCurrentRead(node)) {
        const variable =
          node.object.type === 'Identifier'
            ? findScopeVariable(sourceCode.getScope(node), node.object.name)
            : null;
        return variable && isMirrorRef(variable) ? 'owner' : 'impure';
      }
      if (node.type !== 'Identifier' || isPropertyName(node)) return 'descend';
      const variable = findScopeVariable(sourceCode.getScope(node), node.name);
      if (!variable || variable.defs.length === 0) return PURE_GLOBALS.has(node.name) ? 'end' : 'impure';
      if (hookCallDefinition(variable, 'useRef')) return 'impure';
      const declaration = variable.defs[0].node;
      if (rangeWithin(argument, declaration) || rangeWithin(local, declaration)) return 'end';
      return rangeWithin(owner, declaration) ? 'owner' : 'end';
    }
    function isGlobalName(identifier) {
      const variable = findScopeVariable(sourceCode.getScope(identifier), identifier.name);
      return !variable || variable.defs.length === 0;
    }
    return {
      CallExpression(node) {
        if (!EFFECT_HOOKS.has(calledHookName(node.callee) ?? '')) return;
        const [effect] = node.arguments;
        if (!effect || effect.async) return;
        if (effect.type !== 'ArrowFunctionExpression' && effect.type !== 'FunctionExpression') return;
        const owner = sourceCode
          .getAncestors(node)
          .reverse()
          .find((ancestor) =>
            ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(ancestor.type),
          );
        if (!owner) return;
        const calls = [];
        const values = [];
        // Setter calls, optionally behind `if` guards, early returns and local
        // declarations that feed them; anything else is real work.
        const collect = (statement) => {
          if (!statement) return true;
          if (statement.type === 'BlockStatement') return statement.body.every(collect);
          if (statement.type === 'ReturnStatement') return statement.argument === null;
          if (statement.type === 'IfStatement') {
            values.push(statement.test);
            return collect(statement.consequent) && collect(statement.alternate);
          }
          if (statement.type === 'VariableDeclaration') {
            values.push(...statement.declarations.map((declarator) => declarator.init));
            return statement.declarations.every((declarator) => declarator.init);
          }
          const expression = statement.type === 'ExpressionStatement' ? statement.expression : statement;
          if (expression.type !== 'CallExpression' || expression.callee.type !== 'Identifier') return false;
          if (expression.arguments.length !== 1) return false;
          if (!isStateSetter(findScopeVariable(sourceCode.getScope(expression), expression.callee.name)))
            return false;
          calls.push(expression);
          values.push(expression.arguments[0]);
          return true;
        };
        if (!collect(effect.body) || calls.length === 0) return;
        const reads = values.map((value) => feedsFromRender(value, owner, effect));
        if (reads.some((read) => !read.pure)) return;
        const messageId = reads.some((read) => read.readsClock) ? 'clockSeed' : 'derived';
        if (messageId === 'derived' && !reads.some((read) => read.readsOwner)) return;
        const setterNames = calls.map((call) => call.callee.name);
        if (excepted(setterNames)) return;
        const setters = setterNames.map((name) => `\`${name}\``).join(', ');
        context.report({ node, messageId, data: { setters } });
      },
      'Program:exit'(program) {
        for (const { key, used } of exceptions) {
          if (!used) context.report({ node: program, messageId: 'staleException', data: { setters: key } });
        }
      },
    };
  },
};

/**
 * A destructive confirmation (werkflow-design, "Destructive confirmations")
 * holds AlertDialogCancel and AlertDialogAction in its footer and no form:
 * a plain footer button skips the pending guard of the primitives and does
 * not close the confirmation, and a nested form lets Enter submit the
 * destructive step. A button inside AlertDialogAction or AlertDialogCancel
 * (`asChild`) is theirs and passes. Known blind spot: a child component that
 * renders a button inside the footer is not followed.
 */
const ALERT_FOOTER_OWNERS = new Set(['AlertDialogFooter', 'AlertDialogAction', 'AlertDialogCancel']);
const RAW_ACTIONS = new Set(['Button', 'PlainButton', 'button']);

const alertDialogFooterActionsRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      rawFooterAction:
        'An AlertDialog footer holds AlertDialogCancel and AlertDialogAction only (werkflow-design: Destructive confirmations); wrap <{{name}}> in one of them with asChild or use them directly.',
      formInConfirmation:
        'An AlertDialog holds no form: Enter must not submit a destructive step (werkflow-design: Destructive confirmations).',
    },
  },
  create(context) {
    return {
      JSXElement(node) {
        const name = jsxElementName(node);
        if (RAW_ACTIONS.has(name)) {
          for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
            const ancestorName = jsxElementName(ancestor);
            if (!ancestorName || !ALERT_FOOTER_OWNERS.has(ancestorName)) continue;
            if (ancestorName === 'AlertDialogFooter')
              context.report({ node, messageId: 'rawFooterAction', data: { name } });
            return;
          }
        }
        if (name === 'form') {
          for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
            const ancestorName = jsxElementName(ancestor);
            if (ancestorName === 'DialogContent' || ancestorName === 'SheetContent') return;
            if (ancestorName === 'AlertDialogContent') {
              context.report({ node, messageId: 'formInConfirmation' });
              return;
            }
          }
        }
      },
    };
  },
};

/**
 * A confirmation's action closes its AlertDialog on click unless the handler
 * calls `event.preventDefault()`. A confirm that starts a request must stay
 * open while it runs and show its failure in the footer, or the failure lands
 * in a closed dialog: the school-day cancellation, the unsent-time deletion
 * and the unsent-work discard each did (class (a) of
 * werk-flow/werkflow-planning#432). The rule passes a handler that only calls
 * local `useState` setters (`setTarget(null)`: the dialog closes on purpose)
 * and a handler that calls `preventDefault()` on an action with `pending` in a
 * footer with `error`. Any other handler, a passed-in one included, goes
 * through `ConfirmActionDialog` (components/shared/confirm-action-dialog.tsx),
 * which holds all three.
 */
function isPreventDefaultOn(node, event) {
  return (
    node?.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === event.name &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'preventDefault'
  );
}

// The primitive closes right after the click handler returns or reaches its first `await`, so only a
// top-level statement before that counts: never one in a branch, after an await or in a nested function.
function preventsDefaultFirst(handler, visitorKeys) {
  const [event] = handler.params;
  if (event?.type !== 'Identifier') return false;
  if (handler.body.type !== 'BlockStatement') return isPreventDefaultOn(handler.body, event);
  for (const statement of handler.body.body) {
    if (statement.type === 'ExpressionStatement' && isPreventDefaultOn(statement.expression, event))
      return true;
    if (containsAwait(statement, visitorKeys)) return false;
  }
  return false;
}

// Only local `useState` setters, behind guards and in short-circuits: the click closes the dialog and
// starts nothing. A request function named `set…` is no setter.
function onlySetsState(handler, sourceCode) {
  if (handler.async) return false;
  const { visitorKeys } = sourceCode;
  let pure = true;
  const visit = (node) => {
    if (!pure || !node || typeof node.type !== 'string') return;
    if (['AwaitExpression', 'NewExpression', 'TaggedTemplateExpression'].includes(node.type)) pure = false;
    if (node.type === 'UnaryExpression' && node.operator === 'void') pure = false;
    if (node.type === 'CallExpression') {
      if (
        node.callee.type !== 'Identifier' ||
        !isStateSetter(findScopeVariable(sourceCode.getScope(node), node.callee.name))
      ) {
        pure = false;
        return;
      }
    }
    for (const key of visitorKeys[node.type] ?? []) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  };
  visit(handler.body);
  return pure;
}

// `return Promise.resolve(null)` as a confirm's last statement: it answers success before any work it
// started has answered, so ConfirmActionDialog closes over a request that may still fail.
function answersSuccessAtOnce(handler) {
  if (handler?.type !== 'ArrowFunctionExpression' && handler?.type !== 'FunctionExpression') return false;
  if (handler.body.type !== 'BlockStatement') return false;
  const last = handler.body.body.at(-1);
  const value = last?.type === 'ReturnStatement' ? last.argument : null;
  return (
    value?.type === 'CallExpression' &&
    value.callee.type === 'MemberExpression' &&
    value.callee.object.type === 'Identifier' &&
    value.callee.object.name === 'Promise' &&
    value.callee.property.type === 'Identifier' &&
    value.callee.property.name === 'resolve' &&
    value.arguments[0]?.type === 'Literal' &&
    value.arguments[0].value === null
  );
}

const confirmActionStaysOpenRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      closes:
        'This AlertDialogAction closes its confirmation on click while its handler starts work, so a failure lands in a closed dialog. Use ConfirmActionDialog from components/shared/confirm-action-dialog (werkflow-design: Destructive confirmations).',
      noPending:
        'An AlertDialogAction that keeps its confirmation open binds `pending` to the running request, so the action shows it and cannot run twice. Prefer ConfirmActionDialog from components/shared/confirm-action-dialog.',
      noError:
        'A confirmation that stays open on failure shows that failure: pass `error` to its AlertDialogFooter. Prefer ConfirmActionDialog from components/shared/confirm-action-dialog.',

      answersAtOnce:
        "This onConfirm answers success before its work answers, so the confirmation closes over a request that may still fail. Return the request's outcome, or, when the surface underneath shows the pending step and its failure, pass `closesAtOnce` with an `onConfirm` that returns nothing (werkflow-design: Dialog close and success).",
    },
  },
  create(context) {
    const { sourceCode } = context;
    const checkConfirm = (name, value) => {
      if (name === 'onConfirm' && answersSuccessAtOnce(value))
        context.report({ node: value, messageId: 'answersAtOnce' });
    };
    return {
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier' && node.value?.type === 'JSXExpressionContainer')
          checkConfirm(node.name.name, node.value.expression);
      },
      Property(node) {
        if (node.key.type === 'Identifier' && !node.computed) checkConfirm(node.key.name, node.value);
      },
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'AlertDialogAction') return;
        const onClick = jsxAttribute(node, 'onClick');
        if (!onClick) return;
        const handler =
          onClick.value?.type === 'JSXExpressionContainer'
            ? localFunction(onClick.value.expression, sourceCode.getScope(node))
            : null;
        if (handler && onlySetsState(handler, sourceCode)) return;
        if (!handler || !preventsDefaultFirst(handler, sourceCode.visitorKeys)) {
          context.report({ node, messageId: 'closes' });
          return;
        }
        if (!jsxAttribute(node, 'pending')) context.report({ node, messageId: 'noPending' });
        let footer = node.parent.parent;
        while (footer && jsxElementName(footer) !== 'AlertDialogFooter') footer = footer.parent;
        if (footer && !jsxAttribute(footer.openingElement, 'error'))
          context.report({ node, messageId: 'noError' });
      },
    };
  },
};

/** The expression a type assertion or a non-null assertion wraps. */
function withoutTypeWrappers(node) {
  let current = node;
  while (
    current &&
    ['TSAsExpression', 'TSTypeAssertion', 'TSNonNullExpression', 'TSSatisfiesExpression'].includes(
      current.type,
    )
  )
    current = current.expression;
  return current;
}

/** The key a label lookup reads: `MAP[key]`, `MAP?.[key]` or `map.get(key)`; null for anything else. */
function lookupKey(node) {
  const lookup = node.type === 'ChainExpression' ? node.expression : node;
  if (lookup.type === 'MemberExpression' && lookup.computed) return lookup.property;
  if (
    lookup.type === 'CallExpression' &&
    lookup.callee.type === 'MemberExpression' &&
    !lookup.callee.computed &&
    lookup.callee.property.type === 'Identifier' &&
    lookup.callee.property.name === 'get' &&
    lookup.arguments.length === 1
  )
    return lookup.arguments[0];
  return null;
}

/**
 * "No database id or code reaches the screen" (werkflow-design, Checklist): a
 * label lookup that falls back to the key it looks up (`LABELS[code] ?? code`,
 * `LABELS[code as Kind] || code`, `labels.get(id) ?? id`) shows the raw code
 * the moment a new value appears. Nine such fallbacks showed period states,
 * finding kinds and event types as codes (UI audit 2026-10-15). The fallback
 * is neutral German such as „Änderung dokumentiert“, or none when the value is
 * typed by its union.
 */
const noRawCodeFallbackRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      rawCode:
        'A label lookup falls back to the code `{{code}}` it looks up, so a raw code reaches the screen. Type the map by its union, or fall back to neutral German such as „Änderung dokumentiert“ (werkflow-design skill: Checklist).',
    },
  },
  create(context) {
    const text = (node) => context.sourceCode.getText(withoutTypeWrappers(node));
    return {
      LogicalExpression(node) {
        if (node.operator !== '??' && node.operator !== '||') return;
        const key = lookupKey(withoutTypeWrappers(node.left));
        if (!key) return;
        const code = text(node.right);
        if (text(key) === code) context.report({ node, messageId: 'rawCode', data: { code } });
      },
    };
  },
};

// Composition examines possible class recipes. Other rules need their existing,
// narrower extraction, particularly when deciding whether an icon has a name.
function combineRecipes(left, right) {
  return left.flatMap((prefix) => right.map((suffix) => [...prefix, ...suffix]));
}

function compositionRecipes(expression, sourceCode, seen = new Set()) {
  const node = withoutTypeWrappers(expression);
  if (!node) return [[]];
  if (node.type === 'Identifier') {
    const binding = variableOf(node, sourceCode);
    if (!binding || seen.has(binding)) return [[]];
    const definition = binding.defs.find(
      (candidate) =>
        candidate.type === 'Variable' &&
        candidate.parent.kind === 'const' &&
        candidate.node.id.type === 'Identifier',
    );
    return definition?.node.init
      ? compositionRecipes(definition.node.init, sourceCode, new Set([...seen, binding]))
      : [[]];
  }
  if (node.type === 'ConditionalExpression')
    return [
      ...compositionRecipes(node.consequent, sourceCode, seen),
      ...compositionRecipes(node.alternate, sourceCode, seen),
    ];
  if (node.type === 'LogicalExpression') {
    const right = compositionRecipes(node.right, sourceCode, seen);
    return node.operator === '&&'
      ? [[], ...right]
      : [...compositionRecipes(node.left, sourceCode, seen), ...right];
  }
  if (node.type === 'CallExpression' || node.type === 'ArrayExpression') {
    const parts = node.type === 'CallExpression' ? node.arguments : node.elements;
    return parts.reduce(
      (recipes, part) => combineRecipes(recipes, compositionRecipes(part, sourceCode, seen)),
      [[]],
    );
  }
  if (node.type === 'BinaryExpression' && node.operator === '+')
    return combineRecipes(
      compositionRecipes(node.left, sourceCode, seen),
      compositionRecipes(node.right, sourceCode, seen),
    );
  if (node.type === 'TemplateLiteral')
    return node.expressions.reduce(
      (recipes, part) => combineRecipes(recipes, compositionRecipes(part, sourceCode, seen)),
      [node.quasis.map((quasi) => quasi.value.raw)],
    );
  if (node.type === 'ObjectExpression')
    return [
      node.properties.flatMap((property) => {
        if (property.type !== 'Property') return [];
        if (!property.computed && property.key.type === 'Identifier') return [property.key.name];
        return collectStringLiterals(property.key);
      }),
    ];
  return [collectStringLiterals(node)];
}

function classRecipes(node, sourceCode) {
  const value = jsxAttribute(node.openingElement, 'className')?.value;
  const expression = value?.type === 'JSXExpressionContainer' ? value.expression : value;
  return compositionRecipes(expression, sourceCode).map((parts) =>
    parts.join(' ').split(/\s+/).filter(Boolean),
  );
}

function compositionTokens(node, sourceCode) {
  return classRecipes(node, sourceCode).flat();
}

const BORDER_WIDTH = /^border(?:-[1-9]\d*)?$/;
const PADDING = /^p[xytrblse]?-(?!0$)/;
const HEADING_STYLE =
  /^(?:text-(?:2xs|xs|action|sm|base|lg|xl|[2-9]xl|\[[^\]]+\])(?:\/[^\s]+)?|font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[[^\]]+\]))$/;
function utilityOf(token) {
  return (token.match(/(?:[^:[\]()]|\[[^\]]*\]|\([^)]*\))+$/)?.[0] ?? token).replace(/^!|!$/g, '');
}
function hasRadius(token) {
  return /^rounded(?:-|$)/.test(token) && !/(?:^|-)(?:none|0)$/.test(token);
}
function compositionFingerprint(kind, node, sourceCode) {
  if (kind === 'nestedCards') return 'Card';
  const relevant = compositionTokens(node, sourceCode).filter((token) => {
    const utility = utilityOf(token);
    return kind === 'headings'
      ? HEADING_STYLE.test(utility)
      : BORDER_WIDTH.test(utility) || hasRadius(utility) || PADDING.test(utility);
  });
  return [...new Set(relevant)].sort().join(' ');
}

// Keep each legacy occurrence addressable when unrelated lines move. Identical
// recipes have separate ordinals, so copying an allowed box still fails.
function compositionRule(
  kind,
  message,
  matches,
  { baseline = compositionBaseline, fingerprint = compositionFingerprint, visitor = 'JSXElement' } = {},
) {
  return {
    meta: {
      type: 'problem',
      schema: [
        { type: 'object', properties: { baseline: { type: 'boolean' } }, additionalProperties: false },
      ],
      messages: { composition: message + ' [{{key}}]' },
    },
    create(context) {
      const file = relative(REPOSITORY_ROOT, context.filename).replaceAll('\\', '/');
      const occurrences = new Map();
      return {
        [visitor](node) {
          if (!matches(node, context, file)) return;
          for (const recipe of [fingerprint(kind, node, context.sourceCode)].flat()) {
            const hash = createHash('sha256').update(recipe).digest('hex').slice(0, 16);
            const occurrence = (occurrences.get(hash) ?? 0) + 1;
            occurrences.set(hash, occurrence);
            const key = `${file}:${hash}:${occurrence}`;
            if (context.options[0]?.baseline !== false && baseline[kind].includes(key)) continue;
            context.report({ node: node.openingElement ?? node, messageId: 'composition', data: { key } });
          }
        },
      };
    },
  };
}

const noHandBuiltBoxRule = compositionRule(
  'boxes',
  'Use Card for a separate object, or space, headings and dividers for sections. Do not hand-build a bordered box.',
  (node, context, file) => {
    if (/^components\/(ui|shared)\//.test(file)) return false;
    if (
      ![
        'div',
        'section',
        'article',
        'aside',
        'form',
        'fieldset',
        'li',
        'ul',
        'ol',
        'header',
        'footer',
        'main',
        'nav',
        'dl',
        'dd',
        'dt',
      ].includes(jsxElementName(node))
    )
      return false;
    return classRecipes(node, context.sourceCode).some((recipe) => {
      const tokens = recipe.map(utilityOf);
      return (
        tokens.some((token) => BORDER_WIDTH.test(token)) &&
        tokens.some(hasRadius) &&
        tokens.some((token) => PADDING.test(token))
      );
    });
  },
);

const HEADING_HOMES = new Set([
  'components/shared/page-header.tsx',
  'components/shared/subpage-header.tsx',
  'components/shared/section-title.tsx',
  'components/shared/standalone-screen.tsx',
]);
const noRawHeadingClassesRule = compositionRule(
  'headings',
  'Use PageHeader, SubpageHeader or SectionTitle. Heading size and weight belong to the heading component.',
  (node, context, file) => {
    if (HEADING_HOMES.has(file)) return false;
    const headingLike = classRecipes(node, context.sourceCode).some((recipe) =>
      recipe.join(' ').includes('font-semibold uppercase tracking-wide text-muted-foreground'),
    );
    const role = node.openingElement.attributes.some(
      (attribute) =>
        attribute.type === 'JSXAttribute' &&
        attribute.name.name === 'role' &&
        attribute.value?.type === 'Literal' &&
        attribute.value.value === 'heading',
    );
    if (
      !/^h[1-4]$/.test(jsxElementName(node) ?? '') &&
      !role &&
      !headingLike &&
      ![
        'SectionTitle',
        'PageHeader',
        'SubpageHeader',
        'CardTitle',
        'DialogTitle',
        'AlertDialogTitle',
      ].includes(jsxElementName(node))
    )
      return false;
    return compositionTokens(node, context.sourceCode).some((token) => HEADING_STYLE.test(utilityOf(token)));
  },
);

function isCardElement(node, sourceCode) {
  if (jsxElementName(node) === 'Card') return true;
  if (node?.type !== 'JSXElement' || node.openingElement.name.type !== 'JSXIdentifier') return false;
  const variable = variableOf(node.openingElement.name, sourceCode);
  return (
    variable?.defs.some(
      (definition) =>
        definition.type === 'ImportBinding' &&
        definition.node.type === 'ImportSpecifier' &&
        definition.node.imported.name === 'Card' &&
        /(?:^|\/)ui\/card$/.test(definition.parent.source.value),
    ) ?? false
  );
}

const noNestedCardRule = compositionRule(
  'nestedCards',
  'Do not put a Card inside another Card. Separate sections with space, headings and dividers.',
  (node, context) => {
    if (!isCardElement(node, context.sourceCode)) return false;
    let parent = node.parent;
    while (parent) {
      if (isCardElement(parent, context.sourceCode)) return true;
      parent = parent.parent;
    }
    return false;
  },
);

const PILL_TYPE = /^text-(?:2xs|xs|action|sm)(?:\/[^ ]+)?$/;
const PILL_PADDING = /^p[xse]?-(?!0$)/;
const noHandBuiltStatusPillRule = compositionRule(
  'pills',
  'Render a status with StatusPill and another short label with Badge; do not hand-build a pill.',
  (node, context, file) => {
    if (file.startsWith('components/ui/')) return false;
    const tag = node.openingElement.name;
    const nextLink =
      tag.type === 'JSXIdentifier' &&
      variableOf(tag, context.sourceCode)?.defs.some(
        (definition) => definition.type === 'ImportBinding' && definition.parent.source.value === 'next/link',
      );
    if (
      !nextLink &&
      !['span', 'div', 'p', 'small', 'strong', 'label', 'a', 'li', 'Link'].includes(jsxElementName(node))
    )
      return false;
    return classRecipes(node, context.sourceCode).some((recipe) => {
      const utilities = recipe.map(utilityOf);
      return (
        utilities.includes('rounded-full') &&
        utilities.some((value) => PILL_PADDING.test(value)) &&
        utilities.some((value) => PILL_TYPE.test(value))
      );
    });
  },
  {
    baseline: statusStyleBaseline,
    fingerprint: (_kind, node, sourceCode) =>
      [
        ...new Set(
          compositionTokens(node, sourceCode).filter((token) => {
            const utility = utilityOf(token);
            return utility === 'rounded-full' || PILL_PADDING.test(utility) || PILL_TYPE.test(utility);
          }),
        ),
      ]
        .sort()
        .join(' '),
  },
);

// Utility values with a layout, typography, image or stroke-width meaning.
// Everything else in these color-capable families must come from theme tokens.
const NON_COLOR_VALUES = {
  bg: /^(?:none|auto|fixed|local|scroll|cover|contain|repeat(?:-.+)?|no-repeat|(?:top|bottom|center|left|right)(?:-(?:top|bottom|center|left|right))?|(?:clip|origin|blend|linear|radial|conic|gradient|position|size|image|opacity)-.+)$/,
  text: /^(?:xs|sm|base|lg|xl|[2-9]xl|left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)(?:\/[^ ]+)?$/,
  border:
    /^(?:[xytrblse](?:-\d+)?|solid|dashed|dotted|double|hidden|none|collapse|separate|spacing-.+|opacity-.+)$/,
  divide: /^(?:[xy](?:-.+)?|solid|dashed|dotted|double|none|reverse|opacity-.+)$/,
  ring: /^(?:inset|opacity-.+)$/,
  outline: /^(?:none|hidden|solid|dashed|dotted|double|offset-.+)$/,
  decoration: /^(?:auto|solid|double|dotted|dashed|wavy|from-font)$/,
  shadow: /^(?:none|inner|float|pop)$/,
  'inset-shadow': /^(?:none|xs|sm|md|lg|xl|[2-9]xl)$/,
  'drop-shadow': /^(?:none|xs|sm|md|lg|xl|[2-9]xl)$/,
  'text-shadow': /^(?:none|xs|sm|md|lg|xl|[2-9]xl)$/,
};
/** @internal The status-map check shares the lint utility grammar. */
export function isColorUtility(token) {
  const utility = utilityOf(token);
  if (
    /^\[(?:color|background(?:-color)?|(?:border(?:-[a-z]+)*|outline|text-decoration|column-rule|caret|accent)-color|fill|stroke|stop-color|flood-color|lighting-color):/.test(
      utility,
    )
  )
    return true;
  const match =
    /^(bg|text-shadow|text|border|divide|ring-offset|inset-ring|ring|outline|decoration|fill|stroke|caret|accent|from|via|to|inset-shadow|drop-shadow|shadow)-(.+)$/.exec(
      utility,
    );
  if (!match) return false;
  const [, family, value] = match;
  if (/^\d+(?:\.\d+)?(?:%|px)?$/.test(value) || NON_COLOR_VALUES[family]?.test(value)) return false;
  if (family === 'text' && /^(?:shadow|decoration|opacity)-/.test(value)) return false;
  if (value.startsWith('(')) return !/^\((?:length|position|size|image):/.test(value);
  if (value.startsWith('['))
    return !/^\[(?:(?:length|position|size|image):|url\(|(?:linear|radial|conic)-gradient\(|[0-9.-]+(?:px|rem|em|%|_)|(?:calc|min|max|clamp)\()/.test(
      value,
    );
  return true;
}
function darkColorTokens(node) {
  return [
    ...new Set(
      collectStringLiterals(node)
        .flatMap((part) => part.split(/\s+/))
        .filter((token) => /(?:^|:)dark:/.test(token.replace(/^!/, '')) && isColorUtility(token)),
    ),
  ];
}
const noDarkColorClassesRule = compositionRule(
  'darkColors',
  'Let theme tokens choose the color. Remove dark: color classes.',
  () => true,
  {
    baseline: statusStyleBaseline,
    visitor: 'Literal, TemplateLiteral',
    fingerprint: (_kind, node) => darkColorTokens(node),
  },
);

// Pointer focus on a field can also match :focus-visible. The registry owns
// its quiet border and the keyboard indicators of controls and surfaces.
const noPointerFocusRingRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      pointerFocus:
        'Focus belongs to the UI primitive: use its field, control or surface focus appearance. Pointer focus must not paint an accent ring (werkflow-design: Shape and type).',
    },
  },
  create(context) {
    function check(node, value) {
      const pointerFocus = /(?:^|:)(?:(?:has|group|peer)-)?focus(?:-within)?(?:\/[^:]+)?(?:$|:)/;
      const pointerSelector = /:focus(?!-visible)(?:-within)?(?:[^a-z-]|$)/;
      const paintsIndicator =
        /^(.*):!?(?:(?:ring|outline)(?:-|$)|border-(?:primary|ring|brand-orange)(?:-|\/|$))/;
      if (
        value.split(/\s+/).some((token) => {
          const variants = paintsIndicator.exec(token)?.[1];
          return variants !== undefined && (pointerFocus.test(variants) || pointerSelector.test(variants));
        })
      )
        context.report({ node, messageId: 'pointerFocus' });
    }
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

// Hover and selection each have a token, so a theme can move one without the
// other (globals.css, "One token per meaning"). A style under the pointer, the
// keyboard or an open menu takes `hover`; what is selected takes `accent`. A
// selected element that keeps its fill under the pointer names both states
// (`aria-selected:hover:bg-accent`).
const STATE_COLOR = /^[a-z-]+-(accent|hover)(?:-foreground|-ghost)?(?:\/.+)?$/;
const SELECTED_VARIANT =
  /(?:aria-\[?(?:selected|current|checked|pressed)|data-\[?(?:selected|current|range-)|state=(?:active|checked|on|selected)\b)/;
const POINTED_VARIANT =
  /(?:hover|focus|highlighted|expanded|data-\[?pressed|state=open|(?:^|[:&])(?:(?:group|peer)-)?active(?=$|[:/\]]))/;
/** Whether a variant names the state; `not-aria-selected` and `data-[selected=false]` name its absence. */
const namesState = (variants, state) =>
  variants
    .replace(/:not\([^)]*\)/g, '')
    .split(/:(?![^[]*\])/)
    .some((variant) => !/^(?:(?:group|peer)-)?not-|=['"]?false/.test(variant) && state.test(variant));
const hoverApartFromSelectedRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      hoverUsesSelected:
        '`{{token}}` paints a hover with the selected token. Use `hover` (`hover:bg-hover`, `hover:text-hover-foreground`); `accent` marks what is selected.',
      selectedUsesHover:
        '`{{token}}` paints a state that is not a hover with the hover token. Use `accent` for what is selected; `hover` needs a hover, focus, highlighted or open variant.',
    },
  },
  create(context) {
    function check(node, value) {
      for (const token of value.split(/\s+/)) {
        const role = STATE_COLOR.exec(utilityOf(token))?.[1];
        if (!role) continue;
        const variants = token.slice(0, token.lastIndexOf(':') + 1);
        const hovers = namesState(variants, POINTED_VARIANT) && !namesState(variants, SELECTED_VARIANT);
        if (role === 'accent' && hovers)
          context.report({ node, messageId: 'hoverUsesSelected', data: { token } });
        if (role === 'hover' && !hovers)
          context.report({ node, messageId: 'selectedUsesHover', data: { token } });
      }
    }
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

// Rule 1 of the drift guard (docs/technical/drift-guard.md): a converted screen file composes the
// pattern parts only. It imports no page frame, Tabs or Card, renders no heading of its own, and
// sets no layout, spacing or size by class or style. A class it cannot read, such as an imported
// recipe, counts too, so none passes unread. Each finding is keyed like the composition rules;
// pattern-parts-ratchet.json holds the reviewed ones and only shrinks.
// ESLint runs in Node, which cannot load lib/testing/drift/converted.ts; drift-screens.test.ts holds both equal.
const CONVERTED_PAGES = resolve(REPOSITORY_ROOT, 'lib/testing/drift/converted');
export const CONVERTED_FILES = new Set([
  ...Object.values(convertedScreens).flat(),
  ...readdirSync(CONVERTED_PAGES)
    .filter((page) => page.endsWith('.json'))
    .flatMap((page) => JSON.parse(readFileSync(resolve(CONVERTED_PAGES, page), 'utf8')).files),
]);
/**
 * The page frame, Tabs and Card, by import specifier, and what wraps the frame outside a pattern part.
 * lib/conventions/pattern-parts-lint.test.mjs also follows a converted file's imports to them.
 */
export const FRAME_IMPORT =
  /^@\/components\/(?:shared\/(?:page-header|page-shell|page-title|subpage-header|detail-page-header)|ui\/(?:tabs|card))(?:\/index)?(?:\.tsx?)?$/;
const PLACEMENT_UTILITY = new RegExp(
  `^-?(?:${[
    // Layout: display, flex and grid with their alignment, position, overflow and stacking.
    'flex',
    'inline-flex',
    'grid',
    'inline-grid',
    'block',
    'inline-block',
    'inline',
    'contents',
    'flow-root',
    'list-item',
    'table',
    'inline-table',
    'table-.+',
    'hidden',
    'container',
    'box-(?:border|content)',
    'aspect-.+',
    '(?:translate|scale)-.+',
    // An arbitrary property can set any of them.
    '\\[[^\\]]+\\]',
    'isolate',
    'static',
    'fixed',
    'absolute',
    'relative',
    'sticky',
    'grow',
    'shrink',
    'content-(?:normal|center|start|end|between|around|evenly|baseline|stretch)',
    '(?:flex|grid|items|justify|self|place|order|col|row|auto-cols|auto-rows|basis|grow|shrink|columns|float|clear|inset|top|right|bottom|left|start|end|z|overflow)-.+',
    // Spacing.
    '(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-.+',
    // Size.
    '(?:w|h|size|min-w|max-w|min-h|max-h)-.+',
  ].join('|')})$`,
);
/** The class joiners a converted file may call, by the module that exports them. */
const CLASS_JOINERS = new Map([
  ['cn', '@/lib/utils'],
  ['clsx', 'clsx'],
]);

/** Whether a callee is one of CLASS_JOINERS, imported from its own module. */
function isClassJoiner(callee, sourceCode) {
  if (callee.type !== 'Identifier') return false;
  const definition = variableOf(callee, sourceCode)?.defs[0];
  return (
    definition?.type === 'ImportBinding' &&
    definition.node.type === 'ImportSpecifier' &&
    definition.node.imported.type === 'Identifier' &&
    CLASS_JOINERS.get(definition.node.imported.name) === definition.parent.source.value
  );
}

/**
 * The class tokens an expression can produce, or null when some of them cannot be read here. A const
 * binding is followed only to a value no later statement can change: an array or object it holds
 * counts as unreadable, unless a class joiner, which returns a string, receives it in place.
 */
function readableClasses(expression, sourceCode, seen = new Set(), bound = false) {
  const node = withoutTypeWrappers(expression);
  if (!node) return [];
  if (node.type === 'Literal')
    return typeof node.value === 'string'
      ? [node.value]
      : node.value == null || node.value === false
        ? []
        : null;
  const all = (parts, inBinding = bound) => {
    const read = parts.map((part) => readableClasses(part, sourceCode, seen, inBinding));
    return read.some((part) => part === null) ? null : read.flat();
  };
  if (node.type === 'TemplateLiteral') {
    // An expression must stand apart: `p-${size}` or `${a}${b}` builds a token no part of it names.
    const text = (index) => node.quasis[index].value.cooked ?? node.quasis[index].value.raw;
    const last = node.expressions.length - 1;
    const apart = (index) =>
      (index === 0 ? /(?:^|\s)$/ : /\s$/).test(text(index)) &&
      (index === last ? /^(?:\s|$)/ : /^\s/).test(text(index + 1));
    if (!node.expressions.every((_, index) => apart(index))) return null;
    const inner = all(node.expressions);
    return inner && [...node.quasis.map((_, index) => text(index)), ...inner];
  }
  if (node.type === 'ConditionalExpression') return all([node.consequent, node.alternate]);
  if (node.type === 'LogicalExpression')
    return node.operator === '&&' ? all([node.right]) : all([node.left, node.right]);
  if (node.type === 'CallExpression')
    return isClassJoiner(node.callee, sourceCode) ? all(node.arguments, false) : null;
  if (node.type === 'ArrayExpression') return bound ? null : all(node.elements);
  if (node.type === 'ObjectExpression')
    return !bound && node.properties.every((property) => property.type === 'Property' && !property.computed)
      ? node.properties.map((property) =>
          property.key.type === 'Identifier' ? property.key.name : String(property.key.value),
        )
      : null;
  if (node.type === 'Identifier') {
    const binding = variableOf(node, sourceCode);
    const [definition, ...others] = binding?.defs ?? [];
    if (
      !binding ||
      seen.has(binding) ||
      others.length > 0 ||
      definition?.type !== 'Variable' ||
      definition.parent.kind !== 'const' ||
      definition.node.id.type !== 'Identifier' ||
      !definition.node.init
    )
      return null;
    return readableClasses(definition.node.init, sourceCode, new Set([...seen, binding]), true);
  }
  return null;
}

const patternPartsOnlyRule = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { baseline: { type: 'boolean' } }, additionalProperties: false }],
    messages: {
      part: 'A converted screen composes the pattern parts only (docs/technical/drift-guard.md, rule 1): it {{what}}. [{{key}}]',
    },
  },
  create(context) {
    const file = relative(REPOSITORY_ROOT, context.filename).replaceAll('\\', '/');
    if (!CONVERTED_FILES.has(file)) return {};
    const occurrences = new Map();
    const report = (node, what) => {
      const hash = createHash('sha256').update(what).digest('hex').slice(0, 16);
      const occurrence = (occurrences.get(hash) ?? 0) + 1;
      occurrences.set(hash, occurrence);
      const key = `${file}:${hash}:${occurrence}`;
      if (context.options[0]?.baseline === false || !patternPartsBaseline.includes(key))
        context.report({ node, messageId: 'part', data: { what, key } });
    };
    return {
      ImportDeclaration(node) {
        const source = String(node.source.value);
        const imported = source.startsWith('.') ? `@/${posix.join(posix.dirname(file), source)}` : source;
        if (FRAME_IMPORT.test(imported)) report(node, `imports ${imported}`);
      },
      JSXOpeningElement(node) {
        const name = node.name.type === 'JSXIdentifier' ? node.name.name : null;
        if (name && /^h[1-6]$/.test(name)) report(node, `renders <${name}>`);
        for (const attribute of node.attributes) {
          if (attribute.type === 'JSXSpreadAttribute') {
            report(
              attribute,
              `spreads ${context.sourceCode.getText(attribute.argument)}, whose classes it cannot read`,
            );
            continue;
          }
          const prop = attribute.name.type === 'JSXIdentifier' ? attribute.name.name : '';
          const value =
            attribute.value?.type === 'JSXExpressionContainer' ? attribute.value.expression : attribute.value;
          if (prop === 'style') report(attribute, 'sets a style');
          else if (prop === 'role') {
            // On a component, `role` may name something else, such as the member's role in the organization.
            const roles = value ? readableClasses(value, context.sourceCode) : [];
            if (roles === null && name && /^[a-z]/.test(name))
              report(attribute, `sets a role it cannot read: ${context.sourceCode.getText(value)}`);
            else if (roles?.join(' ').split(/\s+/).includes('heading'))
              report(attribute, 'renders a heading');
          } else if (/(?:^c|C)lassName$/.test(prop)) {
            const classes = value ? readableClasses(value, context.sourceCode) : [];
            if (classes === null) {
              report(attribute, `sets ${prop} it cannot read: ${context.sourceCode.getText(value)}`);
              continue;
            }
            const placed = classes
              .join(' ')
              .split(/\s+/)
              .filter((token) => token && PLACEMENT_UTILITY.test(utilityOf(token)));
            if (placed.length) report(attribute, `places by class: ${[...new Set(placed)].join(' ')}`);
          }
        }
      },
    };
  },
};

// Copy such as „1 Datei(en)“ leaves readers to supply the noun and verb.
const noPlaceholderPluralRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { plural: 'Use the singular or plural noun and verb for the actual count.' },
  },
  create(context) {
    function check(node) {
      const text = node.type === 'TemplateElement' ? node.value.cooked : node.value;
      if (typeof text === 'string' && /\p{L}\((?:e|n|en|er)\)/u.test(text)) {
        context.report({ node, messageId: 'plural' });
      }
    }
    return { JSXText: check, Literal: check, TemplateElement: check };
  },
};

export const uiRules = {
  rules: {
    'hover-apart-from-selected': hoverApartFromSelectedRule,
    'no-hand-built-status-pill': noHandBuiltStatusPillRule,
    'no-dark-color-classes': noDarkColorClassesRule,
    'no-pointer-focus-ring': noPointerFocusRingRule,
    'no-hand-built-box': noHandBuiltBoxRule,
    'no-raw-heading-classes': noRawHeadingClassesRule,
    'pattern-parts-only': patternPartsOnlyRule,
    'no-nested-card': noNestedCardRule,
    'no-placeholder-plural': noPlaceholderPluralRule,
    'no-raw-code-fallback': noRawCodeFallbackRule,
    'label-in-spaced-container': labelInSpacedContainerRule,
    'no-lucide-stroke-width': noLucideStrokeWidthRule,
    'submit-disabled-only-while-pending': submitDisabledOnlyWhilePendingRule,
    'action-disabled-only-while-pending': actionDisabledOnlyWhilePendingRule,
    'icon-button-needs-name': iconButtonNeedsNameRule,
    'button-size-owns-height': buttonSizeOwnsHeightRule,
    'table-numeric-column': tableNumericColumnRule,
    'typed-input-kind': typedInputKindRule,
    'no-raw-controls': noRawControlsRule,
    'no-block-in-paragraph': noBlockInParagraphRule,
    'empty-list-says-why': emptyListSaysWhyRule,
    'pending-reset-on-failure': pendingResetOnFailureRule,
    'save-answer-keeps-newer-edits': saveAnswerKeepsNewerEditsRule,
    'global-key-handler-respects-consumed': globalKeyHandlerRespectsConsumedRule,
    'dialog-pending-while-waiting': dialogPendingWhileWaitingRule,
    'no-derived-state-effect': noDerivedStateEffectRule,
    'alert-dialog-footer-actions': alertDialogFooterActionsRule,
    'confirm-action-stays-open': confirmActionStaysOpenRule,
  },
};
