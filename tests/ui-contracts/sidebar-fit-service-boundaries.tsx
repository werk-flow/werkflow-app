import type { ComponentType, ReactElement } from 'react';

// What the app shell imports from Next.js and the organization switch, outside a Next.js app:
// the dashboard as the current route, and each lazy part as its loading state. The organization
// switcher's skeleton has the switcher's height (h-9), so the sidebar keeps its real stack.

export function usePathname(): string {
  return '/dashboard';
}

export function useRouter(): { push: () => void; prefetch: () => void; refresh: () => void } {
  return { push: () => undefined, prefetch: () => undefined, refresh: () => undefined };
}

export default function dynamic(
  _load: () => Promise<unknown>,
  options: { loading?: () => ReactElement | null },
): ComponentType {
  const Loading = options.loading ?? (() => null);
  return function DynamicLoading(): ReactElement | null {
    return Loading();
  };
}

/** The organization switch overlay draws nothing while no switch runs. */
export function OrgSwitchOverlay(): null {
  return null;
}
