import { Check, HelpCircle, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type CorrectionMode = 'approvals' | 'history';

const note = 'Vorschläge ändern die wirksame Zeit erst nach der Freigabe.';
export const CORRECTION_HEADINGS = {
  history: { title: 'Zeitkorrekturen', note },
  approvals: { title: 'Zeitkorrekturen prüfen', note },
};

export function CorrectionRow({
  id,
  selected,
  unconfirmed,
  heading,
  person,
  times,
  children,
}: {
  id?: string;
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

export function TimeCorrectionRequestsSkeleton({ mode }: { mode: CorrectionMode }) {
  const approvals = mode === 'approvals';
  const skeleton = (
    <div role="status" aria-busy="true">
      <span className="sr-only">Zeitkorrekturen werden geladen.</span>
      <ul className="divide-y">
        {[0, 1].map((index) => (
          <CorrectionRow
            key={index}
            heading={
              <>
                {approvals && <Skeleton className="size-4.5" />}
                <Skeleton className="h-5 w-32" />
                <Skeleton className="ml-auto h-5 w-24" />
              </>
            }
            person={<Skeleton className="h-4 w-64 max-w-full" />}
            times={['before', 'proposed'].map((state) => (
              <div key={state} className="min-w-0 flex-1 basis-64 space-y-1">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-72 max-w-full" />
                <Skeleton className="h-4 w-56 max-w-full" />
              </div>
            ))}
          >
            <Skeleton className="h-5 w-80 max-w-full" />
            {approvals ? <ReviewButtons /> : <Skeleton className="ml-auto h-11 w-32 md:h-7.5" />}
          </CorrectionRow>
        ))}
      </ul>
    </div>
  );
  return (
    <Section
      {...CORRECTION_HEADINGS[mode]}
      count={null}
      state={approvals ? { kind: 'loading', skeleton } : { kind: 'ready', content: skeleton }}
    />
  );
}
