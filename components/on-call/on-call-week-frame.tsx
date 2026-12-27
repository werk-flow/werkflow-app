import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';

import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { ListWithPhoneAction } from '@/components/shared/list-selection';
import { ListSubpageFrame } from '@/components/shared/list-subpage';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { cn } from '@/lib/utils';

const phoneInset = 'calc(var(--spacing) * -4)';

/** The Service area owns the page body. Keep the phone action at its lower edge as the week scrolls. */
export function OnCallWeekFrame({
  children,
  onPlan,
  handover,
}: {
  children: ReactNode;
  onPlan?: (() => void) | undefined;
  handover?: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1">
        <ListSubpageFrame
          copy={SERVICE_SUBPAGES.onCall}
          button={(label) => (
            <div className="hidden items-center gap-2 md:flex">
              {handover}
              <Button disabled={!onPlan} onClick={onPlan}>
                {label}
              </Button>
            </div>
          )}
        >
          {children}
        </ListSubpageFrame>
      </div>
      <div
        className="sticky -mx-4 bg-background md:hidden"
        style={{ bottom: phoneInset, marginBottom: phoneInset }}
      >
        <ListWithPhoneAction
          docked
          action={
            <Button size="form-submit" disabled={!onPlan} onClick={onPlan}>
              <Plus aria-hidden="true" />
              {SERVICE_SUBPAGES.onCall.action}
            </Button>
          }
        >
          {null}
        </ListWithPhoneAction>
      </div>
    </div>
  );
}

export function ShiftRowFrame({
  id,
  selected,
  span,
  badges,
  members,
  note,
  actions,
}: {
  id?: string;
  selected?: boolean;
  span: ReactNode;
  badges: ReactNode;
  members: ReactNode;
  note?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <ListRow
      variant="result"
      rowId={id}
      skeleton={!id}
      aria-current={selected || undefined}
      className={cn('flex flex-col gap-3 text-sm wrap-anywhere md:flex-row md:px-3', selected && 'bg-accent')}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
          {span}
          <div className="flex min-w-0 flex-wrap items-center gap-2">{badges}</div>
        </div>
        {members}
        {note}
      </div>
      <div className="flex shrink-0 items-center gap-2 self-start">{actions}</div>
    </ListRow>
  );
}
