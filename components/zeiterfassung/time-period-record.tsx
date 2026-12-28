'use client';
import { useState, type ReactElement } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { RecordTools } from '@/components/shared/record-actions';
import { RecordPage } from '@/components/shared/record-page';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { StaleRegion } from '@/components/shared/stale-region';
import { ErrorText } from '@/components/ui/error-text';
import { useGroupRead } from '@/hooks/use-group-read';
import type { TimePeriodDetail } from '@/lib/time-accounts/queries';
import { formatPeriod, PREPARE_PERIOD } from '@/lib/time-accounts/presentation';
import { formatGermanDateRange } from '@/lib/utils';
import { usePreparePeriod } from './time-period-prepare-form';
import { PERIOD_RECORD } from './time-period-record-frame';

const {
  Dialog: ReopenDialog,
  preload,
  useWaiting,
} = lazyDialog(() => import('./time-period-reopen-form').then((mod) => mod.TimePeriodReopenForm));
type PeriodView = {
  period: TimePeriodDetail['period'];
  canReopen: boolean;
  badge: ReactElement;
  next?: { region: ReactElement };
  employeeCount: number;
  findings: ReactElement;
  results: ReactElement;
  facts: ReactElement;
  payroll: ReactElement | null;
};
export function TimePeriodRecord({ read }: { read: PeriodView | null }) {
  const { shown: detail, stale } = useGroupRead(read);
  const { tools, open, session, setOpen, error } = usePeriodTools(detail);
  return (
    <>
      <StaleRegion stale={stale.stale} onRetry={stale.onRetry} fill>
        <RecordPage
          variant="standard"
          back={PERIOD_RECORD.back}
          fallback={PERIOD_RECORD.fallback}
          state={
            detail
              ? {
                  kind: 'ready',
                  title: formatPeriod(detail.period.startDate),
                  badges: detail.badge,
                  customer: formatGermanDateRange(detail.period.startDate, detail.period.endDate),
                  ...tools,
                  feedback: <ErrorText>{error}</ErrorText>,
                  ...(detail.next && { next: detail.next }),
                  main: [
                    {
                      id: 'findings',
                      title: 'Prüfhinweise',
                      state: { kind: 'ready', content: detail.findings },
                    },
                    {
                      id: 'results',
                      title: 'Monatswerte',
                      count: detail.employeeCount,
                      state: { kind: 'ready', content: detail.results },
                    },
                  ],
                  facts: [
                    { id: 'facts', title: 'Übersicht', state: { kind: 'ready', content: detail.facts } },
                  ],
                  ...(detail.payroll && {
                    side: {
                      afterFacts: [
                        {
                          id: 'export',
                          title: 'Lohnexport',
                          state: { kind: 'ready', content: detail.payroll },
                        },
                      ],
                    },
                  }),
                }
              : { kind: 'failed', message: 'Die Periode konnte nicht geladen werden' }
          }
        />
      </StaleRegion>
      {detail?.canReopen && session > 0 && (
        <ReopenDialog
          key={session}
          open={open}
          onOpenChange={setOpen}
          periodId={detail.period.id}
          unavailable={stale.stale}
        />
      )}
    </>
  );
}

function usePeriodTools(detail: PeriodView | null) {
  const [open, setOpen] = useState(false);
  const [session, startSession] = useState(0);
  const waiting = useWaiting(open);
  const router = useRouter();
  const { prepare, error, isPending } = usePreparePeriod();
  const tools: RecordTools = {};
  if (detail?.canReopen) {
    tools.menu = [
      {
        id: 'reopen',
        label: 'Wieder öffnen',
        icon: RotateCcw,
        preload,
        pending: waiting,
        onClick: () => {
          startSession((value) => value + 1);
          setOpen(true);
        },
      },
    ];
  } else if (detail && detail.period.state !== 'closed') {
    tools.action = {
      id: 'prepare',
      label: PREPARE_PERIOD,
      icon: RefreshCw,
      pending: isPending,
      onClick: () => void prepare(detail.period.startDate.slice(0, 7), () => router.refresh()),
    };
  }
  return { tools, open, session, setOpen, error };
}
