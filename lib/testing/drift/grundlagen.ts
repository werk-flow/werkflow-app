import type { Page } from '@playwright/test';
import { filledPrimaryActions } from '../primary-actions';

// Grundlagen on a rendered screen (#848, "No drift", rule 4): the measured rules that held the signed-off
// mockups to their Grundlagen sheet, with the app's tokens and registry as the values.
// - size: a registry part has one of the sizes the registry gives it, never its own. The probes, the
//   registry's parts in every size (tests/audit/support/drift/registry-render.tsx), show those sizes;
// - type: text stands on a step of the type scale, the `--text-*` tokens at this width;
// - colour: what is painted is a token of this theme; text at full strength, a fill or a line at any;
// - glyph: an icon is one that Grundlagen shows, a status colour stays in a pill, a marker, a calendar
//   entry, a message or a button, and a small disc around a glyph is a registry part;
// - primary: one filled action in the view.

export type DriftRule = 'size' | 'type' | 'colour' | 'glyph' | 'primary';

/** A breach: its rule, what it found (without the screen's words, so equal breaches read the same), and where. */
export type DriftFinding = { rule: DriftRule; found: string; where: string };

/** The parts whose size the registry fixes, and what of them makes their size. */
export const SIZED_PARTS = {
  button: ['height', 'font', 'radius'],
  badge: ['height', 'font', 'radius'],
  marker: ['font', 'gap'],
  'marker-disc': ['box', 'glyph'],
  'kind-icon': ['box', 'glyph'],
  'live-dot': ['box'],
  checkbox: ['box', 'radius'],
  input: ['height', 'radius'],
} as const;

/** Where a status colour may stand: it carries the state of the block around it. */
const STATUS_HOSTS = [
  '[data-slot="badge"]',
  '[data-slot="marker"]',
  '[data-slot="button"]',
  '[data-slot="section-error"]',
  '[data-slot="failure-icon"]',
  '[data-occurrence-id]',
  '[data-banner-id]',
  '[role="alert"]',
].join(',');

/** The registry's round parts; any other small disc around a glyph is a local one. */
const DISC_PARTS =
  '[data-slot="marker-disc"],[data-slot="kind-icon"],[data-slot="live-dot"],[data-slot="avatar"]';

const STATUS_FAMILIES = ['neutral', 'info', 'ongoing', 'warning', 'success', 'destructive', 'parked'];

/** What the scan's steps share in the page. Each step runs alone in the page, so each reads it from the window. */
type DriftScan = {
  findings: DriftFinding[];
  /** The visible elements under the root, the probes left out. */
  elements: Element[];
  probes: Element;
  add: (rule: DriftRule, found: string, element: Element) => void;
  px: (value: string) => number;
  /** Stays in the page while the scan runs: a detached element has no computed style. */
  probe: HTMLElement;
  inner: HTMLElement;
  /** A colour as four numbers in sRGB, whatever its notation (rgb, oklab, color-mix); null when unreadable. */
  rgba: (value: string) => number[] | null;
  /** A token of this theme: text at full strength, a fill or a line at any. An unreadable colour is none. */
  isToken: (colour: string, full: boolean) => boolean;
  text: number[][];
  painted: number[][];
  steps: Set<number>;
  statusTones: Set<string>;
};
declare global {
  interface Window {
    __driftScan?: DriftScan;
  }
}

/** Runs in the page: opens the scan of `root`, or says what is missing. */
function openScan(root: string): string | null {
  const scope = document.querySelector(root);
  const probes = document.querySelector('[data-drift-probes]');
  if (!scope || !probes) return `no ${scope ? 'probes' : root} to measure`;
  const findings: DriftFinding[] = [];
  const visible = { opacityProperty: true, visibilityProperty: true };
  // A line of one pixel is painted too. An element without a box (display: contents) shows its own text.
  const seen = (element: Element): boolean => {
    const box = element.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) return element.checkVisibility(visible);
    if (getComputedStyle(element).display !== 'contents') return false;
    const shown = (node: ChildNode): boolean => {
      if (node.nodeType !== Node.TEXT_NODE || !(node.textContent ?? '').trim()) return false;
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect();
      return text.width > 0 && text.height > 0;
    };
    return (
      getComputedStyle(element).visibility === 'visible' &&
      (element.parentElement?.checkVisibility(visible) ?? false) &&
      [...element.childNodes].some(shown)
    );
  };
  const probe = document.createElement('div');
  probe.style.color = 'rgb(1, 2, 3)';
  const inner = probe.appendChild(document.createElement('div'));
  document.body.append(probe);
  const rgba = (value: string): number[] | null => {
    inner.style.color = `color-mix(in srgb, ${value} 100%, transparent)`;
    const match = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(
      getComputedStyle(inner).color,
    );
    inner.style.color = '';
    return match
      ? [Number(match[1]) * 255, Number(match[2]) * 255, Number(match[3]) * 255, Number(match[4] ?? 1)]
      : null;
  };
  const text: number[][] = [];
  const painted: number[][] = [];
  const near = (a: number[], b: number[], alpha: boolean): boolean =>
    [0, 1, 2].every((index) => Math.abs((a[index] ?? 0) - (b[index] ?? 0)) <= 1.5) &&
    (!alpha || Math.abs((a[3] ?? 1) - (b[3] ?? 1)) <= 0.01);
  const known = new Map<string, boolean>();
  window.__driftScan = {
    findings,
    elements: [scope, ...scope.querySelectorAll('*')].filter(
      (element) => !element.closest('[data-drift-probes]') && seen(element),
    ),
    probes,
    add: (rule, found, element) => {
      const words = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      const name = element.getAttribute('aria-label') ?? element.getAttribute('data-slot') ?? '';
      findings.push({ rule, found, where: `${element.tagName.toLowerCase()} „${words || name}“` });
    },
    px: (value) => Math.round(parseFloat(value) * 10) / 10,
    probe,
    inner,
    rgba,
    isToken: (colour, full) => {
      const key = `${full}${colour}`;
      const cached = known.get(key);
      if (cached !== undefined) return cached;
      const value = rgba(colour);
      const result =
        value !== null &&
        (value[3] === 0 || (full ? text : painted).some((token) => near(value, token, full)));
      known.set(key, result);
      return result;
    },
    text,
    painted,
    steps: new Set(),
    statusTones: new Set(),
  };
  return null;
}

/** Runs in the page: each sized part against the sizes its probes have, at this width and density. */
function measureSizes(parts: typeof SIZED_PARTS): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, probes, add, px } = scan;
  const size = (element: Element, measures: readonly string[]): string => {
    const style = getComputedStyle(element);
    const glyph = getComputedStyle(element, '::before');
    const height =
      element instanceof HTMLElement ? element.offsetHeight : element.getBoundingClientRect().height;
    const width =
      element instanceof HTMLElement ? element.offsetWidth : element.getBoundingClientRect().width;
    return measures
      .map((measure) => {
        if (measure === 'height') return `${height} px high`;
        if (measure === 'box') return `${width} × ${height} px`;
        if (measure === 'font') return `text ${px(style.fontSize)}/${style.fontWeight}`;
        if (measure === 'radius') return `radius ${px(style.borderTopLeftRadius)}`;
        if (measure === 'gap') return `gap ${px(style.columnGap)}`;
        return glyph.content === 'none' ? 'no glyph' : `glyph ${px(glyph.width)} × ${px(glyph.height)} px`;
      })
      .join(', ');
  };
  for (const [part, measures] of Object.entries(parts)) {
    const selector = `[data-slot="${part}"]`;
    const allowed = new Set([...probes.querySelectorAll(selector)].map((probe) => size(probe, measures)));
    for (const element of elements)
      if (element.matches(selector)) {
        const found = size(element, measures);
        if (!allowed.has(found)) add('size', `${part} ${found}`, element);
      }
  }
}

/** Runs in the page: the tokens, every custom property the stylesheets declare, read where it applies. */
function readTokens({ root, families }: { root: string; families: string[] }): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { probe, inner, rgba, px, text, painted, steps, statusTones } = scan;
  const names = new Set<string>();
  const collect = (rules: CSSRuleList): void => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule)
        // Tailwind's own variables hold a utility's state, such as a ring's default colour, not a role.
        for (const property of rule.style)
          if (property.startsWith('--') && !property.startsWith('--tw-')) names.add(property);
      if ('cssRules' in rule && rule.cssRules instanceof CSSRuleList) collect(rule.cssRules);
    }
  };
  for (const sheet of document.styleSheets) collect(sheet.cssRules);
  // The sidebar's rail gives the roles values of its own.
  for (const host of [document.body, ...document.querySelectorAll(`${root} .rail`)]) {
    host.append(probe);
    for (const name of names) {
      inner.style.color = `var(${name})`;
      const colour = getComputedStyle(inner).color;
      if (colour !== 'rgb(1, 2, 3)') {
        const value = rgba(colour);
        if (value) text.push(value);
        if (value) painted.push(value);
      }
      inner.style.color = '';
      inner.style.boxShadow = `var(${name})`;
      for (const colour of getComputedStyle(inner).boxShadow.match(
        /(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g,
      ) ?? []) {
        const value = rgba(colour);
        if (value) painted.push(value);
      }
      inner.style.boxShadow = '';
      if (/^--text-[\w-]+$/.test(name) && !name.includes('--', 2)) {
        inner.style.fontSize = `var(${name})`;
        steps.add(px(getComputedStyle(inner).fontSize));
        inner.style.fontSize = '';
      }
    }
  }
  document.body.append(probe);
  for (const family of families)
    for (const tone of [family, `${family}-text`, `${family}-mid`, `${family}-line`]) {
      inner.style.color = `var(--${tone})`;
      statusTones.add(getComputedStyle(inner).color);
    }
  inner.style.color = '';
  statusTones.delete('rgb(1, 2, 3)');
}

/** Runs in the page: text on a step of the type scale, and every painted colour a token. */
function measureColours(): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, add, px, isToken, steps } = scan;
  for (const element of elements) {
    const style = getComputedStyle(element);
    const ownText = [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim(),
    );
    if (ownText) {
      if (!steps.has(px(style.fontSize))) add('type', `text at ${px(style.fontSize)} px`, element);
      if (!isToken(style.color, true)) add('colour', `text ${style.color}`, element);
    }
    if (element instanceof SVGSVGElement && !isToken(style.color, true))
      add('colour', `icon ${style.color}`, element);
    if (element instanceof SVGGeometryElement)
      for (const [kind, value] of [
        ['fill', style.fill],
        ['stroke', style.stroke],
      ])
        if (value && value !== 'none' && !value.startsWith('url(') && !isToken(value, false))
          add('colour', `${kind} ${value}`, element);
    if (!isToken(style.backgroundColor, false)) add('colour', `fill ${style.backgroundColor}`, element);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const colour = style.getPropertyValue(`border-${side}-color`);
      if (
        parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
        style.getPropertyValue(`border-${side}-style`) !== 'none' &&
        !isToken(colour, false)
      )
        add('colour', `border ${colour}`, element);
    }
    if (
      style.outlineStyle !== 'none' &&
      parseFloat(style.outlineWidth) > 0 &&
      !isToken(style.outlineColor, false)
    )
      add('colour', `outline ${style.outlineColor}`, element);
    const before = getComputedStyle(element, '::before');
    if (before.content !== 'none' && !isToken(before.backgroundColor, false))
      add('colour', `glyph ${before.backgroundColor}`, element);
  }
}

/** Runs in the page: shadows and gradients in tokens, and text and icons faded only by the registry. */
function measureLayersAndFades(): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, add, isToken } = scan;
  const colours = /(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g;
  // What is left of a layer once its colours are out: any function but a gradient, an image or a length is unmeasured.
  const measurable = /^(?:repeating-)?(?:linear|radial|conic)-gradient$|^url$|^calc$/;
  const unmeasured = (rest: string): boolean =>
    [...rest.matchAll(/([a-z][a-z-]*)\(/g)].some(([, name]) => !measurable.test(name ?? ''));
  // Opacity fades text as a lighter colour would: only a registry part sets it, such as a disabled button.
  // An icon may fade to the registry's one icon step, on itself (the select triggers' chevrons, components/ui/).
  const registryFade = (at: Element, faded: Element): boolean =>
    at.hasAttribute('data-slot') ||
    (at === faded && faded instanceof SVGSVGElement && getComputedStyle(at).opacity === '0.5');
  for (const element of elements) {
    const style = getComputedStyle(element);
    for (const layer of [style.boxShadow, style.backgroundImage]) {
      for (const colour of layer.match(colours) ?? [])
        if (!isToken(colour, false)) add('colour', `shadow or gradient ${colour}`, element);
      if (unmeasured(layer.replace(colours, '')))
        add('colour', `shadow or gradient not measured: ${layer.slice(0, 60)}`, element);
    }
    const ownText = [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim(),
    );
    if (!ownText && !(element instanceof SVGSVGElement)) continue;
    for (let at: Element | null = element; at && at !== document.body; at = at.parentElement)
      if (parseFloat(getComputedStyle(at).opacity) < 1 && !registryFade(at, element))
        add('colour', `${ownText ? 'text' : 'icon'} faded to ${getComputedStyle(at).opacity}`, element);
  }
}

type GlyphRules = { glyphs: readonly string[]; statusHosts: string; discParts: string };

/** Runs in the page: icons from Grundlagen, status colours in their hosts, small discs from the registry. */
function measureGlyphs({ glyphs, statusHosts, discParts }: GlyphRules): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, add, statusTones } = scan;
  const glyphSet = new Set(glyphs);
  for (const element of elements) {
    const style = getComputedStyle(element);
    if (element instanceof SVGSVGElement && element.classList.contains('lucide')) {
      // The same identity as registry-render.tsx gives the icons Grundlagen shows.
      const identity = [...element.classList]
        .filter((name) => name.startsWith('lucide-'))
        .toSorted()
        .join(' ');
      if (!glyphSet.has(identity))
        add('glyph', `${identity || 'an unnamed icon'} is not on Grundlagen`, element);
      // The icon's paint, set by its colour, its stroke or fill, or a shape of its own.
      const paint = [element, ...element.querySelectorAll('*')].flatMap((part) => {
        const own = getComputedStyle(part);
        return [own.color, own.stroke, own.fill];
      });
      const status = paint.find((colour) => statusTones.has(colour));
      if (status && !element.closest(statusHosts))
        add(
          'glyph',
          `an icon in the status colour ${status} outside a pill, marker, calendar entry, message or button`,
          element,
        );
    }
    // A small filled circle around a glyph: only the registry draws one.
    const box = element.getBoundingClientRect();
    const round =
      box.width <= 26 &&
      Math.abs(box.width - box.height) < 0.5 &&
      parseFloat(style.borderTopLeftRadius) >= box.width / 2 - 0.5;
    const holdsGlyph =
      element.querySelector(':scope > svg') !== null ||
      getComputedStyle(element, '::before').content !== 'none';
    if (round && holdsGlyph && style.backgroundColor !== 'rgba(0, 0, 0, 0)' && !element.matches(discParts))
      add('glyph', `a disc of its own, ${box.width} px`, element);
  }
}

/** Runs in the page: closes the scan, the probes taken away, and returns its findings. */
function closeScan(): DriftFinding[] {
  const scan = window.__driftScan;
  scan?.probe.remove();
  document.querySelector('[data-drift-probes]')?.remove();
  delete window.__driftScan;
  return scan?.findings ?? [];
}

/**
 * Every breach of Grundlagen in the page's main region, measured against the probes that
 * tests/audit/support/drift/registry.ts placed in the page; they leave with the call.
 */
export async function grundlagenFindings(page: Page, glyphs: readonly string[]): Promise<DriftFinding[]> {
  // A colour mid-transition, as after a change of scheme, is no token yet: the scan waits for it to settle.
  // A cancelled transition paints nothing more, so a settled promise of either kind will do.
  await page.evaluate(async () => {
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished),
    );
  });
  let measured: DriftFinding[];
  try {
    const missing = await page.evaluate(openScan, 'main');
    if (missing) throw new Error(`Grundlagen cannot be measured: ${missing}.`);
    await page.evaluate(measureSizes, SIZED_PARTS);
    await page.evaluate(readTokens, { root: 'main', families: STATUS_FAMILIES });
    await page.evaluate(measureColours);
    await page.evaluate(measureLayersAndFades);
    await page.evaluate(measureGlyphs, { glyphs, statusHosts: STATUS_HOSTS, discParts: DISC_PARTS });
  } finally {
    measured = await page.evaluate(closeScan);
  }
  const crowded = (await page.evaluate(filledPrimaryActions)).filter(({ actions }) => actions.length > 1);
  const primary = crowded.map(
    ({ region, actions }): DriftFinding => ({
      rule: 'primary',
      found: `${actions.length} filled actions in ${region === 'main' ? 'the page' : 'a dialog'}`,
      where: actions.join(', '),
    }),
  );
  return [...measured, ...primary];
}
