import type { AttentionCounts } from '@/lib/attention/types';

/** How much waits behind a link, with its words. The counts already exclude what the viewer cannot act on. */
export function openWorkAt(
  href: string,
  counts: AttentionCounts,
): { count: number; words: string } | undefined {
  if (href === '/aufgaben')
    return {
      count: counts.actionableCount + counts.unreadNotificationCount,
      words: 'offene Aufgaben und Benachrichtigungen',
    };
  if (href === '/zeiterfassung') return { count: counts.approvalsCount, words: 'ausstehende Freigaben' };
  return undefined;
}
