import { useRef, useState } from 'react';
import { CHOICE_FAILURES } from '@/messages';
import type { ChoiceResult } from '@/api/field-sync-client';

/** The choice of an organization: the one that runs, and why the last one failed. */
export function useOrganizationChoice({
  choose,
  announce,
  leave,
}: {
  choose: (organizationId: string) => Promise<ChoiceResult>;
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
    running.current = true;
    setBusy(true);
    setFailure(null);
    const result = await choose(organizationId);
    running.current = false;
    setBusy(false);
    if (result === 'chosen') return leave();
    if (result === 'replaced') return;
    setFailure(CHOICE_FAILURES[result]);
    announce(CHOICE_FAILURES[result]);
  }
  return { busy, failure, select };
}
