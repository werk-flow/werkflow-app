import { expect, type JSHandle, type Page } from '@playwright/test';

// How a visual reference splits an app page (docs/technical/standards-audit.md, "Keep accepted
// screens as visual references"). The page owns the main landmark. The app shell owns every element
// marked `data-app-shell`: the desktop rail, the phone's tab bar, the phone's search and report, and
// the clock dock. A capture of one lifts the other off (opacity 0), so a floating shell piece never
// hides the page beneath it and never shows in the page's picture. An element that belongs to
// neither, such as a banner, stays in both pictures. What only the two together prove is measured
// here on every page: their boxes, the seams between them, what lies over what, and the entry the
// shell marks as current.

export type Region = 'page' | 'shell';

const SHELL = '[data-app-shell]';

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

/**
 * Draws the navigation's current entry like the entries beside it during `capture`, so the shell of
 * any page compares with the reference in which no entry is current. `expectShellFit` has checked the
 * entry before.
 */
export async function withCurrentEntryAtRest(page: Page, capture: () => Promise<void>): Promise<void> {
  const undo = await page.evaluateHandle((selector) => {
    const changed: (readonly [Element, string])[] = [];
    const wear = (element: Element | undefined, model: Element | undefined): void => {
      if (!element || !model) return;
      changed.push([element, element.getAttribute('class') ?? '']);
      element.setAttribute('class', model.getAttribute('class') ?? '');
    };
    for (const current of document.querySelectorAll(`${selector} a[aria-current="page"]`)) {
      const other = current.closest('nav')?.querySelector('a:not([aria-current])');
      if (!other) continue;
      wear(current, other);
      // The icon and the label; a count behind them belongs to its entry alone.
      wear(current.children[0], other.children[0]);
      wear(current.children[1], other.children[1]);
    }
    return () => {
      for (const [element, className] of changed) element.setAttribute('class', className);
    };
  }, SHELL);
  await thenUndo(undo, capture);
}

type Fit = {
  /** What is wrong with how the shell and the page fit together, one sentence each. */
  problems: string[];
  /** The addresses of the entries the shell shows as current. */
  current: (string | null)[];
  /** Every address the visible navigation offers. */
  entries: (string | null)[];
};

/** Runs in the page. */
function measureFit({ shell, desktop }: { shell: string; desktop: boolean }): Fit {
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
  if (!main || !rail || !tabs || !dock || !tools)
    return { problems: ['the page lacks main or a piece of the shell'], current: [], entries: [] };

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
  if (!page || !side || !bar || !clock || !corner) return { problems, current: [], entries: [] };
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

  // The current entry stands out, and all others look alike.
  const look = (link: Element): string => {
    const [own, icon] = [getComputedStyle(link), getComputedStyle(link.children[0] ?? link)];
    return [own.backgroundColor, own.color, own.fontWeight, icon.color].join(' ');
  };
  const links = [...(desktop ? rail : tabs).querySelectorAll('nav a, :scope > a')];
  const isCurrent = (link: Element): boolean => link.getAttribute('aria-current') === 'page';
  const resting = new Set(links.filter((link) => !isCurrent(link)).map(look));
  if (resting.size !== 1) problems.push(`the resting entries have ${resting.size} looks`);
  for (const link of links)
    if (isCurrent(link) && resting.has(look(link)))
      problems.push(`the current entry „${name(link)}“ looks like the others`);
  return {
    problems: [...new Set(problems)],
    current: links.filter(isCurrent).map((link) => link.getAttribute('href')),
    entries: links.map((link) => link.getAttribute('href')),
  };
}

/** The shell stands in its place around the page, neither covers the other, and it marks `current`. */
export async function expectShellFit(
  page: Page,
  name: string,
  { desktop, current }: { desktop: boolean; current: string | null },
): Promise<void> {
  const fit = await page.evaluate(measureFit, { shell: SHELL, desktop });
  expect(fit.problems, `${name}: the shell and the page fit together`).toEqual([]);
  // The phone's tab bar holds three entries; an area without a tab marks none there.
  const expected = current !== null && (desktop || fit.entries.includes(current)) ? [current] : [];
  expect(fit.current, `${name}: the navigation marks the area the page belongs to`).toEqual(expected);
}
