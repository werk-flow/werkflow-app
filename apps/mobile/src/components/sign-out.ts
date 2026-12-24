import { useState } from 'react';
import { questionsBefore } from '@/components/questions';
import { signOutHere } from '@/session/phone-session';

/** Signs out, after the questions about the running clock and about work that is not saved or not sent. `busy` until the person is signed out or stays. */
export function useSignOut(way: 'signOut' | 'handOver') {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await signOutHere(questionsBefore(way));
    } finally {
      setBusy(false);
    }
  };
  return { busy, signOut: () => void run() };
}
