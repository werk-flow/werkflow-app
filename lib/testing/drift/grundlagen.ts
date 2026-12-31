import type { Page } from '@playwright/test';
import { settleTransitions } from '../scheme';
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

export type DriftRule = 'size' | 'type' | 'colour' | 'glyph' | 'primary' | 'layout' | 'font';

/** A breach: its rule, what it found (without the screen's words, so equal breaches read the same), and where. */
export type DriftFinding = { rule: DriftRule; found: string; where: string };

/** What makes the size of a part. */
export type Measure = 'height' | 'box' | 'font' | 'radius' | 'gap' | 'glyph';

/** A part in one size, and the words of the first that has it. */
export type PartSize = { part: string; size: string; where: string };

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
} as const satisfies Record<string, readonly Measure[]>;

/** Where a status colour may stand: it carries the state of the block around it. */
const STATUS_HOSTS = [
  '[data-slot="badge"]',
  '[data-slot="marker"]',
  '[data-slot="button"]',
  '[data-slot="section-error"]',
  '[data-slot="held-error"]',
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
  /** The visible elements under the root, open shadow roots included, the probes left out. */
  elements: Element[];
  probes: Element;
  add: (rule: DriftRule, found: string, element: Element) => void;
  /** Names an element by its words, or by its label or part when it shows none. */
  where: (element: Element) => string;
  px: (value: string) => number;
  /** Stays in the page while the scan runs: a detached element has no computed style. */
  probe: HTMLElement;
  inner: HTMLElement;
  /** A colour as four numbers in sRGB, whatever its notation (rgb, oklab, color-mix); null when unreadable. */
  rgba: (value: string) => number[] | null;
  /** A token of this theme: text at full strength, a fill or a line at any. An unreadable colour is none. */
  isToken: (colour: string, full: boolean) => boolean;
  /** A status colour at any strength, whatever its notation. */
  isStatus: (colour: string) => boolean;
  /** A colour, a shadow or a gradient is ours to fade or filter only when a registry or page part sets it. */
  isPart: (element: Element) => boolean;
  /** The generated parts an element paints: shown, with content; `text` when the content is words. */
  generated: (element: Element) => { pseudo: string; style: CSSStyleDeclaration; text: boolean }[];
  /** True when the element shows text of its own: a text node, or the value of a field. */
  hasText: (element: Element) => boolean;
  text: number[][];
  painted: number[][];
  steps: Set<number>;
  statusTones: number[][];
};
declare global {
  interface Window {
    __driftScan?: DriftScan;
    /** The size of a part in words, from what makes it. */
    __driftSize?: (element: Element, measures: readonly Measure[]) => string;
  }
}

/** Runs in the page: opens the scan, or says what is missing. Only the rules need the probes. */
function openScan({ root, probed }: { root: string; probed: boolean }): string | null {
  const scope = document.querySelector(root);
  const placed = document.querySelector('[data-drift-probes]');
  if (!scope || (probed && !placed)) return `no ${scope ? 'probes' : root} to measure`;
  const probes = placed ?? document.createElement('div');
  const findings: DriftFinding[] = [];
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
  const statusTones: number[][] = [];
  const near = (a: number[], b: number[], alpha: boolean): boolean =>
    [0, 1, 2].every((index) => Math.abs((a[index] ?? 0) - (b[index] ?? 0)) <= 1.5) &&
    (!alpha || Math.abs((a[3] ?? 1) - (b[3] ?? 1)) <= 0.01);
  const known = new Map<string, boolean>();
  const where = (element: Element): string => {
    const words = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const name = element.getAttribute('aria-label') ?? element.getAttribute('data-slot') ?? '';
    return `${element.tagName.toLowerCase()} „${words || name}“`;
  };
  window.__driftScan = {
    findings,
    elements: [],
    probes,
    add: (rule, found, element) => findings.push({ rule, found, where: where(element) }),
    where,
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
    isStatus: (colour) => {
      const value = rgba(colour);
      return value !== null && (value[3] ?? 1) > 0 && statusTones.some((tone) => near(value, tone, false));
    },
    isPart: (element) => element.matches('[data-slot],[data-pattern],[data-pattern-region]'),
    generated: (element) =>
      ['::before', '::after'].flatMap((pseudo) => {
        const style = getComputedStyle(element, pseudo);
        const shown = style.content !== 'none' && style.display !== 'none' && style.visibility === 'visible';
        return shown ? [{ pseudo, style, text: /^(["']).+\1$/.test(style.content) }] : [];
      }),
    hasText: (element) =>
      [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim(),
      ) ||
      // A field's value is text without a text node; a box or a slider shows none.
      (element instanceof HTMLTextAreaElement && element.value !== '') ||
      (element instanceof HTMLSelectElement && element.value !== '') ||
      (element instanceof HTMLInputElement &&
        element.value !== '' &&
        !['checkbox', 'radio', 'range', 'color', 'file', 'hidden', 'image'].includes(element.type)),
    text,
    painted,
    steps: new Set(),
    statusTones,
  };
  return null;
}

/** Runs in the page: the visible elements under `root`, through open shadow roots, the probes left out. */
function collectElements(root: string): void {
  const scan = window.__driftScan;
  const scope = document.querySelector(root);
  if (!scan || !scope) throw new Error('The drift scan is not open.');
  const visible = { opacityProperty: true, visibilityProperty: true };
  // An element without a box (display: contents) shows its own text where its nearest boxed ancestor shows.
  const boxedAncestor = (element: Element): Element | null => {
    for (let at = element.parentElement; at; at = at.parentElement)
      if (getComputedStyle(at).display !== 'contents') return at;
    return null;
  };
  const shown = (node: ChildNode): boolean => {
    if (node.nodeType !== Node.TEXT_NODE || !(node.textContent ?? '').trim()) return false;
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    return text.width > 0 && text.height > 0;
  };
  // A line of one pixel is painted too.
  const seen = (element: Element): boolean => {
    const box = element.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) return element.checkVisibility(visible);
    // An empty host still paints what its generated parts draw, such as a positioned ::after.
    if (scan.generated(element).length > 0) return element.checkVisibility(visible);
    const style = getComputedStyle(element);
    return (
      style.display === 'contents' &&
      style.visibility === 'visible' &&
      (boxedAncestor(element)?.checkVisibility(visible) ?? false) &&
      [...element.childNodes].some(shown)
    );
  };
  const all = (from: ParentNode): Element[] =>
    [...from.querySelectorAll('*')].flatMap((element) =>
      element.shadowRoot ? [element, ...all(element.shadowRoot)] : [element],
    );
  scan.elements = [scope, ...all(scope)].filter(
    (element) => !element.closest('[data-drift-probes]') && seen(element),
  );
}

/** Runs in the page: how a part's size reads, for the rule and for the list of the parts. */
function openSizes(): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { px } = scan;
  window.__driftSize = (element, measures) => {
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
}

/** Runs in the page: each sized part against the sizes its probes have, at this width and density. */
function measureSizes(parts: typeof SIZED_PARTS): void {
  const scan = window.__driftScan;
  const size = window.__driftSize;
  if (!scan || !size) throw new Error('The drift scan is not open.');
  const { elements, probes, add } = scan;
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
      const colour = getComputedStyle(inner).color;
      const value = colour === 'rgb(1, 2, 3)' ? null : rgba(colour);
      if (value) statusTones.push(value);
    }
  inner.style.color = '';
}

/** Runs in the page: text, a placeholder and generated text on a step of the type scale, in a text token. */
function measureText(): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, add, px, isToken, steps, generated, hasText } = scan;
  const lettering = (style: CSSStyleDeclaration, part: string, element: Element): void => {
    if (!steps.has(px(style.fontSize))) add('type', `${part}text at ${px(style.fontSize)} px`, element);
    for (const colour of new Set([style.color, style.getPropertyValue('-webkit-text-fill-color')]))
      if (colour && !isToken(colour, true)) add('colour', `${part}text ${colour}`, element);
  };
  for (const element of elements) {
    const style = getComputedStyle(element);
    if (hasText(element)) lettering(style, '', element);
    if (
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
      element.placeholder &&
      !element.value
    )
      lettering(getComputedStyle(element, '::placeholder'), 'placeholder ', element);
    for (const part of generated(element)) if (part.text) lettering(part.style, `${part.pseudo} `, element);
    if (style.display === 'list-item' && style.listStyleType !== 'none')
      lettering(getComputedStyle(element, '::marker'), '::marker ', element);
    if (element instanceof SVGSVGElement && !isToken(style.color, true))
      add('colour', `icon ${style.color}`, element);
  }
}

/** Runs in the page: every fill, line and shape of an element and its generated parts in a token. */
function measureSurfaces(): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, add, isToken } = scan;
  const surface = (style: CSSStyleDeclaration, part: string, element: Element): void => {
    if (!isToken(style.backgroundColor, false))
      add('colour', `${part}fill ${style.backgroundColor}`, element);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const colour = style.getPropertyValue(`border-${side}-color`);
      if (
        parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
        style.getPropertyValue(`border-${side}-style`) !== 'none' &&
        !isToken(colour, false)
      )
        add('colour', `${part}border ${colour}`, element);
    }
    if (
      style.outlineStyle !== 'none' &&
      parseFloat(style.outlineWidth) > 0 &&
      !isToken(style.outlineColor, false)
    )
      add('colour', `${part}outline ${style.outlineColor}`, element);
    if (style.textDecorationLine !== 'none' && !isToken(style.textDecorationColor, false))
      add('colour', `${part}underline ${style.textDecorationColor}`, element);
  };
  for (const element of elements) {
    const style = getComputedStyle(element);
    surface(style, '', element);
    for (const part of scan.generated(element)) surface(part.style, `${part.pseudo} `, element);
    if (!(element instanceof SVGGeometryElement || element instanceof SVGTextContentElement)) continue;
    for (const [kind, value] of [
      ['fill', style.fill],
      ['stroke', style.stroke],
    ]) {
      // A paint server, such as an SVG gradient, paints in the colours of its stops.
      const server = /^url\("?#([^")]+)"?\)/.exec(value ?? '')?.[1];
      const stops = server ? [...(document.getElementById(server)?.querySelectorAll('stop') ?? [])] : [];
      const colours = server ? stops.map((stop) => getComputedStyle(stop).stopColor) : [value ?? 'none'];
      if (server && stops.length === 0) add('colour', `${kind} ${value} not measured`, element);
      for (const colour of colours)
        if (colour !== 'none' && !isToken(colour, false)) add('colour', `${kind} ${colour}`, element);
    }
  }
}

/** Runs in the page: shadows, gradients and border images in tokens; filters and blends only on parts. */
function measureLayers(): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, add, isToken, isPart } = scan;
  // Compare whole shadows, never add their individual colours to the palette.
  // Tailwind prepends transparent zero shadows for its unused ring and inset layers.
  const shadows = new Set(
    Array.from(
      scan.probes.querySelectorAll('[data-shadow-token]'),
      (node) => getComputedStyle(node).boxShadow,
    ),
  );
  const emptyRings = /^(?:rgba\(0, 0, 0, 0\) 0px 0px 0px 0px, )+/;
  const colours = /(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g;
  // What is left of a layer once its colours are out: any function but a gradient, an image or a length is unmeasured.
  const measurable = /^(?:repeating-)?(?:linear|radial|conic)-gradient$|^url$|^calc$/;
  const unmeasured = (rest: string): boolean =>
    [...rest.matchAll(/([a-z][a-z-]*)\(/g)].some(([, name]) => !measurable.test(name ?? ''));
  for (const element of elements)
    for (const { pseudo, style } of [
      { pseudo: '', style: getComputedStyle(element) },
      ...scan.generated(element),
    ]) {
      const part = pseudo ? `${pseudo} ` : '';
      for (const layer of [
        shadows.has(style.boxShadow.replace(emptyRings, '')) ? 'none' : style.boxShadow,
        style.textShadow,
        style.backgroundImage,
        style.borderImageSource,
      ]) {
        for (const colour of layer.match(colours) ?? [])
          if (!isToken(colour, false)) add('colour', `${part}shadow or gradient ${colour}`, element);
        if (unmeasured(layer.replace(colours, '')))
          add('colour', `${part}shadow or gradient not measured: ${layer.slice(0, 60)}`, element);
      }
      // A filter or a blend repaints what lies under it in colours of its own.
      for (const [kind, value, plain] of [
        ['filter', style.filter, 'none'],
        ['backdrop filter', style.backdropFilter, 'none'],
        ['blend', style.mixBlendMode, 'normal'],
      ])
        if (value !== plain && !isPart(element)) add('colour', `${part}${kind} ${value}`, element);
    }
}

/** Runs in the page: text and icons at full strength, faded only by a registry part or the icon step. */
function measureFades(): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, add, isPart, generated, hasText } = scan;
  // Opacity fades text as a lighter colour would: only a registry or page part sets it, such as a disabled button.
  // An icon may fade to the registry's one icon step, on itself (the select triggers' chevrons, components/ui/).
  const allowed = (at: Element, faded: Element): boolean =>
    isPart(at) || (at === faded && faded instanceof SVGSVGElement && getComputedStyle(at).opacity === '0.5');
  for (const element of elements) {
    const words = generated(element).filter((part) => part.text);
    // Generated text fades with its own opacity too.
    for (const { pseudo, style } of words)
      if (parseFloat(style.opacity) < 1 && !isPart(element))
        add('colour', `${pseudo} text faded to ${style.opacity}`, element);
    const ownText = hasText(element) || words.length > 0;
    if (!ownText && !(element instanceof SVGSVGElement)) continue;
    for (let at: Element | null = element; at && at !== document.body; at = at.parentElement)
      if (parseFloat(getComputedStyle(at).opacity) < 1 && !allowed(at, element))
        add('colour', `${ownText ? 'text' : 'icon'} faded to ${getComputedStyle(at).opacity}`, element);
  }
}

type GlyphRules = { glyphs: readonly string[]; statusHosts: string; discParts: string };

/** Runs in the page: icons from Grundlagen, status colours in their hosts, small discs from the registry. */
function measureGlyphs({ glyphs, statusHosts, discParts }: GlyphRules): void {
  const scan = window.__driftScan;
  if (!scan) throw new Error('The drift scan is not open.');
  const { elements, add, isStatus } = scan;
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
      const status = paint.find(isStatus);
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

type PartQuery = { part: string; measures: readonly Measure[]; selector: string };

/** Runs in the page: every size each part shows. */
function listSizes(parts: readonly PartQuery[]): PartSize[] {
  const scan = window.__driftScan;
  const size = window.__driftSize;
  if (!scan || !size) throw new Error('The drift scan is not open.');
  const { elements, where } = scan;
  return parts.flatMap(({ part, measures, selector }) => {
    const sizes = new Map<string, PartSize>();
    for (const element of elements.filter((shown) => shown.matches(selector))) {
      const found = size(element, measures);
      if (!sizes.has(found)) sizes.set(found, { part, size: found, where: where(element) });
    }
    return [...sizes.values()];
  });
}

/** Runs in the page: closes the scan, the probes taken away, and returns its findings. */
function closeScan(): DriftFinding[] {
  const scan = window.__driftScan;
  scan?.probe.remove();
  document.querySelector('[data-drift-probes]')?.remove();
  delete window.__driftScan;
  delete window.__driftSize;
  return scan?.findings ?? [];
}

/**
 * Every breach of Grundlagen in the selected page or dialog, measured against the probes that
 * tests/audit/support/drift/registry.ts placed in the page; they leave with the call.
 */
export async function grundlagenFindings(
  page: Page,
  glyphs: readonly string[],
  root: string,
): Promise<DriftFinding[]> {
  // A colour mid-transition, as after a change of scheme, is no token yet: the scan waits for it to settle.
  // A cancelled transition paints nothing more, so a settled promise of either kind will do.
  await settleTransitions(page);
  let measured: DriftFinding[];
  try {
    const missing = await page.evaluate(openScan, { root, probed: true });
    if (missing) throw new Error(`Grundlagen cannot be measured: ${missing}.`);
    await page.evaluate(collectElements, root);
    await page.evaluate(openSizes);
    await page.evaluate(measureSizes, SIZED_PARTS);
    await page.evaluate(readTokens, { root, families: STATUS_FAMILIES });
    await page.evaluate(measureText);
    await page.evaluate(measureSurfaces);
    await page.evaluate(measureLayers);
    await page.evaluate(measureFades);
    await page.evaluate(measureGlyphs, { glyphs, statusHosts: STATUS_HOSTS, discParts: DISC_PARTS });
  } finally {
    measured = await page.evaluate(closeScan);
  }
  const crowded = (await page.evaluate(filledPrimaryActions, root)).filter(
    ({ actions }) => actions.length > 1,
  );
  const primary = crowded.map(
    ({ region, actions }): DriftFinding => ({
      rule: 'primary',
      found: `${actions.length} filled actions in ${region === 'main' ? 'the page' : 'a dialog'}`,
      where: actions.join(', '),
    }),
  );
  return [...measured, ...primary];
}

/** The parts shown under `root` by size, on a screen of the app or a page of the design. */
export async function partSizes(page: Page, root: string, parts: readonly PartQuery[]): Promise<PartSize[]> {
  await settleTransitions(page);
  try {
    const missing = await page.evaluate(openScan, { root, probed: false });
    if (missing) throw new Error(`The parts cannot be measured: ${missing}.`);
    await page.evaluate(collectElements, root);
    await page.evaluate(openSizes);
    return await page.evaluate(listSizes, parts);
  } finally {
    await page.evaluate(closeScan);
  }
}
