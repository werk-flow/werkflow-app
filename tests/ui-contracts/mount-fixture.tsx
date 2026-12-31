import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { UnsentWorkHost } from '@/components/shared/unsent-work-host';
import './service-boundaries';

/** Renders the fixture of an entry (fixtures/<name>.tsx) into the open page. */
export function mountFixture(fixture: ReactNode): void {
  const root = document.getElementById('root');
  if (!root) throw new Error('UI contract fixture root is missing.');
  // The root layout's host of the unsent-work question, which no fixture renders.
  const unsentWorkHost = document.createElement('div');
  document.body.append(unsentWorkHost);
  createRoot(unsentWorkHost).render(<UnsentWorkHost />);
  createRoot(root).render(fixture);
}

/** Hands the entry's page the container it server-renders into and hydrates; the page's own root stays empty. */
export function mountHydration(mount: (root: HTMLElement) => void): void {
  const root = document.getElementById('hydration-root');
  if (!root) throw new Error('UI contract hydration root is missing.');
  mount(root);
  mountFixture(null);
}
