import type { Page } from '@playwright/test';

// The page parts a screen renders (werk-flow/werkflow-planning#998): each part's root carries
// `data-pattern="<part>"`, each of its regions `data-pattern-region="<region>"`. A screen's parts stand in
// its scope root: main, or, for a layer, the topmost open dialog.

export type Scope = 'main' | 'layer';

/** The mark on the scope root while a measure runs. */
export const SCOPE_ROOT = '[data-drift-scope]';

/** Runs in the page: marks the scope root, found by the DOM. False when there is none. */
function markScope(scope: Scope): boolean {
  const shown = { opacityProperty: true, visibilityProperty: true };
  const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
  const root =
    scope === 'layer'
      ? dialogs.filter((dialog) => dialog.checkVisibility(shown)).at(-1)
      : document.querySelector('main');
  root?.setAttribute('data-drift-scope', '');
  return root !== undefined && root !== null;
}

/** Runs `measure` with the scope root marked (`SCOPE_ROOT`), and unmarks it after. */
export async function inScope<T>(page: Page, scope: Scope, measure: () => Promise<T>): Promise<T> {
  if (!(await page.evaluate(markScope, scope)))
    throw new Error(`The screen has no ${scope === 'layer' ? 'open dialog' : 'main region'} to measure.`);
  try {
    return await measure();
  } finally {
    await page.evaluate(
      (mark) => document.querySelector(mark)?.removeAttribute('data-drift-scope'),
      SCOPE_ROOT,
    );
  }
}

/** Runs in the page: the parts that stand outermost in the scope root, the root itself included, as a dialog's. */
function outermost(mark: string): string[] {
  const scope = document.querySelector(mark);
  const parts = scope
    ? [...(scope.matches('[data-pattern]') ? [scope] : []), ...scope.querySelectorAll('[data-pattern]')]
    : [];
  // React retains the previous route with inline display: none !important.
  // A second layout hidden by a responsive class still belongs to this page.
  const inRetainedRoute = (part: Element): boolean => {
    for (let node: Element | null = part; node && node !== scope; node = node.parentElement) {
      if (
        node instanceof HTMLElement &&
        node.style.display === 'none' &&
        node.style.getPropertyPriority('display') === 'important'
      )
        return true;
    }
    return false;
  };
  return parts
    .filter((part) => !inRetainedRoute(part))
    .filter((part) => !parts.some((other) => other !== part && other.contains(part)))
    .map((part) => part.getAttribute('data-pattern') ?? '');
}

/** The parts outermost in the marked scope root: a converted screen renders its part alone. */
export async function outermostPatterns(page: Page): Promise<string[]> {
  return page.evaluate(outermost, SCOPE_ROOT);
}
