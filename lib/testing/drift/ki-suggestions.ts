import type { Page } from '@playwright/test';

/** On first contact a suggestion's fill promises an action. A conversation later uses it for messages too. */
export function inactiveKiSuggestions(page: Page): Promise<string[]> {
  return page.locator('[data-pattern-region="conversation"] [data-page-body]').evaluate((body) => {
    const probe = body.appendChild(document.createElement('span'));
    probe.style.backgroundColor = 'var(--panel)';
    const fill = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return [...body.querySelectorAll('*')].flatMap((element) => {
      if (!element.checkVisibility() || element.closest('[data-pattern-region="chats"]')) return [];
      const style = getComputedStyle(element);
      if (style.backgroundColor !== fill) return [];
      if (
        element.matches('button:enabled, a[href]') &&
        !element.closest('[inert], [aria-disabled="true"]') &&
        style.pointerEvents !== 'none'
      )
        return [];
      return [element.textContent?.trim() || element.tagName];
    });
  });
}
