declare global {
  interface Window {
    sidebarPrefetches: string[];
  }
}
window.sidebarPrefetches = [];

export function useRouter(): { prefetch: (href: string) => void } {
  return {
    prefetch: (href) => {
      window.sidebarPrefetches.push(href);
    },
  };
}

export { default } from './prefetch-link-boundary';
