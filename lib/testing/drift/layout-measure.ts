import type { Page } from '@playwright/test';
import type { DriftFinding } from './grundlagen';
import type { Arrangement, Nested } from './layouts';
import { SCOPE_ROOT } from './patterns';

// The picked layout on a rendered screen (#848, "No drift", rule 5). Each step runs alone in the page, so the
// steps share their helpers through the window, as the Grundlagen scan does. The scope root, main or the
// topmost open dialog, carries the mark lib/testing/drift/patterns.ts puts on it.
// 1. The root: the one part outermost in the scope root, as lib/testing/drift/patterns.ts found it.
// 2. Exactly the regions the layout names show. What shows of an element is its rect clipped by each ancestor
//    that hides its overflow without scrolling, and sideways by the viewport or the dialog; clipped to
//    nothing, it is hidden. Content below the fold, or in a scroll container that itself shows, scrolls into
//    view and shows.
// 3. Each region stands in the region the layout puts it in. 4. Rows stack, and a row runs left to right on
//    one line. Two regions compare in the scroll context they share: a scroll body holding both moves them
//    together, one holding only the one keeps its content inside it. So a list spilling out of its region
//    runs into the next row, while the same list in a scroll body stays inside.
//    A list's preview beside several rows stands right of each, starts at the top of the first and reaches the last.
//    It may end above the last row's end, as a short preview beside a long list does.
// 5. A docked region ends at the root's bottom; in main, such a root ends where main's content ends. In a
//    dialog the region reaches the content edge inside its ancestors' padding and borders.
// 6. A part nests in another only where the layout names it, once. One shown only while rows are selected
//    shows exactly then. A floating one covers none of its region's content, its own scroll bodies and the
//    page scrolled to their ends, and stays within the region's width and the viewport.
// 7. Each registry part the layout names for a region renders inside it, visible: the picked design's
//    components, not text in their place.

type Box = { left: number; top: number; right: number; bottom: number };
/** One step from a part to a part nested in it: the region it stands in and its pattern. */
type Step = { region: string; pattern: string };
type LayoutHelpers = {
  root: Element;
  /** The edge docked regions end at. */
  floor: (region: Element) => number;
  /**
   * What shows of an element: its rect clipped by each ancestor that hides its overflow and, sideways, by the
   * frame. A scroll container hides nothing, for its content scrolls into view, unless it stands inside
   * `within`: the root's scroll bodies hold their content. Clipped to nothing, it is hidden.
   */
  box: (element: Element, within?: Element) => Box | null;
  /**
   * What shows of an element and of everything in it, in the scroll context `within`: content that spills
   * out of a region counts as its.
   */
  extent: (element: Element, within: Element) => Box | null;
  /** What shows of two regions in the scroll context they share, or null while one of them shows nowhere. */
  pair: (first: Element, then: Element) => [Box, Box] | null;
  /** The part at `path`: each step the region a nested part stands in and its pattern. */
  partAt: (path: readonly Step[]) => Element | undefined;
  /** The shown regions a part marks itself, by name. */
  regions: (part: Element) => Map<string, Element[]>;
  /** The region of `part` that holds `element`, or null at the part's top. */
  regionAround: (part: Element, element: Element) => string | null;
  /** The shown parts nested in `part`, without `section` and `page-tabs`, which sit in any region. */
  nestedParts: (part: Element) => Element[];
  problems: string[];
};
declare global {
  interface Window {
    __driftLayout?: LayoutHelpers;
  }
}

/** Runs in the page: finds the root and opens the helpers, or says why it cannot. */
function openLayout({ pattern, root: mark }: { pattern: string; root: string }): string | null {
  const shown = { opacityProperty: true, visibilityProperty: true };
  const container = document.querySelector(mark);
  if (!container) return 'no scope to measure';
  const layer = container.tagName !== 'MAIN';
  // The caller made sure the part stands alone in the scope (outermostPatterns), so the first is the root; a
  // dialog's part is the dialog itself.
  const root = container.matches('[data-pattern]') ? container : container.querySelector('[data-pattern]');
  if (!root || root.getAttribute('data-pattern') !== pattern) return `no ${pattern} root`;
  const frame = layer ? container.getBoundingClientRect() : new DOMRect(0, 0, innerWidth, innerHeight);
  const scrolls = (overflow: string): boolean => overflow === 'auto' || overflow === 'scroll';
  const box = (element: Element, within?: Element): Box | null => {
    if (!element.checkVisibility(shown)) return null;
    let { left, top, right, bottom } = element.getBoundingClientRect();
    // Past a scroll container on an axis, the element scrolls into view, so nothing above it clips that axis.
    let freeX = false;
    let freeY = false;
    for (let at = element.parentElement; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      const outer = at.getBoundingClientRect();
      const inBody = at !== within && within?.contains(at) === true;
      if (!freeX && style.overflowX !== 'visible' && (inBody || !scrolls(style.overflowX))) {
        left = Math.max(left, outer.left + at.clientLeft);
        right = Math.min(right, outer.left + at.clientLeft + at.clientWidth);
      }
      if (!freeY && style.overflowY !== 'visible' && (inBody || !scrolls(style.overflowY))) {
        top = Math.max(top, outer.top + at.clientTop);
        bottom = Math.min(bottom, outer.top + at.clientTop + at.clientHeight);
      }
      const freesX: boolean = !freeX && !inBody && scrolls(style.overflowX);
      const freesY: boolean = !freeY && !inBody && scrolls(style.overflowY);
      // Content scrolls into view only where the scroll container itself shows.
      if ((freesX || freesY) && !box(at)) return null;
      freeX ||= freesX;
      freeY ||= freesY;
    }
    const edges = {
      left: Math.round(freeX ? left : Math.max(left, frame.left)),
      top: Math.round(top),
      right: Math.round(freeX ? right : Math.min(right, frame.right)),
      bottom: Math.round(bottom),
    };
    return edges.right > edges.left && edges.bottom > edges.top ? edges : null;
  };
  const extent = (element: Element, within: Element): Box | null =>
    [element, ...element.querySelectorAll('*')].reduce<Box | null>((union, inner) => {
      const edges = box(inner, within);
      if (!edges || !union) return union ?? edges;
      return {
        left: Math.min(union.left, edges.left),
        top: Math.min(union.top, edges.top),
        right: Math.max(union.right, edges.right),
        bottom: Math.max(union.bottom, edges.bottom),
      };
    }, null);
  const rootBottom = Math.round(root.getBoundingClientRect().bottom);
  const problems: string[] = [];
  const unopened = (): never => {
    throw new Error('The layout check has not opened its parts.');
  };
  window.__driftLayout = {
    root,
    floor: () => rootBottom,
    box,
    extent,
    regions: unopened,
    regionAround: unopened,
    nestedParts: unopened,
    pair: unopened,
    partAt: unopened,
    problems,
  };
  return null;
}

/**
 * In main the root fills the available content and regions dock to that root.
 * In a layer, follow each docked region's own wrappers up to the dialog.
 */
function checkRootFill(mark: string): void {
  const helpers = window.__driftLayout;
  if (!helpers) throw new Error('The layout check is not open.');
  const { root, problems } = helpers;
  const container = document.querySelector(mark);
  if (!container) throw new Error('The layout scope disappeared.');
  const contentBottom = (element: Element): number => {
    let bottom = container.getBoundingClientRect().bottom;
    for (let at = element.parentElement; at; at = at === container ? null : at.parentElement) {
      const style = getComputedStyle(at);
      bottom -= parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
    }
    return Math.round(bottom);
  };
  if (container.tagName !== 'MAIN') {
    helpers.floor = contentBottom;
    return;
  }
  const floor = contentBottom(root);
  const rootBottom = Math.round(root.getBoundingClientRect().bottom);
  if (rootBottom !== floor)
    problems.push(
      `${root.getAttribute('data-pattern')}: the root ends at ${rootBottom} px, not at the bottom of main's content, ${floor} px`,
    );
}

/** Runs in the page: how a part's regions and nested parts are found. */
function openParts(): void {
  const helpers = window.__driftLayout;
  if (!helpers) throw new Error('The layout check is not open.');
  /** The part an element belongs to: a nested part's root belongs to the part around it. */
  const ownerOf = (element: Element): Element | null =>
    (element.hasAttribute('data-pattern') ? element.parentElement : element)?.closest('[data-pattern]') ??
    null;
  helpers.regions = (part) => {
    const found = new Map<string, Element[]>();
    for (const region of part.querySelectorAll('[data-pattern-region]')) {
      const name = region.getAttribute('data-pattern-region') ?? '';
      if (ownerOf(region) === part && helpers.box(region))
        found.set(name, [...(found.get(name) ?? []), region]);
    }
    return found;
  };
  helpers.regionAround = (part, element) => {
    for (let at = element.parentElement; at && at !== part; at = at.parentElement)
      if (at.hasAttribute('data-pattern-region') && ownerOf(at) === part)
        return at.getAttribute('data-pattern-region');
    return null;
  };
  // A section or page tabs sit in any region: a part nested in one belongs to the part around it.
  const wraps = (element: Element): boolean =>
    ['section', 'page-tabs'].includes(element.getAttribute('data-pattern') ?? '');
  const hostOf = (element: Element): Element | null => {
    let at = ownerOf(element);
    while (at && wraps(at)) at = ownerOf(at);
    return at;
  };
  helpers.nestedParts = (part) =>
    [...part.querySelectorAll('[data-pattern]')].filter(
      (inner) => !wraps(inner) && hostOf(inner) === part && helpers.box(inner) !== null,
    );
  // Two regions compare in the scroll context they share: a scroll body holding both moves them together, one
  // holding only the one keeps its content inside it.
  // A region scrolled out of view stands where its scroll body shows.
  const reach = (element: Element, shared: Element): Box | null => {
    const edges = helpers.extent(element, shared);
    if (edges) return edges;
    for (let at = element.parentElement; at && at !== shared; at = at.parentElement) {
      const style = getComputedStyle(at);
      if ([style.overflowX, style.overflowY].some((overflow) => overflow === 'auto' || overflow === 'scroll'))
        return reach(at, shared);
    }
    return null;
  };
  const body = helpers.root.querySelector('[data-pattern-region="original"]')?.closest('[data-page-body]');
  helpers.pair = (first, then) => {
    let shared = first.parentElement;
    while (shared && !shared.contains(then)) shared = shared.parentElement;
    if (!shared) return null;
    // Measure the comparison before the header or facts pin. Only the submit
    // needs the end of the form, where even the last field must clear it.
    const facts =
      body && then.matches('form > [data-pattern-region="actions"]')
        ? then.closest('[data-pattern-region="facts"]')
        : null;
    const scroll = facts && getComputedStyle(facts).overflowY === 'auto' ? facts : body;
    const start = scroll?.scrollTop;
    try {
      if (scroll && facts)
        scroll.scrollTop += shared.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom;
      else if (scroll && start) scroll.scrollTop = 0;
      const a = reach(first, shared);
      const b = reach(then, shared);
      return a && b ? [a, b] : null;
    } finally {
      if (scroll && start !== undefined) scroll.scrollTop = start;
    }
  };
  helpers.partAt = (path) =>
    path.reduce<Element | undefined>(
      (part, step) =>
        part &&
        helpers
          .nestedParts(part)
          .find(
            (inner) =>
              inner.getAttribute('data-pattern') === step.pattern &&
              helpers.regionAround(part, inner) === step.region,
          ),
      helpers.root,
    );
}

type Rows = Arrangement<string>['rows'];
type PartCheck = { path: Step[]; arrangement: Arrangement<string> };

/** Runs in the page: one part's regions, their parents, rows and docked regions. */
function checkPart({ path, arrangement }: PartCheck): void {
  const helpers = window.__driftLayout;
  if (!helpers) throw new Error('The layout check is not open.');
  const { pair, regions, regionAround, problems, floor } = helpers;
  const part = helpers.partAt(path);
  if (!part) return;
  const name = part.getAttribute('data-pattern');
  const add = (problem: string): number => problems.push(`${name}: ${problem}`);
  const shown = regions(part);
  const lists: [string | null, Rows][] = [
    [null, arrangement.rows],
    ...Object.entries(arrangement.inside ?? {}).map(([parent, rows]): [string, Rows] => [parent, rows ?? []]),
  ];
  const named = [
    ...lists.flatMap(([parent, rows]) => rows.flat().map((region) => ({ region, parent }))),
    ...(arrangement.detailBeside ? [{ region: 'detail', parent: null }] : []),
    ...(arrangement.fieldTracks ? [{ region: arrangement.fieldTracks.right, parent: null }] : []),
  ];
  for (const [region, elements] of shown) {
    if (elements.length > 1) add(`${region} shows ${elements.length} times`);
    if (!named.some((entry) => entry.region === region))
      add(`${region} shows, but the layout does not name it`);
  }
  for (const { region, parent } of named) {
    const element = shown.get(region)?.[0];
    const around = element ? regionAround(part, element) : null;
    if (!element) add(`${region} is named, but does not show`);
    else if (around !== parent)
      add(`${region} stands in ${around ?? 'the top'}, not in ${parent ?? 'the top'}`);
  }
  for (const [parent, rows] of lists) {
    const placed = rows.map((row) =>
      (typeof row === 'string' ? [row] : row).flatMap((region) => {
        const element = shown.get(region)?.[0];
        return element ? [{ region, element }] : [];
      }),
    );
    // On a comparison the two outer tracks span subsequent rows of work.
    const spanning =
      name === 'record-page' && !parent && shown.has('original')
        ? placed.find((row) => row.length > 1 && row.some(({ region }) => region === 'facts'))
        : undefined;
    placed.forEach((row, index) =>
      row.forEach((entry, at) => {
        const earlier = placed.slice(0, index).flat();
        if (
          earlier.some((above) => {
            const edges = pair(above.element, entry.element);
            if (!edges) return false;
            if (spanning?.includes(above)) {
              if (above.region === 'facts') return edges[1].left < edges[0].right;
              if (above.region === 'side') return edges[1].right > edges[0].left;
            }
            return edges[1].top < edges[0].bottom;
          })
        )
          add(`${entry.region} starts above the end of the row before it in ${parent ?? 'the top'}`);
        const before = row[at - 1];
        const edges = before ? pair(before.element, entry.element) : null;
        if (before && edges && edges[1].left < edges[0].right)
          add(`${entry.region} starts left of the end of ${before.region}`);
        for (const other of row.slice(0, at)) {
          const both = pair(other.element, entry.element);
          if (both && (both[1].top >= both[0].bottom || both[1].bottom <= both[0].top))
            add(`${entry.region} does not share a row with ${other.region}`);
        }
      }),
    );
  }
  for (const region of arrangement.docked ?? []) {
    const element = shown.get(region)?.[0];
    if (!element) continue;
    const bottom = Math.round(element.getBoundingClientRect().bottom);
    const expected = floor(element);
    if (bottom !== expected) add(`${region} ends at ${bottom} px, not at the root's bottom, ${expected} px`);
  }
}

/** Runs in the page. The strip and both work tracks are siblings. Material is
 * also on the work tab, but outside this grid, below facts. */
function checkFieldTracks(arrangement: Arrangement<string>): void {
  const helpers = window.__driftLayout;
  if (!helpers) throw new Error('The layout check is not open.');
  const { root, box, problems } = helpers;
  const shown = helpers.regions(root);
  const main = shown.get('main')?.[0];
  const side = shown.get('side')?.[0];
  const facts = shown.get('facts')?.[0];
  // checkPart reports missing or repeated regions.
  if (!main?.parentElement || !side || !facts) return;
  const add = (message: string) => problems.push(`record-page: ${message}`);
  const loading = arrangement.components?.main?.includes('skeleton');
  const visible = (elements: HTMLCollection | NodeListOf<Element>) =>
    [...elements].filter((element) => box(element));
  const strips = visible(
    main.querySelectorAll(loading ? '[data-slot="skeleton"]' : '[data-slot="tabs-list"]'),
  );
  const tracks = visible(main.parentElement.children).filter(
    (element) =>
      element !== side && element.matches(loading ? '[data-slot="skeleton"]' : '[data-field-tab="work"]'),
  );
  const steps = tracks[0];
  if (strips.length !== 1) add('main needs one visible strip');
  const sections = steps ? visible(steps.children) : [];
  const evidence = visible(side.children);
  if (tracks.length !== 1 || !steps || (!loading && !sections.length))
    add('expected one populated steps track below main');
  if (!loading && evidence.length < 2) add('side needs photos and proofs');
  const strip = strips[0] && box(strips[0]);
  const left = steps && box(steps);
  const right = box(side);
  const visit = box(facts);
  if (!strip || !left || !right || !visit) return;
  if (strip.top !== visit.top || strip.right > visit.left)
    add('facts must start beside the strip on the right');
  if (strip.left !== left.left || strip.right !== right.right) add('the strip must span both work tracks');
  if (left.top < strip.bottom || right.top !== left.top)
    add('steps and side must start together below the strip');
  if (left.right > right.left || left.right - left.left !== right.right - right.left)
    add('steps and side must stand left to right in equal tracks');
  const outside = (track: Box, element: Element) => {
    const bounds = box(element);
    return bounds && (bounds.left < track.left || bounds.right > track.right || bounds.top < track.top);
  };
  if (
    sections.some((section) => outside(left, section)) ||
    evidence.some((section) => outside(right, section))
  )
    add('work content must stay in its track');
}

/** Runs in the page: the preview beside several rows, right of them, from the first one's top into the last. */
function checkBeside({ path, arrangement }: PartCheck): void {
  const helpers = window.__driftLayout;
  if (!helpers) throw new Error('The layout check is not open.');
  const part = helpers.partAt(path);
  const spanned = arrangement.detailBeside;
  if (!part || !spanned) return;
  const shown = helpers.regions(part);
  // A preview that does not show is reported by checkPart.
  const detail = shown.get('detail')?.[0];
  if (!detail) return;
  const add = (problem: string): number =>
    helpers.problems.push(`${part.getAttribute('data-pattern')}: detail ${problem}`);
  const rows = arrangement.rows
    .map((row) => [row].flat())
    .filter((row) => row.some((name) => spanned.includes(name)))
    .map((row) =>
      row.flatMap((name) => {
        const region = shown.get(name)?.[0];
        const edges = region ? helpers.pair(region, detail) : null;
        return edges ? [{ name, top: edges[0].top, right: edges[0].right, beside: edges[1] }] : [];
      }),
    );
  for (const { name, right, beside } of rows.flat())
    if (beside.left < right) add(`starts left of the end of ${name}`);
  const first = rows[0]?.toSorted((a, b) => a.top - b.top)[0];
  if (first && first.beside.top !== first.top)
    add(`starts at ${first.beside.top} px, not at the top of the rows beside it, ${first.top} px`);
  const last = rows.at(-1)?.toSorted((a, b) => a.top - b.top)[0];
  if (last && last.beside.bottom <= last.top)
    add(`ends at ${last.beside.bottom} px, above ${last.name}, ${last.top} px`);
}

/** Runs in the page: each registry part the layout names for a region renders in it, visible. */
function checkComponents({ path, arrangement }: PartCheck): void {
  const helpers = window.__driftLayout;
  if (!helpers) throw new Error('The layout check is not open.');
  const part = helpers.partAt(path);
  if (!part) return;
  const shown = helpers.regions(part);
  for (const [region, slots = []] of Object.entries(arrangement.components ?? {})) {
    // A region that does not show is reported by checkPart.
    const holder = shown.get(region)?.[0];
    if (!holder) continue;
    // A part belongs to the innermost region of this part around it, or that it holds: a part in the chats
    // inside the conversation, or the chats' holder itself, is the chats'. The holder can be the part itself,
    // as DialogBody carries the body region.
    const holders = new Map(
      [...shown].flatMap(([name, elements]) => elements.map((element) => [element, name])),
    );
    const dock = arrangement.docked?.includes(region) ? holder.getBoundingClientRect() : null;
    const drawn = (element: Element): boolean =>
      (holders.get(element) ?? helpers.regionAround(part, element)) === region &&
      // A fixed child escapes overflow clipping and can cover the clock beside a second, in-bounds control.
      (dock
        ? element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        : helpers.box(element) !== null);
    const insideDock = (element: Element): boolean => {
      if (!dock) return true;
      const box = element.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.height > 0 &&
        box.top >= dock.top &&
        box.bottom <= dock.bottom &&
        box.left >= dock.left &&
        box.right <= dock.right
      );
    };
    for (const slot of slots) {
      const selector = `[data-slot="${slot}"]`;
      const candidates = [
        ...(holder.matches(selector) ? [holder] : []),
        ...holder.querySelectorAll(selector),
      ];
      const visible = candidates.filter(drawn);
      if (arrangement.fieldTracks && region === 'next' && visible.length > 1)
        helpers.problems.push(`record-page: next shows ${visible.length} actions`);
      if (!visible.length || !visible.every(insideDock))
        helpers.problems.push(`${part.getAttribute('data-pattern')}: ${slot} does not render in ${region}`);
    }
  }
}

type NestedCheck = { path: Step[]; nested: Partial<Record<string, Nested>>; selected: boolean };

/** Runs in the page: parts nested only where and when the layout names them, and floating ones covering nothing. */
function checkNesting({ path, nested, selected }: NestedCheck): void {
  const helpers = window.__driftLayout;
  if (!helpers) throw new Error('The layout check is not open.');
  const { box, regionAround, problems, root } = helpers;
  const host = helpers.partAt(path);
  if (!host) return;
  const inners = helpers.nestedParts(host);
  for (const inner of inners) {
    const region = regionAround(host, inner);
    const named = region ? nested[region] : undefined;
    const pattern = inner.getAttribute('data-pattern');
    if (named?.pattern !== pattern || (named.when === 'selected' && !selected))
      problems.push(
        `${pattern} shows nested in ${region ?? 'the top'}, where the layout names no ${pattern}`,
      );
  }
  for (const [region, named] of Object.entries(nested)) {
    if (!named) continue;
    const matching = inners.filter(
      (candidate) =>
        candidate.getAttribute('data-pattern') === named.pattern && regionAround(host, candidate) === region,
    );
    const inner = matching[0];
    if (matching.length > 1) problems.push(`${named.pattern} shows ${matching.length} times in ${region}`);
    if (!inner && (named.when !== 'selected' || selected))
      problems.push(`${named.pattern} does not show in ${region}`);
    const holder = helpers.regions(host).get(region)?.[0];
    if (inner && holder && named.floats) checkFloat(inner, holder);
  }

  function checkFloat(inner: Element, holder: Element): void {
    const name = inner.getAttribute('data-pattern');
    const region = holder.getAttribute('data-pattern-region');
    // Scrolled to its end, its scroll bodies' and the page's included, the region's content still ends above
    // the floating part.
    const scrollers = [...holder.querySelectorAll('*'), holder, ...ancestors(holder)].filter(
      (at) => !inner.contains(at) && at.scrollHeight > at.clientHeight,
    );
    const before = scrollers.map((scroller) => scroller.scrollTop);
    for (const scroller of scrollers) scroller.scrollTop = scroller.scrollHeight;
    const floating = box(inner);
    const covered = [...holder.querySelectorAll('*')].filter((element) => {
      const edges = !inner.contains(element) && ownContent(element) ? box(element, root) : null;
      return (
        floating !== null &&
        edges !== null &&
        edges.left < floating.right &&
        edges.right > floating.left &&
        edges.top < floating.bottom &&
        edges.bottom > floating.top
      );
    });
    if (covered.length > 0)
      problems.push(
        `the floating ${name} covers ${covered.length} elements of ${region}, scrolled to its end`,
      );
    const rect = inner.getBoundingClientRect();
    const bounds = holder.getBoundingClientRect();
    if (Math.round(rect.left) < Math.round(bounds.left) || Math.round(rect.right) > Math.round(bounds.right))
      problems.push(`the floating ${name} leaves the width of ${region}`);
    if (Math.round(rect.top) < 0 || Math.round(rect.bottom) > innerHeight)
      problems.push(`the floating ${name} leaves the viewport`);
    scrollers.forEach((scroller, index) => {
      scroller.scrollTop = before[index] ?? 0;
    });
  }
  function ownContent(element: Element): boolean {
    const text = [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    );
    return text || element.childElementCount === 0;
  }
  function ancestors(element: Element): Element[] {
    return element.parentElement ? [element.parentElement, ...ancestors(element.parentElement)] : [];
  }
}

/** Runs in the page: closes the check and returns its problems. */
function closeLayout(): string[] {
  const problems = window.__driftLayout?.problems ?? [];
  delete window.__driftLayout;
  return problems;
}

/** Whether an arrangement docks a region, its nested parts' included. */
const docksAnything = (arrangement: Arrangement<string>): boolean =>
  (arrangement.docked?.length ?? 0) > 0 ||
  Object.values(arrangement.nested ?? {}).some((part) => part !== undefined && docksAnything(part));

/**
 * Every way the layout in the scope root (lib/testing/drift/patterns.ts) differs from `arrangement`, the
 * screen's layout at this width. `selected` says the capture has rows selected.
 */
export async function layoutFindings(
  page: Page,
  {
    pattern,
    arrangement,
    selected,
  }: { pattern: string; arrangement: Arrangement<string>; selected: boolean },
): Promise<DriftFinding[]> {
  let problems: string[];
  try {
    const missing = await page.evaluate(openLayout, { pattern, root: SCOPE_ROOT });
    if (missing) return [{ rule: 'layout', found: missing, where: pattern }];
    if (docksAnything(arrangement)) await page.evaluate(checkRootFill, SCOPE_ROOT);
    await page.evaluate(openParts);
    await checkTree(page, [], arrangement, selected);
    if (arrangement.fieldTracks) await page.evaluate(checkFieldTracks, arrangement);
  } finally {
    problems = await page.evaluate(closeLayout);
  }
  return problems.map((found) => ({ rule: 'layout', found, where: pattern }));
}

async function checkTree(
  page: Page,
  path: Step[],
  arrangement: Arrangement<string>,
  selected: boolean,
): Promise<void> {
  await page.evaluate(checkPart, { path, arrangement });
  await page.evaluate(checkBeside, { path, arrangement });
  await page.evaluate(checkComponents, { path, arrangement });
  const nested = arrangement.nested ?? {};
  await page.evaluate(checkNesting, { path, nested, selected });
  for (const [region, part] of Object.entries(nested))
    if (part && (part.when !== 'selected' || selected))
      await checkTree(page, [...path, { region, pattern: part.pattern }], part, selected);
}
