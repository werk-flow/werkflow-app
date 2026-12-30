import { lazy, Suspense, type ComponentType, type ReactElement } from 'react';

// What the app shell imports from Next.js and the organization switch, outside a Next.js app:
// the current route, and each lazy part loaded behind its loading state, as
// `next/dynamic` does in the browser. The spec measures once the organization switcher settled.

export function usePathname(): string {
  if (window.monthView) return window.location.pathname;
  return window.sidebarTasksOpen ? '/aufgaben' : '/dashboard';
}

export function useRouter(): { push: (path: string) => void; prefetch: () => void; refresh: () => void } {
  return {
    push: (path) => window.uiContractServices.navigation.push(path),
    prefetch: () => undefined,
    refresh: () => undefined,
  };
}

export default function dynamic<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  options: { loading?: () => ReactElement | null },
): ComponentType<Props> {
  const Loaded = lazy(() => load().then((component) => ({ default: component })));
  const Loading = options.loading ?? (() => null);
  return function Dynamic(props: Props): ReactElement {
    return (
      <Suspense fallback={<Loading />}>
        <Loaded {...props} />
      </Suspense>
    );
  };
}

/** The organization switch overlay draws nothing while no switch runs. */
export function OrgSwitchOverlay(): null {
  return null;
}
