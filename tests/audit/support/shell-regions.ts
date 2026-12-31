import { expect, type JSHandle, type Page } from '@playwright/test';

// How a visual reference splits an app page (docs/technical/standards-audit.md, "Keep accepted
// screens as visual references"). The page owns the main landmark. The app shell owns every element
// marked `data-app-shell`: the desktop rail, the phone's tab bar, the phone's search and report, and
// the clock dock. A capture always takes the whole viewport and lifts the other off (opacity 0), so a
// floating shell piece never hides the page beneath it, and paint of the page in the shell's place
// shows. The other side is never cropped, so each element's paint lies whole in one of the two
// pictures, up to the seam. An element that belongs to neither, such as a banner, stays in both
// pictures. What only the two together prove is measured here on every page: their boxes, the seams
// between them, what lies over what, and the entry the shell marks as current.

export type Region = 'page' | 'shell';

export const SHELL = '[data-app-shell]';

/** The elements of the other region. */
export const otherSide = (region: Region): string => (region === 'page' ? SHELL : 'main');

/** Runs `capture` and then undoes, in the page, what was changed for it. */
async function thenUndo(undo: JSHandle<() => void>, capture: () => Promise<void>): Promise<void> {
  try {
    await capture();
  } finally {
    await undo.evaluate((restore) => restore());
    await undo.dispose();
  }
}

/** Hides the other region while `capture` takes this one. */
export async function withOtherLifted(
  page: Page,
  region: Region,
  capture: () => Promise<void>,
): Promise<void> {
  const undo = await page.evaluateHandle((selector) => {
    const lifted = [...document.querySelectorAll<HTMLElement>(selector)].map(
      (element) => [element, element.style.opacity] as const,
    );
    for (const [element] of lifted) element.style.setProperty('opacity', '0', 'important');
    return () => {
      for (const [element, opacity] of lifted) element.style.opacity = opacity;
    };
  }, otherSide(region));
  await thenUndo(undo, capture);
}

/** One entry of the navigation on screen. */
type NavigationEntry = {
  href: string | null;
  current: boolean;
  /**
   * How it is drawn, except what its label decides: the colours, then the box with where symbol and
   * word lie in it, in quarters of a pixel.
   */
  look: string;
};

/** Runs in the page. */
export function navigationEntries(shell: string): NavigationEntry[] {
  return [...document.querySelectorAll(`${shell}[data-shell-region] a`)]
    .filter((link) => link.closest('nav') && link.checkVisibility())
    .map((link) => {
      const own = getComputedStyle(link);
      const box = link.getBoundingClientRect();
      const quarters = (value: number): number => Math.round(value * 4) / 4 + 0;
      // The phone centres symbol and word, so there a word's left edge follows from its width.
      const centred = own.flexDirection === 'column';
      const part = (element: Element): { paint: string; place: string } => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        let opacity = 1;
        for (let at: Element | null = element; at && at !== link; at = at.parentElement)
          opacity *= Number(getComputedStyle(at).opacity);
        const x = centred ? rect.left + rect.width / 2 - box.left - box.width / 2 : rect.left - box.left;
        return {
          paint: `${style.color} ${opacity} ${style.visibility}`,
          place: `${quarters(x)} ${quarters(rect.top - box.top)} high ${quarters(rect.height)}`,
        };
      };
      const [symbol = link, word = link] = link.children;
      const picture = symbol.querySelector('svg') ?? symbol;
      const [drawn, written] = [part(picture), part(word)];
      const font = getComputedStyle(word);
      return {
        href: link.getAttribute('href'),
        current: link.getAttribute('aria-current') === 'page',
        look: [
          `ground ${own.backgroundColor} ${own.opacity} ${own.visibility}`,
          `word ${written.paint} ${font.fontWeight} ${font.fontSize}`,
          `symbol ${drawn.paint}`,
          `box ${quarters(box.height)} round ${own.borderRadius}`,
          `symbol at ${drawn.place} wide ${quarters(picture.getBoundingClientRect().width)}`,
          `word at ${written.place}`,
        ].join(', '),
      };
    });
}

/** The current entry, if the shell marks one, is drawn as `accepted`. */
export async function expectEntryLook(page: Page, accepted: readonly string[], on: string): Promise<void> {
  const entries = await page.evaluate(navigationEntries, SHELL);
  for (const { look } of entries.filter(({ current }) => current))
    expect([look], `${on}: the current entry looks as accepted`).toEqual(accepted);
}

/**
 * Draws and marks the navigation's current entry like the entries beside it during `capture`, so the
 * shell of any page compares with the reference in which no entry is current. Its own look is held to
 * the accepted one before (`expectAcceptedCurrentEntry`), which measures inside its box; that the box
 * itself keeps the place and size it has at rest is measured here, before the change hides it.
 */
export async function withCurrentEntryAtRest(page: Page, capture: () => Promise<void>): Promise<void> {
  const undo = await page.evaluateHandle((selector) => {
    // A transition on its way would show the old place.
    const boxOf = (element: Element): DOMRect => {
      for (const motion of document.getAnimations()) if (motion instanceof CSSTransition) motion.finish();
      return element.getBoundingClientRect();
    };
    const boxes: (readonly [Element, DOMRect])[] = [];
    const changed: (readonly [Element, string])[] = [];
    const marked: Element[] = [];
    const wear = (element: Element | undefined, model: Element | undefined): void => {
      if (!element || !model) return;
      changed.push([element, element.getAttribute('class') ?? '']);
      element.setAttribute('class', model.getAttribute('class') ?? '');
    };
    for (const current of document.querySelectorAll(`${selector} a[aria-current="page"]`)) {
      const other = current.closest('nav')?.querySelector('a:not([aria-current])');
      if (!other) continue;
      boxes.push([current, boxOf(current)]);
      wear(current, other);
      // The icon and the label; a count behind them belongs to its entry alone.
      wear(current.children[0], other.children[0]);
      wear(current.children[1], other.children[1]);
      current.removeAttribute('aria-current');
      marked.push(current);
    }
    const restore = (): void => {
      for (const current of marked) current.setAttribute('aria-current', 'page');
      for (const [element, className] of changed) element.setAttribute('class', className);
    };
    for (const [current, box] of boxes) {
      const rest = boxOf(current);
      for (const side of ['left', 'top', 'width', 'height'] as const) {
        if (Math.abs(box[side] - rest[side]) <= 0.5) continue;
        restore();
        throw new Error(`the current entry’s ${side} is ${box[side]}, not ${rest[side]} as at rest`);
      }
    }
    return restore;
  }, SHELL);
  await thenUndo(undo, capture);
}

/** Runs in the page: what is wrong with how the shell and the page fit together, one sentence each. */
function fitProblems({ shell, desktop }: { shell: string; desktop: boolean }): string[] {
  const problems: string[] = [];
  const [width, height] = [window.innerWidth, window.innerHeight];
  const shows = (element: Element): boolean => {
    const { width: across, height: down } = element.getBoundingClientRect();
    return (
      element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && across > 0 && down > 0
    );
  };
  const main = document.querySelector('main');
  const rail = document.querySelector(`${shell}[data-shell-region="rail"]`);
  const tabs = document.querySelector(`${shell}[data-shell-region="tabs"]`);
  const dock = document.querySelector(`${shell}[data-clock-fab]`);
  const tools = main?.parentElement?.querySelector(`:scope > ${shell}`);
  if (!main || !rail || !tabs || !dock || !tools) return ['the page lacks main or a piece of the shell'];

  for (const [name, piece, expected] of [
    ['the rail', rail, desktop],
    ['the tab bar', tabs, !desktop],
    ['the search and the report', tools, !desktop],
    ['the clock dock', dock, true],
  ] as const)
    if (shows(piece) !== expected) problems.push(`${name} ${expected ? 'does not show' : 'shows'}`);

  const [page, side, bar, clock, corner] = [main, rail, tabs, dock, tools].map((element) =>
    element.getBoundingClientRect(),
  );
  if (!page || !side || !bar || !clock || !corner) return problems;
  const left = desktop ? side.right : 0;
  const bottom = desktop ? height : bar.top;
  const meets = (name: string, found: number, wanted: number): void => {
    if (Math.abs(found - wanted) > 0.5) problems.push(`${name} is at ${found}, not ${wanted}`);
  };
  meets('the page’s left edge', page.left, left);
  meets('the page’s top', page.top, 0);
  meets('the page’s right edge', page.right, width);
  meets('the page’s bottom', page.bottom, bottom);
  meets('the clock dock’s left edge', clock.left, left);
  meets('the clock dock’s right edge', clock.right, width);
  meets('the clock dock’s bottom', clock.bottom, bottom);
  if (desktop) {
    meets('the rail’s left edge', side.left, 0);
    meets('the rail’s top', side.top, 0);
    meets('the rail’s bottom', side.bottom, height);
  } else {
    meets('the tab bar’s left edge', bar.left, 0);
    meets('the tab bar’s right edge', bar.right, width);
    meets('the tab bar’s bottom', bar.bottom, height);
  }
  const column = main.firstElementChild;
  if (!column) problems.push('main is empty');
  else
    meets(
      'the page column’s bottom',
      column.getBoundingClientRect().bottom - parseFloat(getComputedStyle(column).paddingBottom),
      clock.top,
    );
  if (document.documentElement.scrollWidth > width || document.documentElement.scrollHeight > height)
    problems.push('the document scrolls');

  // What an element shows of `rect` once every clipping ancestor has cut it.
  const cut = (element: Element | null, rect: DOMRect): DOMRect => {
    let [x1, y1, x2, y2] = [rect.left, rect.top, rect.right, rect.bottom];
    for (let box = element; box && box !== document.body; box = box.parentElement) {
      const style = getComputedStyle(box);
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
        const edge = box.getBoundingClientRect();
        [x1, y1, x2, y2] = [
          Math.max(x1, edge.left),
          Math.max(y1, edge.top),
          Math.min(x2, edge.right),
          Math.min(y2, edge.bottom),
        ];
      }
      if (style.position === 'fixed') break;
    }
    return new DOMRect(x1, y1, Math.max(0, x2 - x1), Math.max(0, y2 - y1));
  };
  const overlap = (one: DOMRect, other: DOMRect): boolean =>
    Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1 &&
    Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 1;
  const pieces = [
    ...(desktop
      ? [['the rail', side] as const]
      : [['the tab bar', bar] as const, ['the search and the report', corner] as const]),
    ['the clock dock', clock] as const,
  ];
  const name = (element: Element): string =>
    (element.getAttribute('aria-label') ?? element.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40) || element.tagName.toLowerCase();

  // The page keeps its words and controls clear of the shell, and nothing of it leaves its box.
  const under = (element: Element, rect: DOMRect): void => {
    const seen = cut(element, rect);
    if (seen.width < 1 || seen.height < 1) return;
    for (const [piece, box] of pieces)
      if (overlap(seen, box)) problems.push(`„${name(element)}“ of the page lies under or over ${piece}`);
  };
  for (const element of main.querySelectorAll('*')) {
    if (!shows(element)) continue;
    if (element.matches('a, button, input, select, textarea, [role="button"]'))
      under(element, element.getBoundingClientRect());
    else if (getComputedStyle(element).position === 'fixed') under(element, element.getBoundingClientRect());
    for (const node of element.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) under(element, rect);
    }
  }

  // Every point belongs to the piece drawn there: the shell inside its pieces, the page everywhere else.
  const strangers = new Set<string>();
  for (let y = 8.5; y < height; y += 16)
    for (let x = 8.5; x < width; x += 16) {
      const top = document.elementFromPoint(x, y);
      const inPiece = pieces.find(
        ([, box]) => x > box.left && x < box.right && y > box.top && y < box.bottom,
      );
      if (inPiece && !top?.closest(shell))
        strangers.add(`${inPiece[0]} is covered by „${top ? name(top) : 'nothing'}“`);
      if (!inPiece && (!top || !main.contains(top)))
        strangers.add(`the page is covered by „${top ? name(top) : 'nothing'}“`);
    }
  problems.push(...strangers);

  return [...new Set(problems)];
}

/** The shell stands in its place around the page, neither covers the other, and it marks `current` alone. */
export async function expectShellFit(
  page: Page,
  name: string,
  { desktop, current }: { desktop: boolean; current: string | null },
): Promise<void> {
  const problems = await page.evaluate(fitProblems, { shell: SHELL, desktop });
  expect(problems, `${name}: the shell and the page fit together`).toEqual([]);
  const entries = await page.evaluate(navigationEntries, SHELL);
  const marked = entries.filter((entry) => entry.current);
  expect(
    marked.map(({ href }) => href),
    `${name}: the navigation marks the area the page belongs to`,
  ).toEqual(current === null ? [] : [current]);
  const resting = [...new Set(entries.filter((entry) => !entry.current).map(({ look }) => look))];
  expect(resting, `${name}: the resting entries look alike`).toHaveLength(1);
  for (const { look } of marked)
    expect(resting, `${name}: the current entry looks unlike the others`).not.toContain(look);
}
