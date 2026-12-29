import type { ReactNode } from 'react';
import { SectionTitle } from '@/components/shared/section-title';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

export const APPROVE_ALL = 'Alle genehmigen';
export const DECISIONS = { approve: 'Genehmigen', reject: 'Ablehnen' };
const NOTES = [
  'Anträge sind bereits in den Kalendern und Arbeitszeiten der Mitarbeiter sichtbar (als „ausstehend“ markiert).',
  'Mit „Genehmigen“ bestätigst du den neuen Eintrag, die Änderung oder die Löschung. Mit „Ablehnen“ machst du den Antrag rückgängig.',
];

export function SubmissionHeading({ count, children }: { count: number | null; children: ReactNode }) {
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-y-1">
      <SectionTitle as="h2" className="text-foreground">
        Zeiteinträge
      </SectionTitle>
      <div className="mr-0.5 ml-2.5 grid items-center text-action tabular-nums text-muted-foreground">
        {/* Measure four digits in the actual font before the queue size is known. */}
        <span aria-hidden className="invisible col-start-1 row-start-1 md:hidden">
          0000
        </span>
        {count === 0 ? (
          <Skeleton className="col-start-1 row-start-1 h-4 w-2" />
        ) : (
          count !== null && <span className="col-start-1 row-start-1">{count}</span>
        )}
      </div>
      <div className="ml-auto flex items-center gap-0.5 md:gap-2">{children}</div>
    </div>
  );
}

export function SubmissionNotes({ loading = false }: { loading?: boolean }) {
  return (
    <div className="space-y-1 text-action text-muted-foreground">
      {NOTES.map((note) =>
        loading ? (
          <Skeleton key={note}>
            <span className="invisible">{note}</span>
          </Skeleton>
        ) : (
          <p key={note}>{note}</p>
        ),
      )}
    </div>
  );
}

export function SubmissionRow({
  session,
  children,
  edit,
  actions,
  details,
  loading = false,
}: {
  session?: { id: string; userId: string };
  children: ReactNode;
  edit?: ReactNode;
  actions: ReactNode;
  details?: ReactNode;
  loading?: boolean;
}) {
  return (
    <ListRow variant="record" asChild skeleton={loading} className="space-y-2 py-3.5 md:py-2.5">
      <li data-testid={session && `pending-session-${session.id}`} data-user-id={session?.userId}>
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="min-w-0 flex-1 space-y-1 text-action text-muted-foreground wrap-anywhere">
            {children}
          </div>
          <div className="flex items-center gap-2">
            {edit}
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 md:flex">{actions}</div>
          </div>
        </div>
        {details}
      </li>
    </ListRow>
  );
}

export function PendingApprovalsSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      <SubmissionHeading count={0}>
        <ButtonSkeleton variant="outline" size="sm" buttonClassName="px-2.5">
          <span className="size-4" />
          {APPROVE_ALL}
        </ButtonSkeleton>
        <IconButtonSkeleton />
      </SubmissionHeading>
      <SubmissionNotes loading />
      <ul className="divide-y">
        {[0, 1, 2].map((index) => (
          <SubmissionRow
            key={index}
            loading
            edit={<IconButtonSkeleton />}
            actions={
              <>
                <ButtonSkeleton variant="outline" className="w-full md:w-auto" buttonClassName="px-3">
                  <span className="size-4" />
                  {DECISIONS.reject}
                </ButtonSkeleton>
                <ButtonSkeleton variant="outline" className="w-full md:w-auto" buttonClassName="px-3">
                  <span className="size-4" />
                  {DECISIONS.approve}
                </ButtonSkeleton>
              </>
            }
          >
            <Skeleton className="h-5 w-56 max-w-full" />
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-5 w-40" />
          </SubmissionRow>
        ))}
      </ul>
    </div>
  );
}
