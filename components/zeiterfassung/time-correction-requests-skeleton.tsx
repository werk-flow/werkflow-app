import { Check, HelpCircle, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type CorrectionMode = 'approvals' | 'history';

const note = 'Vorschläge ändern die wirksame Zeit erst nach der Freigabe.';
export const CORRECTION_HEADINGS = {
  history: { title: 'Zeitkorrekturen', note },
  approvals: { title: 'Zeitkorrekturen prüfen', note },
};

// Leave the first answer and the entries heading above the phone dock.
// Browsers can scroll only the caret into view. Give the rest of the field
// scroll padding and leave room for the final button's outline at the end.
export function CorrectionHistoryBody({
  children,
  interactive = false,
}: {
  children: ReactNode;
  interactive?: boolean;
}) {
  return (
    <div
      className="focus-surface -mx-1 h-72 overflow-y-auto px-1 pb-1 max-md:h-85 lg:h-56 @4xl/detail:contents"
      style={{ maxHeight: '50svh', scrollPaddingBlock: 'calc(var(--spacing) * 10)' }}
      role={interactive ? 'region' : undefined}
      aria-label={interactive ? 'Korrekturliste' : undefined}
      tabIndex={interactive ? 0 : undefined}
    >
      {children}
    </div>
  );
}

export function CorrectionRow({
  id,
  asideOnly,
  selected,
  unconfirmed,
  heading,
  person,
  times,
  children,
}: {
  id?: string;
  asideOnly?: boolean;
  selected?: boolean | undefined;
  unconfirmed?: boolean;
  heading: ReactNode;
  person: ReactNode;
  times: ReactNode;
  children: ReactNode;
}) {
  return (
    <ListRow
      variant="record"
      skeleton={!id}
      unconfirmed={unconfirmed}
      asChild
      className={cn(
        'min-w-0 space-y-2 py-3.5 text-sm wrap-anywhere md:py-2.5',
        !id && asideOnly && 'hidden grid-cols-1 @4xl/detail:grid',
        selected && '-mx-4 bg-accent px-4 sm:-mx-6 sm:px-6',
      )}
    >
      <li data-testid={id ? `time-correction-${id}` : undefined}>
        <div className="space-y-1">
          <div className="flex items-center gap-3">{heading}</div>
          {person}
        </div>
        <div className="flex flex-wrap gap-3">{times}</div>
        {children}
      </li>
    </ListRow>
  );
}

export type ReviewAction = 'approve' | 'reject' | 'clarify' | 'comment';

export function ReviewButtons({ review, busy }: { review?: (action: ReviewAction) => void; busy?: boolean }) {
  function action(label: string, decision: ReviewAction, icon?: ReactNode) {
    const words = (
      <>
        {icon}
        {label}
      </>
    );
    return review ? (
      <Button variant="outline" size="sm" disabled={busy} onClick={() => review(decision)}>
        {words}
      </Button>
    ) : (
      <ButtonSkeleton variant="outline" size="sm" className="w-full md:w-auto">
        {words}
      </ButtonSkeleton>
    );
  }
  return (
    <div className="flex flex-col-reverse justify-end gap-2 md:flex-row md:flex-wrap">
      <div className="grid grid-cols-2 gap-2 md:flex">
        {action('Kommentar', 'comment')}
        {action('Rückfrage', 'clarify', <HelpCircle aria-hidden />)}
      </div>
      <div className="grid grid-cols-2 gap-2 md:flex">
        {action('Ablehnen', 'reject', <X aria-hidden />)}
        {action('Freigeben', 'approve', <Check aria-hidden />)}
      </div>
    </div>
  );
}

export const WITHDRAW_CORRECTION = 'Zurückziehen';
export const RESUBMIT_CORRECTION = 'Erneut einreichen';

function QuestionSkeleton() {
  return (
    <>
      <div className="space-y-1">
        <Skeleton className="h-5 w-80 max-w-full" />
        <Skeleton className="h-4 w-56 max-w-full" />
      </div>
      <div className="grid gap-2">
        <div className={cn('flex items-center', FIELD_WORKER_TARGET_CLASS)}>
          <Skeleton className="h-4 w-16" />
        </div>
        <Skeleton className="h-16 w-full" />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <ButtonSkeleton variant="outline" size="sm">
          {WITHDRAW_CORRECTION}
        </ButtonSkeleton>
        <ButtonSkeleton variant="outline" size="sm" buttonClassName="px-2.5">
          <span className="size-4" />
          {RESUBMIT_CORRECTION}
        </ButtonSkeleton>
      </div>
    </>
  );
}

export function TimeCorrectionRequestsSkeleton({ mode }: { mode: CorrectionMode }) {
  const approvals = mode === 'approvals';
  const skeleton = (
    <div role="status" aria-busy="true">
      <span className="sr-only">Zeitkorrekturen werden geladen.</span>
      <ul className="divide-y">
        {/* Only the employee's side column has room for three questions. In a
            stack keep the last row, which has no divider below it. */}
        {(approvals ? [0, 1] : [0, 1, 2]).map((index) => (
          <CorrectionRow
            key={index}
            asideOnly={!approvals && index < 2}
            heading={
              <>
                {approvals && <Skeleton className="size-4.5" />}
                <Skeleton className="h-5 w-32" />
                <Skeleton className="ml-auto h-5 w-24" />
              </>
            }
            person={<Skeleton className={cn('w-64 max-w-full', approvals ? 'h-4' : 'h-5')} />}
            times={['before', 'proposed'].map((state) => (
              <div key={state} className="min-w-0 flex-1 basis-64 space-y-1">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-72 max-w-full" />
                {approvals && <Skeleton className="h-4 w-56 max-w-full" />}
              </div>
            ))}
          >
            {approvals ? (
              <>
                <Skeleton className="h-5 w-80 max-w-full" />
                <ReviewButtons />
              </>
            ) : (
              <QuestionSkeleton />
            )}
          </CorrectionRow>
        ))}
      </ul>
    </div>
  );
  return (
    <Section
      {...CORRECTION_HEADINGS[mode]}
      count={null}
      state={
        approvals
          ? { kind: 'loading', skeleton }
          : { kind: 'ready', content: <CorrectionHistoryBody>{skeleton}</CorrectionHistoryBody> }
      }
    />
  );
}
