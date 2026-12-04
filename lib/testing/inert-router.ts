import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';

/** @internal Router context for static component tests that never navigate. */
export const inertRouter: AppRouterInstance = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
  bfcacheId: '_b_0_',
};
