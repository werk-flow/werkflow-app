import { useState } from 'react';
import { askBeforeLeaving } from '@/components/questions';
import { signOutHere } from '@/session/phone-session';

/** Signs out, after the question about unsent time. `busy` until the person is signed out or stays. */
export function useSignOut(way: 'signOut' | 'handOver') {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await signOutHere(askBeforeLeaving(way));
    } finally {
      setBusy(false);
    }
  };
  return { busy, signOut: () => void run() };
}
