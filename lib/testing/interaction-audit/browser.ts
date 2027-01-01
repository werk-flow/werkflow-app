import type { ElementHandle, Locator, Page } from '@playwright/test';
import { z } from '../../zod';
import { BUSY_SIGNAL_SELECTOR, ROUTE_REFRESH_SIGNAL } from '../spec-support/busy-signals';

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
    /** An app shell control (`data-app-shell`), which every page repeats. */
    shell: z.boolean(),
    /** What can change the control's press paint between captures of one view: its state and classes. */
    state: z.string(),
  })
  .strict();
type InteractionTarget = z.infer<typeof targetSchema>;
const targetsSchema = z.array(targetSchema);
const ROOT_SLOT = 'werkflow.interaction-audit-root';
/** The armed press probe; one press at a time holds it between its round trips. */
const PROBE_SLOT = 'werkflow.interaction-audit-probe';
/** The tabs a capture showed selected, which a press must leave selected or restore. */
const TABS_SLOT = 'werkflow.interaction-audit-tabs';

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
  // React puts an empty `onclick` on the containers it renders into, roots and portals alike.
  return (
    !keys.some((key) => key.startsWith('_reactListening')) &&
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

/** The control's state and classes, which decide its press paint in one view. */
function controlState(element: Element): string {
  return [
    'aria-current',
    'aria-expanded',
    'aria-selected',
    'aria-pressed',
    'aria-checked',
    'data-state',
    'class',
  ]
    .map((attribute) => element.getAttribute(attribute) ?? '')
    .join(',');
}

function collectInteractionTargets(root: Element): InteractionTarget[] {
  const hoverSelectors = findHoverSelectors();
  const revealsOnHover = (element: Element): boolean =>
    [...hoverSelectors].some((selector) => element.matches(selector));

  const drawer = visibleDrawer(root);
  // Chromium lays out in 1/64 px. During a transform a 44 px box can measure 43.999996 px.
  const layoutPx = (value: number) => Math.round(value * 64) / 64;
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
          small: layoutPx(rect.width) < 44 || layoutPx(rect.height) < 44,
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
          shell: element.closest('[data-app-shell]') !== null,
          state: controlState(element),
        },
      ];
    })
    .sort((left, right) => left.probeOrder - right.probeOrder);
}

/**
 * Playwright serializes one callback, so the trusted browser steps travel together. A step on the
 * capture's root takes it from the root slot, which it empties; its input travels as JSON.
 * A step that judges a removed root itself allows a detached one.
 */
function browserSteps(
  steps: readonly { toString(): string }[],
  call: string,
  { root, detached = false }: { root: boolean; detached?: boolean } = { root: true },
): (input?: unknown) => string {
  const source = steps.map((step) => step.toString()).join('\n');
  const slot = `Symbol.for(${JSON.stringify(ROOT_SLOT)})`;
  const takeRoot = `const root = Reflect.get(globalThis, ${slot});
Reflect.deleteProperty(globalThis, ${slot});
if (!(root instanceof Element)${detached ? '' : ' || !root.isConnected'}) throw new Error('The interaction capture root was detached');`;
  return (input) => `(() => {
${source}
${root ? takeRoot : ''}
return ${call}(${[...(root ? ['root'] : []), JSON.stringify(input ?? null)].join(', ')});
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
    controlState,
    collectInteractionTargets,
  ],
  'collectInteractionTargets',
);

/** Read only the capture's root, then validate the browser boundary once. */
export async function interactionTargets(scope: Locator): Promise<InteractionTarget[]> {
  return readInteractionRoot(scope, async (page) => {
    const result: unknown = await page.evaluate(targetScript());
    return targetsSchema.parse(result);
  });
}

/**
 * The one root slot belongs only to a sequential capture read, whose step empties it. A `held` element
 * stays the root while it is on the page, although its path can change; the path finds its replacement.
 */
async function readInteractionRoot<T>(
  scope: Locator,
  read: (page: Page) => Promise<T>,
  held?: ElementHandle<Node>,
): Promise<T> {
  const page = scope.page();
  const installed = await scope.evaluateAll(
    (roots, { key, held }) => {
      if (roots.length > 1 || (roots.length === 0 && !held))
        throw new Error('An interaction capture must have exactly one root');
      const slot = Symbol.for(key);
      if (Reflect.has(globalThis, slot)) return false;
      return Reflect.set(globalThis, slot, held?.isConnected ? held : (roots[0] ?? held));
    },
    { key: ROOT_SLOT, held },
  );
  if (!installed) throw new Error('Interaction reads on one page must run sequentially');
  try {
    return await read(page);
  } catch (error) {
    // A step that failed before it took the root leaves it behind.
    await page.evaluate((key) => Reflect.deleteProperty(globalThis, Symbol.for(key)), ROOT_SLOT);
    throw error;
  }
}

/**
 * Stage a control or recheck its own hit surface after hover has settled. A control the hit test
 * cannot reach names what covers it.
 */
export function interactionGeometry(
  elements: Node[],
  input?: { x: number; y: number },
): { point: { x: number; y: number } | null; rendered: boolean; cover: string | null } {
  if (elements.length > 1) throw new Error('An interaction path must identify exactly one control');
  const element = elements[0];
  const hidden = { point: null, rendered: false, cover: null };
  if (
    !(element instanceof Element) ||
    !element.getClientRects().length ||
    getComputedStyle(element).visibility === 'hidden'
  )
    return hidden;
  // A control that turned inert after its capture (an exiting banner) is gone too: hit testing passes
  // through it. `aria-hidden` alone leaves it pressable, so its press is still measured.
  if (element.closest('[inert]')) return hidden;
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
  const named = (node: Element): string => {
    const slot = node.getAttribute('data-slot');
    const role = node.getAttribute('role');
    return `${node.tagName.toLowerCase()}${slot ? `[data-slot="${slot}"]` : role ? `[role="${role}"]` : ''}`;
  };
  // The topmost element at the point, and the fixed or sticky layer it belongs to.
  const coverAt = (point: { x: number; y: number }): string => {
    const hit = document.elementFromPoint(point.x, point.y);
    if (!hit) return 'nothing';
    for (let layer: Element | null = hit; layer; layer = layer.parentElement) {
      const { position } = getComputedStyle(layer);
      if (position === 'fixed' || position === 'sticky')
        return layer === hit ? `${position} ${named(hit)}` : `${named(hit)} in ${position} ${named(layer)}`;
    }
    return named(hit);
  };
  if (input)
    return ownsHit(input)
      ? { ...result, point: { x: input.x, y: input.y } }
      : { ...result, cover: coverAt(input) };
  element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  let cover: string | null = null;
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
    cover ??= coverAt(center);
  }
  return { ...result, cover };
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

type PressMiss = { rendered: boolean; cover: string | null };

type InteractionProbe = {
  before: string;
  next: Promise<string>;
  /**
   * Where the press went when it missed the control, read at pointer-down from the armed element itself:
   * an inert or removed control passes the press to whatever lies beneath. Null when it reached the control.
   */
  missed: () => PressMiss | null;
  cancelMouse: () => void;
  cleanup: () => void;
};

function createInteractionProbe(element: Element): InteractionProbe {
  const feedbackSelector =
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="alert"], [data-slot="spinner"], [data-slot="skeleton"]';
  const initialFeedback = new Set(Array.from(document.querySelectorAll(feedbackSelector)).filter(visibleBox));
  const before = interactionPaint(element, initialFeedback, feedbackSelector);
  let pressed: PointerEvent | undefined;
  let missed: PressMiss | null = null;
  let sample: (() => void) | undefined;
  const onDown = (event: Event) => {
    if (event instanceof PointerEvent) pressed = event;
    if (!(event.target instanceof Node && element.contains(event.target)) && event instanceof MouseEvent) {
      const { rendered, cover } = interactionGeometry([element], { x: event.clientX, y: event.clientY });
      missed = { rendered, cover };
    }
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
    missed: () => missed,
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

/** The open layers a person sees: a dialog, menu or listbox with a box that is not hidden. */
function openLayers(selector: string): Element[] {
  return Array.from(document.querySelectorAll(selector)).filter((node) => {
    const box = node.getBoundingClientRect();
    return box.width && box.height && getComputedStyle(node).visibility !== 'hidden';
  });
}

/**
 * The current history entry's key: a push adds an entry with a new key, a replace keeps it.
 * history.length cannot tell: the browser caps it at 50 entries, so a push in a long run adds none.
 */
function historyKey(): string | null {
  // Next's TypeScript DOM library predates the Navigation API, so the entry is read untyped.
  // An inline document (about:blank) has no entry; a press there can only push one.
  const navigation: unknown = Reflect.get(globalThis, 'navigation');
  const entry: unknown =
    typeof navigation === 'object' && navigation ? Reflect.get(navigation, 'currentEntry') : null;
  const key: unknown = typeof entry === 'object' && entry ? Reflect.get(entry, 'key') : null;
  return typeof key === 'string' ? key : null;
}

type BusySignals = { busy: string; refresh: string };
type PressInput = { x: number; y: number; layers: string; probe: string } & BusySignals;

/** The app's busy signals in the document; a capture can deliberately hold some of them. */
function busySignals({ busy, refresh }: BusySignals): number {
  return document.querySelectorAll(busy).length + Number(document.documentElement.hasAttribute(refresh));
}

/**
 * Rechecks the control's own hit point after hover has settled, records what the press may change
 * (open layers, the history entry, the app's busy signals), and arms the probe on a hit, so the
 * press needs no further round trip before its input.
 */
function armHeldPress(control: Element, input: PressInput) {
  const { point, rendered, cover } = interactionGeometry([control], input);
  const layers = openLayers(input.layers);
  const armed = {
    point,
    rendered,
    cover,
    layers: layers.length,
    menus: layers.filter((node) => node.getAttribute('role') === 'menu').length,
    history: historyKey(),
    tab: control.getAttribute('role') === 'tab',
    busy: busySignals(input),
  };
  if (!point) return armed;
  const slot = Symbol.for(input.probe);
  if (Reflect.has(globalThis, slot)) throw new Error('A press probe is already armed on this page');
  Reflect.set(globalThis, slot, createInteractionProbe(control));
  return armed;
}

function isInteractionProbe(value: unknown): value is InteractionProbe {
  return (
    typeof value === 'object' &&
    value !== null &&
    'before' in value &&
    'next' in value &&
    'missed' in value &&
    'cancelMouse' in value &&
    'cleanup' in value
  );
}

function heldProbe(key: string): InteractionProbe {
  const probe: unknown = Reflect.get(globalThis, Symbol.for(key));
  if (!isInteractionProbe(probe)) throw new Error('No press probe is armed on this page');
  return probe;
}

/** Waits for the frame after the press arrived; a mouse press then cancels its drag and click. */
async function sampleHeldPress(input: { probe: string; cancelMouse: boolean }) {
  const probe = heldProbe(input.probe);
  const after = await probe.next;
  if (input.cancelMouse) probe.cancelMouse();
  return { before: probe.before, after, missed: probe.missed() };
}

/** Removes the probe's listeners after the release, and reads what the press left open or changed. */
function releaseHeldPress(input: { probe: string; layers: string; tabs: string }) {
  heldProbe(input.probe).cleanup();
  Reflect.deleteProperty(globalThis, Symbol.for(input.probe));
  const tabs: unknown = Reflect.get(globalThis, Symbol.for(input.tabs));
  return {
    layers: openLayers(input.layers).length,
    history: historyKey(),
    tabLost:
      Array.isArray(tabs) &&
      tabs.some((tab) => tab instanceof Element && tab.getAttribute('aria-selected') === 'false'),
  };
}

const armScript = browserSteps(
  [
    visibleBox,
    interactionPaint,
    createInteractionProbe,
    interactionGeometry,
    openLayers,
    historyKey,
    busySignals,
    armHeldPress,
  ],
  'armHeldPress',
  { root: true, detached: true },
);
const sampleScript = browserSteps([isInteractionProbe, heldProbe, sampleHeldPress], 'sampleHeldPress', {
  root: false,
});
const releaseScript = browserSteps(
  [isInteractionProbe, heldProbe, openLayers, historyKey, releaseHeldPress],
  'releaseHeldPress',
  { root: false },
);
const historyScript = browserSteps([historyKey], 'historyKey', { root: false });
const busyScript = browserSteps([busySignals], 'busySignals', { root: false });
const BUSY_SIGNALS: BusySignals = { busy: BUSY_SIGNAL_SELECTOR, refresh: ROUTE_REFRESH_SIGNAL };

const pointSchema = z.object({ x: z.number(), y: z.number() }).strict();
const armedSchema = z
  .object({
    point: pointSchema.nullable(),
    rendered: z.boolean(),
    cover: z.string().nullable(),
    layers: z.number().int().min(0),
    menus: z.number().int().min(0),
    history: z.string().nullable(),
    tab: z.boolean(),
    busy: z.number().int().min(0),
  })
  .strict();
const sampleSchema = z
  .object({
    before: z.string(),
    after: z.string(),
    missed: z.object({ rendered: z.boolean(), cover: z.string().nullable() }).strict().nullable(),
  })
  .strict();
const releasedSchema = z
  .object({ layers: z.number().int().min(0), history: z.string().nullable(), tabLost: z.boolean() })
  .strict();

/**
 * Arms the probe on the control at a point it owns, before the input arrives; it then samples inside
 * the input's very next animation frame. Without a point the probe stays unarmed. `held` is the control
 * the pointer moved to: one that left since, with nothing in its place, is not rendered.
 */
export async function armPress(
  control: Locator,
  input: { x: number; y: number; layers: string },
  held?: ElementHandle<Node>,
): Promise<z.infer<typeof armedSchema>> {
  return readInteractionRoot(
    control,
    async (page) => {
      const result: unknown = await page.evaluate(
        armScript({ ...input, ...BUSY_SIGNALS, probe: PROBE_SLOT }),
      );
      return armedSchema.parse(result);
    },
    held,
  );
}

/** The armed control's paint before the press and in the frame after it arrived, and where it went if it missed. */
export async function samplePress(page: Page, { cancelMouse }: { cancelMouse: boolean }) {
  const result: unknown = await page.evaluate(sampleScript({ probe: PROBE_SLOT, cancelMouse }));
  return sampleSchema.parse(result);
}

/** Disarms the probe after the release: the open layers, the history entry and a lost captured tab. */
export async function releasePress(page: Page, layers: string) {
  const result: unknown = await page.evaluate(releaseScript({ probe: PROBE_SLOT, layers, tabs: TABS_SLOT }));
  return releasedSchema.parse(result);
}

export async function busyCount(page: Page): Promise<number> {
  const result: unknown = await page.evaluate(busyScript(BUSY_SIGNALS));
  return z.number().int().min(0).parse(result);
}

export async function historyEntry(page: Page): Promise<string | null> {
  const result: unknown = await page.evaluate(historyScript());
  return z.string().nullable().parse(result);
}

/** Holds the capture's selected tabs, so a press's release can tell at once whether one was lost. */
export async function holdCapturedTabs(page: Page, tabs: readonly ElementHandle<Node>[]): Promise<void> {
  await page.evaluate(({ key, held }) => Reflect.set(globalThis, Symbol.for(key), held), {
    key: TABS_SLOT,
    held: [...tabs],
  });
}

export async function releaseCapturedTabs(page: Page): Promise<void> {
  await page.evaluate((key) => Reflect.deleteProperty(globalThis, Symbol.for(key)), TABS_SLOT);
}
