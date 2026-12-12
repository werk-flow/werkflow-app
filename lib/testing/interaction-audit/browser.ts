import type { Locator } from '@playwright/test';
import { z } from '../../zod';

const targetSchema = z
  .object({
    path: z.string().min(1),
    small: z.boolean(),
    smallText: z.boolean(),
    hidden: z.boolean(),
    hoverReveal: z.boolean(),
    name: z.string(),
    owner: z.string().min(1),
  })
  .strict();
type InteractionTarget = z.infer<typeof targetSchema>;
const targetsSchema = z.array(targetSchema);
const ROOT_SLOT = 'werkflow.interaction-audit-root';

function pathOf(element: Element, within: Element, identity = false): string {
  const surfaceSlots = new Set([
    'dialog-content',
    'alert-dialog-content',
    'popover-content',
    'sheet-content',
    'dropdown-menu-content',
    'context-menu-content',
  ]);
  const parts: string[] = [];
  for (
    let current: Element | null = element;
    current && current !== within;
    current = current.parentElement
  ) {
    const slot = current.getAttribute('data-slot');
    const surface =
      slot && surfaceSlots.has(slot) && current.getAttribute('data-state') === 'open'
        ? `[data-slot="${slot}"][data-state="open"]`
        : current.hasAttribute('data-page-body')
          ? '[data-page-body]'
          : current.matches('main')
            ? 'main'
            : null;
    if (surface) {
      const selector = identity ? surface : `${surface}:not([aria-hidden="true"], [aria-hidden="true"] *)`;
      const surfaces = Array.from(within.querySelectorAll(selector)).filter((node) => {
        if (identity) return true;
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden';
      });
      const index = surfaces.indexOf(current);
      if (index >= 0)
        return `:nth-match(${selector}${identity ? '' : ':visible'}, ${index + 1})${parts.length ? ` > ${parts.join(' > ')}` : ''}`;
    }
    const parent: Element | null = current.parentElement;
    if (!parent) return '';
    const tag = current.tagName;
    const siblings = Array.from(parent.children).filter((node) => node.tagName === tag);
    parts.unshift(`${tag.toLowerCase()}:nth-of-type(${siblings.indexOf(current) + 1})`);
  }
  return parts.length ? `:scope > ${parts.join(' > ')}` : ':scope';
}
function hasClick(element: HTMLElement | SVGElement): boolean {
  const keys = Object.keys(element);
  const reactKeys = keys.filter((key) => key.startsWith('__reactProps'));
  if (reactKeys.length)
    return reactKeys.some((key) => {
      const props: unknown = Reflect.get(element, key);
      return (
        props !== null &&
        typeof props === 'object' &&
        'onClick' in props &&
        typeof props.onClick === 'function'
      );
    });
  return !keys.some((key) => key.startsWith('__reactContainer')) && typeof element.onclick === 'function';
}
function reveals(style: CSSStyleDeclaration): boolean {
  const opacity = style.getPropertyValue('opacity').trim();
  const display = style.getPropertyValue('display').trim();
  const visibility = style.getPropertyValue('visibility').trim();
  return (
    (opacity !== '' && !/^(?:0|0%)$/.test(opacity)) ||
    (display !== '' && display !== 'none') ||
    (visibility !== '' && !['hidden', 'collapse'].includes(visibility))
  );
}
function visit(rules: CSSRuleList, parent: string, hoverSelectors: Set<string>): void {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      const media = rule.conditionText.replace(
        /\(\s*(?:any-)?(?:hover|pointer)\s*(?::\s*[\w-]+\s*)?\)/g,
        (feature) => {
          const value = feature.match(/:\s*([\w-]+)/)?.[1];
          const expected = feature.includes('hover') ? 'hover' : 'fine';
          return value === undefined || value === expected ? '(min-width: 0px)' : '(width: 0px)';
        },
      );
      if (!matchMedia(media).matches) continue;
    }
    if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue;
    const selector =
      rule instanceof CSSStyleRule
        ? parent
          ? rule.selectorText.includes('&')
            ? rule.selectorText.replaceAll('&', `:is(${parent})`)
            : `:is(${parent}) ${rule.selectorText}`
          : rule.selectorText
        : parent;
    const style = 'style' in rule && rule.style instanceof CSSStyleDeclaration ? rule.style : null;
    const potential = selector.replace(/(?<![\\:]):hover\b/g, ':is(*)');
    if (potential !== selector && style && reveals(style)) hoverSelectors.add(potential);
    if (rule instanceof CSSGroupingRule) visit(rule.cssRules, selector, hoverSelectors);
    if (rule instanceof CSSImportRule && rule.styleSheet)
      visit(rule.styleSheet.cssRules, parent, hoverSelectors);
  }
}
function findHoverSelectors(): string[] {
  const selectors = new Set<string>();
  for (const sheet of new Set([...document.styleSheets, ...document.adoptedStyleSheets]))
    visit(sheet.cssRules, '', selectors);
  return [...selectors];
}

function collectInteractionTargets(root: Element): InteractionTarget[] {
  const hoverSelectors = findHoverSelectors();
  const revealsOnHover = (element: Element): boolean =>
    [...hoverSelectors].some((selector) => element.matches(selector));
  const selector =
    'button, a[href], input:not([type="hidden"]), textarea, select, summary, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="radio"], [role="combobox"], [role="slider"], [role="textbox"], [contenteditable="true"], [tabindex]:not([tabindex="-1"]), [data-slot="list-row"]';
  return Array.from(root.querySelectorAll('*')).flatMap((element) => {
    if (!(element instanceof HTMLElement || element instanceof SVGElement)) return [];
    if (!element.matches(selector) && !hasClick(element)) return [];
    if (
      element.matches(':disabled, [aria-disabled="true"]') ||
      element.closest('[inert], [aria-hidden="true"]')
    )
      return [];
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    let hidden = false;
    let hoverReveal = false;
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      const paint = getComputedStyle(ancestor);
      const reveal = revealsOnHover(ancestor);
      hoverReveal ||= reveal;
      if (paint.display === 'none' && !reveal) return [];
      if (paint.display === 'none' || paint.visibility === 'hidden' || Number(paint.opacity) === 0)
        hidden = true;
    }
    if ((rect.width < 1 || rect.height < 1) && !(hidden && hoverReveal)) return [];
    const textInput = element.matches(
      'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]):not([type="button"]):not([type="submit"])',
    );
    const triggerId = element.closest('[role=menu]')?.getAttribute('aria-labelledby');
    const trigger = triggerId ? document.getElementById(triggerId) : null;
    const owner =
      (trigger ?? element).closest(
        '[data-slot="list-row"], tr, [data-slot="card"], [role="row"], section, main, [role="dialog"], [role="alertdialog"], [data-slot="popover-content"], [role="menu"]',
      ) ?? root;
    return [
      {
        path: pathOf(element, root),
        small: rect.width < 44 || rect.height < 44,
        smallText: textInput && parseFloat(style.fontSize) < 16,
        hidden,
        hoverReveal,
        owner: pathOf(owner, document.body, true),
        name: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim(),
      },
    ];
  });
}

// Playwright serializes one callback, so the trusted browser steps travel together.
const targetScript = `(() => {
${[pathOf, hasClick, reveals, visit, findHoverSelectors, collectInteractionTargets].map((step) => step.toString()).join('\n')}
const root = Reflect.get(globalThis, Symbol.for(${JSON.stringify(ROOT_SLOT)}));
if (!(root instanceof Element) || !root.isConnected) throw new Error('The interaction capture root was detached');
return collectInteractionTargets(root);
})()`;

/** Read only the capture's root, then validate the browser boundary once. */
export async function interactionTargets(scope: Locator): Promise<InteractionTarget[]> {
  const handle = await scope.elementHandle();
  if (!handle) throw new Error('The interaction capture root is missing');
  let installed = false;
  try {
    installed = await handle.evaluate((root, key) => {
      const slot = Symbol.for(key);
      if (Reflect.has(globalThis, slot)) return false;
      return Reflect.set(globalThis, slot, root);
    }, ROOT_SLOT);
    if (!installed) throw new Error('Interaction reads on one page must run sequentially');
    const result: unknown = await handle.evaluate(targetScript);
    return targetsSchema.parse(result);
  } finally {
    try {
      if (installed)
        await handle.evaluate((_root, key) => Reflect.deleteProperty(globalThis, Symbol.for(key)), ROOT_SLOT);
    } finally {
      await handle.dispose();
    }
  }
}

/** Arms before the input arrives and samples inside its very next animation frame. */
export function armInteractionProbe(element: Element): { before: string; next: Promise<string> } {
  const feedbackSelector =
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="alert"], [data-slot="spinner"], [data-slot="skeleton"]';
  function visibleBox(node: Element): boolean {
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)
        return false;
    }
    return true;
  }
  const initialFeedback = new Set(Array.from(document.querySelectorAll(feedbackSelector)).filter(visibleBox));
  function paint(): string {
    const nodes = [element, ...element.querySelectorAll('*')];
    const paint = nodes.flatMap((node) => {
      if (!visibleBox(node)) return [];
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const text = Array.from(node.childNodes)
        .filter((child) => child.nodeType === Node.TEXT_NODE)
        .map((child) => child.textContent)
        .join('')
        .trim();
      const hasBorder = [
        style.borderTopWidth,
        style.borderRightWidth,
        style.borderBottomWidth,
        style.borderLeftWidth,
      ].some((width) => parseFloat(width) > 0);
      const hasOutline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      return [
        [
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          text,
          text ? style.color : '',
          style.backgroundColor,
          style.backgroundImage,
          hasBorder ? style.borderColor : '',
          style.boxShadow,
          hasOutline ? style.outlineColor : '',
          hasOutline ? style.outlineWidth : '',
          style.opacity,
          style.transform === 'none' ? '' : style.transform,
          node instanceof SVGElement ? style.fill : '',
          node instanceof SVGElement ? style.stroke : '',
        ].join('|'),
      ];
    });
    const layers = Array.from(document.querySelectorAll(feedbackSelector))
      .filter((node) => !initialFeedback.has(node) && visibleBox(node))
      .map((node) => {
        const box = node.getBoundingClientRect();
        return [
          node.getAttribute('role') ?? node.getAttribute('data-slot'),
          box.x,
          box.y,
          box.width,
          box.height,
        ];
      });
    return JSON.stringify({ paint, layers });
  }
  const before = paint();
  const next = new Promise<string>((resolve) => {
    document.addEventListener('pointerdown', () => requestAnimationFrame(() => resolve(paint())), {
      capture: true,
      once: true,
    });
  });
  return { before, next };
}
