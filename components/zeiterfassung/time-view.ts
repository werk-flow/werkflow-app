export type TimeView = 'overview' | 'approvals' | 'history';

/** The view an address opens. „Anträge“ exists only for a person who approves time or vacation. */
export function timeViewOf(tab: string | null | undefined, approves: boolean): TimeView {
  if (tab === 'history' || (tab === 'approvals' && approves)) return tab;
  return 'overview';
}
