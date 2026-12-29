import type { Page } from '@playwright/test';

declare global {
  interface Window {
    /** One prop of each render or all component names in a subtree, in commit order. */
    uiContractRenders: string[];
  }
}

/**
 * Record a prop on each render of a named component, or all renders from the named root down.
 * React reports commits to the DevTools hook. An unchanged child pointer skips a whole subtree.
 */
export async function recordRenders(
  page: Page,
  component: { name: string; prop: string } | { root: string },
): Promise<void> {
  await page.addInitScript((target) => {
    window.uiContractRenders = [];
    // Same component tags and mount/update rule as the lab probe.
    const components = new Set([0, 1, 11, 14, 15]);
    type Fiber = {
      type?: { name?: string; displayName?: string };
      tag: number;
      alternate: Fiber | null;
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
          const stack: [Fiber, boolean][] = [[root.current, false]];
          for (let next = stack.pop(); next; next = stack.pop()) {
            const [fiber, parentInScope] = next;
            const name = fiber.type?.name;
            const inScope = parentInScope || ('root' in target && name === target.root);
            if (components.has(fiber.tag) && (!fiber.alternate || (fiber.flags & 1) === 1)) {
              if (inScope) window.uiContractRenders.push(name ?? fiber.type?.displayName ?? 'anonymous');
              else if ('name' in target && name === target.name)
                window.uiContractRenders.push(String(fiber.memoizedProps?.[target.prop] ?? ''));
            }
            if (fiber.sibling) stack.push([fiber.sibling, parentInScope]);
            if (fiber.child && fiber.child !== fiber.alternate?.child) stack.push([fiber.child, inScope]);
          }
        },
      },
    });
  }, component);
}
