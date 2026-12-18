'use client';

import { type LucideIcon, Ellipsis, MapPin } from 'lucide-react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { DetailColumns } from '@/components/shared/detail-columns';
import { PageHeader, RecordHeading } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RecordTitle } from '@/components/shared/record-title';
import { Section, type RegionState } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Action = { label: string; icon: LucideIcon; onClick: () => void; disabled?: boolean };
type RecordSection = Pick<ComponentProps<typeof Section>, 'title' | 'state' | 'count'>;
export type RecordSections = {
  facts: RecordSection;
  main: RecordSection;
  side?: { afterMain?: RecordSection; afterFacts?: RecordSection };
  history?: RecordSection;
};
type NextStep = { title: string; detail?: string; action: Action; secondary?: readonly Action[] };
type Ready = RecordSections & {
  kind: 'ready';
  title: string;
  badges: ReactElement;
  customer?: string | null;
  address?: string | null;
  action?: Action;
  menu?: readonly Action[];
  feedback?: ReactNode;
  quick?: readonly { label: string; icon: LucideIcon; href: string }[];
  next?: NextStep;
  notice?: ReactElement;
};
type Loading = RecordSections & {
  kind: 'loading';
  quick?: readonly string[];
  next?: { label: string; secondary?: ReactElement };
};
type RecordState = Ready | Loading | Extract<RegionState, { kind: 'empty' | 'failed' }>;

function RecordActions({ state }: { state: RecordState }) {
  if (state.kind === 'loading')
    return (
      <>
        <Skeleton className="hidden h-9 w-32 md:block" />
        <Skeleton className="size-11 md:size-9" />
      </>
    );
  if (state.kind !== 'ready') return null;
  const { action, menu } = state;
  return (
    <>
      {action && (
        <Button
          variant="outline"
          type="button"
          className={menu?.length ? 'max-md:hidden' : 'max-md:size-11 max-md:p-0 max-md:border-0'}
          disabled={action.disabled}
          onClick={action.onClick}
        >
          <action.icon aria-hidden />
          <span className="max-md:sr-only">{action.label}</span>
        </Button>
      )}
      {menu && menu.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="max-md:size-11 max-md:border-0"
              label="Weitere Aktionen"
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {action && (
              <DropdownMenuItem
                className="md:hidden"
                disabled={action.disabled ?? false}
                onSelect={action.onClick}
              >
                <action.icon aria-hidden />
                {action.label}
              </DropdownMenuItem>
            )}
            {menu.map((item) => (
              <DropdownMenuItem key={item.label} disabled={item.disabled ?? false} onSelect={item.onClick}>
                <item.icon aria-hidden />
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}

function RecordIdentity({ state, fallback }: { state: RecordState; fallback: string }) {
  const title = state.kind === 'loading' ? null : state.kind === 'ready' ? state.title : fallback;
  return (
    <>
      <RecordHeading>
        <RecordTitle title={title} />
      </RecordHeading>
      {(state.kind === 'loading' || state.kind === 'ready') && (
        <div className="mt-1 grid min-h-6 min-w-0 items-center gap-x-2.5 gap-y-1 text-action text-muted-foreground max-md:grid-cols-[auto_minmax(0,1fr)] md:flex md:min-h-6">
          {state.kind === 'loading' ? (
            <>
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="col-span-2 h-4 w-48" />
            </>
          ) : (
            <>
              <span className="shrink-0">{state.badges}</span>
              {state.customer && <span className="truncate">{state.customer}</span>}
              {state.address && (
                <span className="col-span-2 flex min-w-0 items-center gap-2 md:shrink-0 md:max-w-1/2">
                  <MapPin aria-hidden className="size-4 shrink-0 md:hidden" />
                  <span className="truncate">{state.address}</span>
                </span>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

function Next({ step }: { step: NextStep | NonNullable<Loading['next']> }) {
  return (
    <div data-pattern-region="next" className="space-y-3 rounded-lg bg-panel p-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        {'action' in step ? (
          <>
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                <step.action.icon className="size-4" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-semibold">Nächster Schritt: {step.title}</p>
                {step.detail && <p className="mt-1 text-action text-muted-foreground">{step.detail}</p>}
              </div>
            </div>
            <Button
              type="button"
              className="max-md:h-13 max-md:w-full"
              disabled={step.action.disabled}
              onClick={step.action.onClick}
            >
              <step.action.icon aria-hidden />
              {step.action.label}
            </Button>
          </>
        ) : (
          <>
            <Skeleton className="h-8 w-56 max-w-full" />
            <ButtonSkeleton className="max-md:h-13 max-md:w-full">{step.label}</ButtonSkeleton>
          </>
        )}
      </div>
      {'action' in step
        ? step.secondary &&
          step.secondary.length > 0 && (
            <div className="flex flex-wrap gap-2 md:pl-11">
              {step.secondary.map((item) => (
                <Button
                  key={item.label}
                  variant="outline"
                  type="button"
                  size="sm"
                  onClick={item.onClick}
                  disabled={item.disabled}
                >
                  <item.icon aria-hidden />
                  {item.label}
                </Button>
              ))}
            </div>
          )
        : step.secondary && <div className="flex flex-wrap gap-2 md:pl-11">{step.secondary}</div>}
    </div>
  );
}

function RecordContent({ state }: { state: Ready | Loading }) {
  const { side } = state;
  return (
    <DetailColumns layout="record">
      {/* On a phone the sections share one flow, so the facts fit before history.
          At desktop widths each column stacks independently, unless the side
          sections need to fold under both columns. */}
      <div
        className={cn(
          'contents min-w-0 gap-6 @4xl/detail:col-start-2 @4xl/detail:row-start-1 @4xl/detail:content-start',
          !side?.afterFacts && '@4xl/detail:grid @4xl/detail:grid-cols-1',
          '@7xl/detail:col-end-[-1] @7xl/detail:grid @7xl/detail:grid-cols-subgrid',
        )}
      >
        <div
          data-pattern-region="main"
          className={cn(
            'min-w-0 space-y-6',
            side?.afterFacts && '@4xl/detail:col-start-2 @4xl/detail:row-start-1 @7xl/detail:col-start-1',
          )}
        >
          {state.next && <Next step={state.next} />}
          {state.kind === 'ready' && state.notice}
          <Section {...state.main} />
        </div>
        {side && (
          <aside
            data-pattern-region="side"
            className="contents @7xl/detail:col-start-2 @7xl/detail:row-span-2 @7xl/detail:row-start-1 @7xl/detail:block @7xl/detail:space-y-6 @7xl/detail:border-l @7xl/detail:pl-7"
          >
            {side.afterMain && (
              <div
                className={cn(
                  'min-w-0',
                  side.afterFacts && '@4xl/detail:col-start-2 @4xl/detail:row-start-2',
                )}
              >
                <Section {...side.afterMain} />
              </div>
            )}
            {side.afterFacts && (
              <div className="min-w-0 @4xl/detail:col-start-1 @4xl/detail:row-start-2">
                <Section {...side.afterFacts} />
              </div>
            )}
          </aside>
        )}
        {state.history && (
          <div
            className={cn(
              'order-last min-w-0',
              side?.afterFacts && '@4xl/detail:col-start-2 @7xl/detail:col-start-1',
            )}
          >
            <Section {...state.history} />
          </div>
        )}
      </div>
      <div
        data-pattern-region="facts"
        className="min-w-0 self-start @4xl/detail:col-start-1 @4xl/detail:row-start-1 @4xl/detail:border-r @4xl/detail:pr-7"
      >
        <Section {...state.facts} density="fact" />
      </div>
    </DetailColumns>
  );
}

/** The next step owns the only filled action. History always follows the other sections. */
export function RecordPage({
  back,
  number,
  state,
}: {
  back: { label: string; href: string };
  number: string;
  state: RecordState;
}) {
  const identity = <RecordIdentity state={state} fallback={number} />;
  return (
    <PageShell pattern="record-page">
      <PageHeader
        pattern="record-page"
        breadcrumbs={[back, { label: number }]}
        title={identity}
        actions={<RecordActions state={state} />}
      />
      <PageBody className="md:px-8 2xl:px-10">
        <div className="mb-4 md:hidden">{identity}</div>
        {state.kind === 'ready' && state.feedback}
        {(state.kind === 'ready' || state.kind === 'loading') && state.quick && (
          <div data-pattern-region="quick" className="mb-4 flex gap-2 md:hidden">
            {state.kind === 'loading'
              ? state.quick.map((label) => (
                  <ButtonSkeleton className="h-11 flex-1" key={label} variant="outline">
                    {label}
                  </ButtonSkeleton>
                ))
              : state.quick.map((item) => (
                  <Button asChild key={item.label} variant="outline" className="h-11 flex-1">
                    <a href={item.href}>
                      <item.icon aria-hidden />
                      {item.label}
                    </a>
                  </Button>
                ))}
          </div>
        )}
        {state.kind === 'ready' || state.kind === 'loading' ? (
          <RecordContent state={state} />
        ) : (
          <Section state={state} />
        )}
      </PageBody>
    </PageShell>
  );
}
