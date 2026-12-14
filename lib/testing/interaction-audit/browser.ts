import type { Locator, Page } from '@playwright/test';
import { z } from '../../zod';

const targetSchema = z
  .object({
    path: z.string().min(1),
    small: z.boolean(),
    smallText: z.boolean(),
    action: z.boolean(),
    probeOrder: z.number().int().min(0).max(2),
    decision: z
      .string()
      .regex(/^(?:app|components)\/[^#]+\.tsx#[a-z0-9][a-z0-9-]*$/)
      .nullable(),
    hidden: z.boolean(),
    hoverReveal: z.boolean(),
    menuTrigger: z.boolean(),
    name: z.string(),
    owner: z.string().min(1),
    /** The state of an app shell control (`data-app-shell`), which every page repeats; null on the page's own. */
    shell: z.string().nullable(),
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
function hasHandler(element: HTMLElement | SVGElement, name: string): boolean {
  const keys = Object.keys(element);
  const reactKeys = keys.filter((key) => key.startsWith('__reactProps'));
  if (reactKeys.length)
    return reactKeys.some((key) => {
      const props: unknown = Reflect.get(element, key);
      return props !== null && typeof props === 'object' && typeof Reflect.get(props, name) === 'function';
    });
  return (
    !keys.some((key) => key.startsWith('__reactContainer')) &&
    typeof Reflect.get(element, name.toLowerCase()) === 'function'
  );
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

function visibleDrawer(root: Element): Element | undefined {
  return root === document.body
    ? Array.from(root.querySelectorAll('[data-slot="mobile-drawer-content"]')).find((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden';
      })
    : undefined;
}

function isInteractionControl(element: HTMLElement | SVGElement): boolean {
  const selector =
    'button, a[href], label, input:not([type="hidden"]), textarea, select, summary, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="radio"], [role="combobox"], [role="slider"], [role="textbox"], [role="searchbox"], [role="option"], [role="link"], [role="treeitem"], [role="spinbutton"], [role="scrollbar"], [contenteditable="true"]';
  return (
    element.matches(selector) ||
    (hasHandler(element, 'onClick') && element.getAttribute('role') !== 'presentation')
  );
}

/** The state of an app shell control, which every page repeats; null on the page's own controls. */
function shellState(element: Element): string | null {
  if (!element.closest('[data-app-shell]')) return null;
  return ['aria-current', 'aria-expanded', 'aria-selected', 'aria-pressed', 'aria-checked', 'data-state']
    .map((attribute) => element.getAttribute(attribute) ?? '')
    .join(',');
}

function collectInteractionTargets(root: Element): InteractionTarget[] {
  const hoverSelectors = findHoverSelectors();
  const revealsOnHover = (element: Element): boolean =>
    [...hoverSelectors].some((selector) => element.matches(selector));

  const drawer = visibleDrawer(root);
  const controls = new WeakSet<Element>();
  Reflect.set(globalThis, Symbol.for('werkflow.interaction-audit-controls'), controls);
  return Array.from(root.querySelectorAll('*'))
    .flatMap((element) => {
      // A declared drawer owns its controls and open portals; arbitrary covering
      // elements still fail hit testing rather than silently excluding controls.
      if (
        drawer &&
        !drawer.contains(element) &&
        !element.closest(
          '[data-slot="mobile-drawer-overlay"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        )
      )
        return [];
      if (!(element instanceof HTMLElement || element instanceof SVGElement)) return [];
      if (!isInteractionControl(element)) return [];
      controls.add(element);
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
        'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]):not([type="button"]):not([type="submit"]):not([type="reset"])',
      );
      // Text entry answers with caret/focus, not an action's pressed surface.
      const field =
        textInput ||
        element instanceof HTMLLabelElement ||
        element.matches('select, [role="textbox"], [role="searchbox"], [role="spinbutton"]') ||
        (element.getAttribute('role') === 'group' &&
          (element.classList.contains('focus-field') || element.querySelector('[data-segment]') !== null));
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
          action: !field,
          probeOrder: element.matches('[data-slot="mobile-drawer-overlay"]')
            ? 2
            : element.matches('a[href], [role="tab"]') &&
                (hasHandler(element, 'onPointerDown') || hasHandler(element, 'onMouseDown'))
              ? 1
              : 0,
          decision: element.getAttribute('data-interaction-owner'),
          hidden,
          hoverReveal,
          menuTrigger: element.getAttribute('aria-haspopup') === 'menu',
          owner: pathOf(owner, document.body, true),
          name: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim(),
          shell: shellState(element),
        },
      ];
    })
    .sort((left, right) => left.probeOrder - right.probeOrder);
}

// Playwright serializes one callback, so the trusted browser steps travel together.
function browserSteps(steps: readonly { toString(): string }[], call: string): string {
  return `(() => {
${steps.map((step) => step.toString()).join('\n')}
const root = Reflect.get(globalThis, Symbol.for(${JSON.stringify(ROOT_SLOT)}));
if (!(root instanceof Element) || !root.isConnected) throw new Error('The interaction capture root was detached');
return ${call}(root);
})()`;
}
const targetScript = browserSteps(
  [
    pathOf,
    hasHandler,
    reveals,
    visit,
    findHoverSelectors,
    visibleDrawer,
    isInteractionControl,
    shellState,
    collectInteractionTargets,
  ],
  'collectInteractionTargets',
);

/** Read only the capture's root, then validate the browser boundary once. */
export async function interactionTargets(scope: Locator): Promise<InteractionTarget[]> {
  return readInteractionRoot(scope, async (page) => {
    const result: unknown = await page.evaluate(targetScript);
    return targetsSchema.parse(result);
  });
}

/** The one root slot belongs only to a sequential capture read. */
async function readInteractionRoot<T>(scope: Locator, read: (page: Page) => Promise<T>): Promise<T> {
  const page = scope.page();
  let installed = false;
  try {
    installed = await scope.evaluateAll((roots, key) => {
      if (roots.length !== 1) throw new Error('An interaction capture must have exactly one root');
      const slot = Symbol.for(key);
      if (Reflect.has(globalThis, slot)) return false;
      return Reflect.set(globalThis, slot, roots[0]);
    }, ROOT_SLOT);
    if (!installed) throw new Error('Interaction reads on one page must run sequentially');
    return await read(page);
  } finally {
    if (installed)
      await page.evaluate((key) => Reflect.deleteProperty(globalThis, Symbol.for(key)), ROOT_SLOT);
  }
}

/** Stage a control or recheck its own hit surface after hover has settled. */
export function interactionGeometry(
  elements: Element[],
  input?: { x: number; y: number; layers: string },
): { point: { x: number; y: number } | null; rendered: boolean; layers: number; menus: number } {
  if (elements.length > 1) throw new Error('An interaction path must identify exactly one control');
  const element = elements[0];
  const layers = input
    ? Array.from(document.querySelectorAll(input.layers)).filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width && box.height && getComputedStyle(node).visibility !== 'hidden';
      })
    : [];
  const hidden = {
    point: null,
    rendered: false,
    layers: layers.length,
    menus: layers.filter((node) => node.getAttribute('role') === 'menu').length,
  };
  if (!element || !element.getClientRects().length || getComputedStyle(element).visibility === 'hidden')
    return hidden;
  const result = { ...hidden, rendered: true };
  const controls: unknown = Reflect.get(globalThis, Symbol.for('werkflow.interaction-audit-controls'));
  const ownsHit = (point: { x: number; y: number }): boolean => {
    for (let hit = document.elementFromPoint(point.x, point.y); hit; hit = hit.parentElement) {
      if (hit === element) return true;
      if (!element.contains(hit)) return false;
      if (
        (controls instanceof WeakSet && controls.has(hit)) ||
        hit.matches(
          'button, a[href], input, textarea, select, summary, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="link"], [role="option"], [role="radio"], [role="combobox"], [role="slider"], [data-press-feedback]',
        ) ||
        (hit instanceof HTMLElement && typeof hit.onclick === 'function')
      )
        return false;
    }
    return false;
  };
  if (input) return { ...result, point: ownsHit(input) ? { x: input.x, y: input.y } : null };
  element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  // An inline link's bounding-box center can sit between its wrapped lines.
  for (const box of element.getClientRects()) {
    const left = Math.max(0, box.left),
      right = Math.min(innerWidth, box.right);
    const top = Math.max(0, box.top),
      bottom = Math.min(innerHeight, box.bottom);
    if (right <= left || bottom <= top) continue;
    const center = { x: (left + right) / 2, y: (top + bottom) / 2 };
    const insetX = Math.min(1, (right - left) / 2);
    const insetY = Math.min(1, (bottom - top) / 2);
    for (const point of [
      center,
      { x: left + insetX, y: center.y },
      { x: right - insetX, y: center.y },
      { x: center.x, y: top + insetY },
      { x: center.x, y: bottom - insetY },
    ])
      if (ownsHit(point)) return { ...result, point };
  }
  return result;
}

function visibleBox(node: Element): boolean {
  const box = node.getBoundingClientRect();
  if (!box.width || !box.height) return false;
  if (box.bottom <= 0 || box.top >= innerHeight || box.right <= 0 || box.left >= innerWidth) return false;
  for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)
      return false;
  }
  return true;
}

function interactionPaint(
  element: Element,
  initialFeedback: ReadonlySet<Element>,
  feedbackSelector: string,
): string {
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

type InteractionProbe = {
  before: string;
  next: Promise<string>;
  cancelMouse: () => void;
  cleanup: () => void;
};

function createInteractionProbe(element: Element): InteractionProbe {
  const feedbackSelector =
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="alert"], [data-slot="spinner"], [data-slot="skeleton"]';
  const initialFeedback = new Set(Array.from(document.querySelectorAll(feedbackSelector)).filter(visibleBox));
  const before = interactionPaint(element, initialFeedback, feedbackSelector);
  let pressed: PointerEvent | undefined;
  let sample: (() => void) | undefined;
  const onDown = (event: Event) => {
    if (event instanceof PointerEvent) pressed = event;
    requestAnimationFrame(() => sample?.());
  };
  const next = new Promise<string>((resolve) => {
    sample = () => resolve(interactionPaint(element, initialFeedback, feedbackSelector));
    document.addEventListener('pointerdown', onDown, { capture: true, once: true });
  });
  const cancelClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  return {
    before,
    next,
    cancelMouse: () => {
      document.addEventListener('click', cancelClick, true);
      if (!pressed) return;
      element.dispatchEvent(
        new PointerEvent('pointercancel', {
          pointerId: pressed.pointerId,
          pointerType: pressed.pointerType,
          isPrimary: pressed.isPrimary,
          bubbles: true,
          composed: true,
        }),
      );
      if (element.hasPointerCapture(pressed.pointerId)) element.releasePointerCapture(pressed.pointerId);
    },
    cleanup: () => {
      document.removeEventListener('click', cancelClick, true);
      document.removeEventListener('pointerdown', onDown, true);
    },
  };
}

const probeScript = browserSteps(
  [visibleBox, interactionPaint, createInteractionProbe],
  'createInteractionProbe',
);

/** Arms before the input arrives and samples inside its very next animation frame. */
export function armInteractionProbe(scope: Locator) {
  return readInteractionRoot(scope, (page) => page.evaluateHandle<InteractionProbe>(probeScript));
}
