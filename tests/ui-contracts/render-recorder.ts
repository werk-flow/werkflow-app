import type { Page } from '@playwright/test';

declare global {
  interface Window {
    /** One prop of each render of the recorded component, in commit order. */
    uiContractRenders: string[];
  }
}

/**
 * Records each render of the named component, through the hook React reports
 * its commits to (the one React DevTools uses), as the given prop's value. A
 * function component that ran in a commit carries the PerformedWork flag; one
 * that kept its last render was either cloned without it or not visited at all.
 */
export async function recordRenders(page: Page, component: { name: string; prop: string }): Promise<void> {
  await page.addInitScript(({ name, prop }) => {
    window.uiContractRenders = [];
    let previous = new WeakSet<object>();
    type Fiber = {
      type?: { name?: string };
      flags: number;
      child: Fiber | null;
      sibling: Fiber | null;
      memoizedProps?: Record<string, unknown>;
    };
    Object.assign(window, {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {
        supportsFiber: true,
        renderers: new Map(),
        inject: () => 1,
        checkDCE: () => undefined,
        onScheduleFiberRoot: () => undefined,
        onCommitFiberUnmount: () => undefined,
        onPostCommitFiberRoot: () => undefined,
        onCommitFiberRoot: (_renderer: number, root: { current: Fiber }) => {
          const visited = new WeakSet<object>();
          const stack: Fiber[] = [root.current];
          for (let fiber = stack.pop(); fiber; fiber = stack.pop()) {
            visited.add(fiber);
            if (fiber.type?.name === name && !previous.has(fiber) && (fiber.flags & 1) === 1)
              window.uiContractRenders.push(String(fiber.memoizedProps?.[prop] ?? ''));
            if (fiber.sibling) stack.push(fiber.sibling);
            if (fiber.child) stack.push(fiber.child);
          }
          previous = visited;
        },
      },
    });
  }, component);
}
