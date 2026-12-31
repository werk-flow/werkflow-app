import { Check, Undo2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

const decisions = {
  reject: { icon: X, label: 'Ablehnen' },
  approve: { icon: Check, label: 'Genehmigen' },
  cancel: { icon: Undo2, label: 'Stornieren' },
};

export function DecisionButton({
  decision,
  action,
}: {
  decision: keyof typeof decisions;
  action?: { name: string; disabled: boolean; onClick: () => void };
}) {
  const { icon: Icon, label } = decisions[decision];
  const content = (
    <>
      <Icon aria-hidden />
      {label}
    </>
  );
  return action ? (
    <Button
      variant="outline"
      size="sm"
      aria-label={action.name}
      disabled={action.disabled}
      onClick={action.onClick}
    >
      {content}
    </Button>
  ) : (
    <ButtonSkeleton variant="outline" size="sm" className="w-full md:w-auto">
      {content}
    </ButtonSkeleton>
  );
}

export function VacationApprovalRow({
  pending,
  requestId,
  children,
  actions,
}: {
  pending: boolean;
  requestId?: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <ListRow
      variant="record"
      skeleton={!requestId}
      asChild
      className="flex min-h-13 flex-col gap-3 py-3.5 md:flex-row md:py-2.5"
    >
      <li data-vacation-request={pending ? requestId : undefined}>
        <div className="min-w-0 flex-1 space-y-1 text-sm wrap-anywhere">{children}</div>
        <div className={pending ? 'grid grid-cols-2 items-start gap-2 md:flex' : 'grid items-start md:flex'}>
          {actions}
        </div>
      </li>
    </ListRow>
  );
}

export function ApprovalListSkeleton({
  pending,
  plansWork = true,
}: {
  pending: boolean;
  plansWork?: boolean;
}) {
  return (
    <Section
      title={pending ? 'Urlaubsanträge' : 'Genehmigter Urlaub'}
      count={null}
      state={{
        kind: 'loading',
        skeleton: (
          <ul className="divide-y">
            {[0, 1, 2].map((index) => (
              <VacationApprovalRow
                key={index}
                pending={pending}
                actions={
                  pending ? (
                    <>
                      <DecisionButton decision="reject" />
                      <DecisionButton decision="approve" />
                    </>
                  ) : (
                    <DecisionButton decision="cancel" />
                  )
                }
              >
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-5 w-80 max-w-full" />
                {pending && (
                  <>
                    <Skeleton className="h-4 w-56 max-w-full" />
                    <Skeleton className="h-5 w-44" />
                    {plansWork && <Skeleton className="h-11 w-40 md:h-7.5" />}
                  </>
                )}
              </VacationApprovalRow>
            ))}
          </ul>
        ),
      }}
    />
  );
}

/** The open decisions in one column. On a wide page it ends where a name and its buttons still read as one row. */
export function ApprovalColumn({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 md:gap-7" style={{ maxWidth: 'calc(var(--spacing) * 294)' }}>
      {children}
    </div>
  );
}

export function VacationApprovalsSkeleton({
  children,
  plansWork = true,
}: {
  children?: ReactNode;
  plansWork?: boolean;
}) {
  return (
    <ApprovalColumn>
      <ApprovalListSkeleton pending plansWork={plansWork} />
      {children}
      <ApprovalListSkeleton pending={false} />
    </ApprovalColumn>
  );
}
