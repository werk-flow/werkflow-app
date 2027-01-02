import { Lock, RefreshCw } from 'lucide-react';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { Skeleton } from '@/components/ui/skeleton';

import { PREPARE_PERIOD } from '@/lib/time-accounts/presentation';
import { PeriodNumbers, FindingPlaceholders } from './time-period-rows';
import { TimePeriodResults } from './time-period-results';

export const PERIOD_RECORD = {
  back: { label: 'Perioden', href: '/zeiterfassung/perioden' },
  fallback: 'Periode',
} as const;

export function PeriodFacts({
  counts,
}: {
  counts?: { employeeCount: number; blockedCount: number; unresolvedApprovalCount: number };
}) {
  return (
    <PeriodNumbers
      rows={[
        { label: 'Mitarbeitende', value: counts?.employeeCount },
        { label: 'Freigaben offen', value: counts?.unresolvedApprovalCount },
        { label: 'Abschluss blockiert', value: counts?.blockedCount },
      ]}
    />
  );
}

/** What still blocks the close, one sentence each, in the order the page shows them. */
export function closeBlockerSentences(input: {
  hasCalculation: boolean;
  blockedCount: number;
  unresolvedApprovalCount: number;
}): string[] {
  const { hasCalculation, blockedCount, unresolvedApprovalCount } = input;
  if (!hasCalculation) return ['Die Periode muss zuerst vorbereitet werden.'];
  return [
    ...(blockedCount === 1 ? ['Ein blockierender Hinweis muss zuerst behoben werden.'] : []),
    ...(blockedCount > 1 ? [`${blockedCount} blockierende Hinweise müssen zuerst behoben werden.`] : []),
    ...(unresolvedApprovalCount === 1 ? ['Eine Freigabe ist noch offen.'] : []),
    ...(unresolvedApprovalCount > 1 ? [`${unresolvedApprovalCount} Freigaben sind noch offen.`] : []),
  ];
}

export function TimePeriodDetailSkeleton() {
  return (
    <RecordPageFrame
      {...PERIOD_RECORD}
      variant="standard"
      state={{
        kind: 'loading',
        unnumbered: true,
        shortTitle: true,
        badges: true,
        customer: true,
        action: { label: PREPARE_PERIOD, icon: RefreshCw },
        // The placeholder uses the text face. This shorter label wraps like the heading face.
        next: {
          title: 'Nächster Schritt: Monat schließen',
          action: { label: 'Monat abschließen', icon: Lock },
          detail: closeBlockerSentences({
            hasCalculation: true,
            blockedCount: 1,
            unresolvedApprovalCount: 1,
          }).join(' '),
        },
        main: [
          {
            id: 'findings',
            title: 'Prüfhinweise',
            state: { kind: 'loading', skeleton: <FindingPlaceholders /> },
          },
          {
            id: 'results',
            title: 'Monatswerte',
            count: null,
            state: { kind: 'loading', skeleton: <TimePeriodResults results={null} /> },
          },
        ],
        facts: [{ id: 'facts', title: 'Übersicht', state: { kind: 'loading', skeleton: <PeriodFacts /> } }],
        side: {
          afterFacts: [
            {
              id: 'export',
              title: 'Lohnexport',
              state: {
                kind: 'loading',
                skeleton: (
                  <Skeleton>
                    <div className="invisible text-sm">{EXPORT_LOCKED}</div>
                  </Skeleton>
                ),
              },
            },
          ],
        },
      }}
    />
  );
}

export const EXPORT_LOCKED = 'Der Export wird nach dem Abschluss freigeschaltet.';
