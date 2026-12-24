import { useRef, useState } from 'react';
import { CHOICE_FAILURES } from '@/messages';
import type { NoAnswer } from '@/session/auth';

/** The choice of an organization: the one that runs, and why the last one failed. */
export function useOrganizationChoice({
  current,
  choose,
  announce,
  leave,
}: {
  /** The organization the person is in. Choosing it again needs no server. */
  current: string | undefined;
  /** `stayed`: the person decided against it. */
  choose: (organizationId: string) => Promise<'chosen' | 'stayed' | NoAnswer>;
  announce: (message: string) => void;
  /** Goes back, because the person is in the organization they want. */
  leave: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** `busy` is the drawn value, and two taps can both come before the next drawing. */
  const running = useRef(false);

  async function select(organizationId: string): Promise<void> {
    if (running.current) return;
    if (organizationId === current) return leave();
    running.current = true;
    setBusy(true);
    setFailure(null);
    const result = await choose(organizationId);
    running.current = false;
    setBusy(false);
    if (result === 'chosen') return leave();
    if (result === 'stayed') return;
    setFailure(CHOICE_FAILURES[result]);
    announce(CHOICE_FAILURES[result]);
  }
  return { busy, failure, select };
}
