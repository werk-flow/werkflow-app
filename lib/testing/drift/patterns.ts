import type { Page } from '@playwright/test';

// The page parts a screen renders (werk-flow/werkflow-planning#998): each part's root carries
// `data-pattern="<part>"`, each of its regions `data-pattern-region="<region>"`.

/** The parts a page renders outermost in its main region: a converted page renders its page part alone. */
export async function outermostPatterns(page: Page): Promise<string[]> {
  return page
    .getByRole('main')
    .evaluate((main) =>
      [...main.querySelectorAll('[data-pattern]')]
        .filter((part) => !part.parentElement?.closest('[data-pattern]'))
        .map((part) => part.getAttribute('data-pattern') ?? ''),
    );
}
