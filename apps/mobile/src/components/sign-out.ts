import { useRef, useState } from 'react';

/** `leaves` signs out after its questions. `busy` until the person is signed out or stays. */
export function useSignOut(leaves: () => Promise<boolean>) {
  const [busy, setBusy] = useState(false);
  /** `busy` is the drawn value, and two taps can both come before the next drawing. */
  const running = useRef(false);

  async function signOut(): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await leaves();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, signOut };
}
