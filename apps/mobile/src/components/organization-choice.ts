import { useRef, useState } from 'react';
import { CHOICE_FAILURES } from '@/messages';
import type { ChoiceResult } from '@/api/field-sync-client';

/** The choice of an organization: the one that runs, and why the last one failed. */
export function useOrganizationChoice({
  choose,
  announce,
  isOpen,
  leave,
}: {
  /** `stayed`: the person decided against it, or tapped something newer. */
  choose: (organizationId: string) => Promise<ChoiceResult | 'stayed'>;
  announce: (message: string) => void;
  /** The person may have left while the server was asked: then nothing moves or speaks on the screen they are on. */
  isOpen: () => boolean;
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
    if (result === 'replaced' || result === 'stayed') return;
    // Kept also while another tab is in front: the reason stands here when the person returns.
    if (result !== 'chosen') setFailure(CHOICE_FAILURES[result]);
    if (!isOpen()) return;
    if (result === 'chosen') leave();
    else announce(CHOICE_FAILURES[result]);
  }
  return { busy, failure, select };
}
