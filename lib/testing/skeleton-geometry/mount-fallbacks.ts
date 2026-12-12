import type { Page } from '@playwright/test';

type MountFallbacks = { pending: number; serverElements: Element[]; incomplete: boolean };
declare global {
  interface Window {
    __mountFallbacks?: () => MountFallbacks;
  }
}

/** Context-tagged skeleton elements have exact provenance; their unmarked ancestors never inherit it. */
export async function installMountFallbackObserver(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__mountFallbacks = () => {
      const registered = Number(document.documentElement.getAttribute('data-mount-fallback-pending') ?? '0');
      const elements = Array.from(document.querySelectorAll('[data-fallback-source]')).filter((element) =>
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
      );
      return {
        pending: Math.max(registered, elements.length ? 1 : 0),
        serverElements: elements.filter((element) =>
          ['server', 'route'].includes(element.getAttribute('data-fallback-source') ?? ''),
        ),
        incomplete:
          !Number.isInteger(registered) ||
          registered < 0 ||
          elements.some(
            (element) =>
              !element.matches('[data-slot="skeleton"]') ||
              !['server', 'route', 'code'].includes(element.getAttribute('data-fallback-source') ?? ''),
          ),
      };
    };
  });
}
