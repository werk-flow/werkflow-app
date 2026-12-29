import { useLayoutEffect, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

// A native modal leaves the route beneath it focused. Even a different tab can finish a request.
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

type Review = { current: () => boolean; held: Set<() => void> };
let review: Review | 'interrupted' | null = null;
function change(next: typeof review) {
  review = next;
  for (const listener of listeners) listener();
}
export const customerHasPhone = () => review !== null;
export const useReviewOpen = () => useSyncExternalStore(subscribe, customerHasPhone);

// RootLayout reads this on each session change, even when the new organization is also signed in.
const interrupted = () => review === 'interrupted' || (review !== null && !review.current());
export const useInterruptedReview = () => useSyncExternalStore(subscribe, interrupted);
export function returnToWorker() {
  if (review === 'interrupted') change(null);
}

export function useCustomerView(current: () => boolean) {
  useLayoutEffect(() => {
    const held = new Set<() => void>();
    change({ current, held });
    return () => {
      // The report route can unmount first. Keep the hand-back prompt, never the old callbacks.
      if (!current()) return change('interrupted');
      change(null);
      for (const show of held) show();
    };
  }, [current]);
}

/** One-off results wait. Persistent notices read their latest state when the worker returns. */
export function forWorker(show: () => void): void {
  if (!review) show();
  else if (review !== 'interrupted') review.held.add(show);
}

export const announceToWorker = (message: string) =>
  forWorker(() => AccessibilityInfo.announceForAccessibility(message));
