import { useEffect, useRef, useState } from 'react';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { CreditIntent } from '@/lib/incoming-invoices/credit-actions';
import type { CreditRead } from '@/lib/incoming-invoices/credit-reads';

/** The version the document gets when the saved intent also approves it. */
export function approvedVersion(intent: CreditIntent): number | null {
  const approves = intent.kind === 'expect' || (intent.kind === 'assign' && intent.approve);
  return approves ? intent.version + 1 : null;
}

/** Confirms a saved credit once the screen shows its result: a new version, or a new open balance. */
export function useCreditSettlement(version: number, read: CreditRead | undefined) {
  const approval = useSettleOnChange(version);
  const latest = useRef<ReadonlyMap<string, number>>(new Map());
  const [balances, setBalances] = useState<ReadonlyMap<string, number> | null>(null);
  const settlement = useSettleOnChange(balances);
  useEffect(() => {
    let current = true;
    void read?.then((answer) => {
      if (!current || !Array.isArray(answer)) return;
      latest.current = new Map(answer.map((row) => [row.expected_credit_id, row.open_cents]));
      setBalances(latest.current);
    });
    return () => {
      current = false;
    };
  }, [read]);
  async function confirm(intent: CreditIntent, since: number) {
    // A repeated approval can find its first result already on screen.
    const approved = approvedVersion(intent);
    if (approved !== null) return version >= approved || approval.confirmChange(since);
    // A refresh with the reviewed balance, or a failed read, says nothing about the save.
    while ('expectedId' in intent && latest.current.get(intent.expectedId) === intent.open)
      if (!(await settlement.confirmChange(settlement.markChange()))) return false;
    return true;
  }
  return { mark: approval.markChange, confirm };
}
