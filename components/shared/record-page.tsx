'use client';

import { type LucideIcon, Ellipsis, MapPin } from 'lucide-react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import {
  type RecordAction,
  type RecordLabel,
  type RecordTools,
  type LoadingTools,
  ActionPlaceholder,
  RecordButton,
  RecordToolsMenu,
  ToolsPlaceholder,
} from './record-actions';
import { type RecordGroups, RecordContent, RecordStacks } from './record-groups';
import { DetailColumns } from '@/components/shared/detail-columns';
import { PageHeader, RecordHeading, StandardRecordHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RecordTitle } from '@/components/shared/record-title';
import { Section, type RegionState } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { KindIcon } from '@/components/ui/kind-icon';
import { RefreshButton } from '@/components/ui/refresh-button';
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
          className={menu?.length ? 'max-md:hidden' : 'max-md:w-11 max-md:p-0 max-md:border-0'}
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
              className="max-md:border-0"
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
              <KindIcon action={step.action.icon} />
              <div>
                <p className="text-sm font-semibold">Nächster Schritt: {step.title}</p>
                {step.detail && <p className="mt-1 text-action text-muted-foreground">{step.detail}</p>}
              </div>
            </div>
            <Button
              type="button"
              size="form-submit"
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
            <ButtonSkeleton size="form-submit">{step.label}</ButtonSkeleton>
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

function RequestContent({ state }: { state: Ready | Loading }) {
  const { side } = state;
  return (
    <DetailColumns layout="record">
      <RecordStacks
        request
        main={
          <>
            {state.next && <Next step={state.next} />}
            {state.kind === 'ready' && state.notice}
            <Section {...state.main} />
          </>
        }
        facts={<Section {...state.facts} density="fact" />}
        afterMain={side?.afterMain && <Section {...side.afterMain} />}
        afterFacts={side?.afterFacts && <Section {...side.afterFacts} />}
        tail={state.history && <Section {...state.history} />}
      />
    </DetailColumns>
  );
}

/** The next step owns the only filled action. History always follows the other sections. */
function RequestPage({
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
                  <ButtonSkeleton className="flex-1" key={label} variant="outline">
                    {label}
                  </ButtonSkeleton>
                ))
              : state.quick.map((item) => (
                  <Button asChild key={item.label} variant="outline" className="flex-1">
                    <a href={item.href}>
                      <item.icon aria-hidden />
                      {item.label}
                    </a>
                  </Button>
                ))}
          </div>
        )}
        {state.kind === 'ready' || state.kind === 'loading' ? (
          <RequestContent state={state} />
        ) : (
          <Section state={state} />
        )}
      </PageBody>
    </PageShell>
  );
}

type Crumb = { label: string; href: string };
type StandardState =
  | (RecordGroups &
      RecordTools & {
        kind: 'ready';
        title: string;
        badges?: ReactElement;
        customer?: ReactNode;
        address?: ReactNode;
        utility?: ReactElement;
        feedback?: ReactNode;
        quick?: readonly RecordAction[];
      })
  | (RecordGroups &
      LoadingTools & {
        kind: 'loading';
        badges?: boolean;
        /** `own-line`: on a phone the name takes a line of its own, as a company's usually does. */
        customer?: boolean | 'own-line';
        address?: boolean;
        quick?: readonly RecordLabel[];
      })
  | Extract<RegionState, { kind: 'empty' | 'failed' }>;

type StandardProps = {
  variant: 'standard';
  back: Crumb;
  crumbs?: readonly Crumb[];
  /** The area a page outside the app shell belongs to, above the title. */
  eyebrow?: string;
  /** Names a button that reads the page again, for a record that others change. */
  refresh?: string;
  state: StandardState;
} & ({ number: string; fallback?: string } | { number?: never; fallback: string });

function Summary({ state }: { state: StandardState }) {
  if (state.kind !== 'ready' && state.kind !== 'loading') return null;
  const { badges, customer, address } = state;
  if (!badges && !customer && !address) return null;
  return (
    <div className="record-meta mt-2 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-action wrap-anywhere text-muted-foreground">
      {badges && (state.kind === 'ready' ? badges : <Skeleton className="h-5 w-20 rounded-full" />)}
      {customer &&
        (state.kind === 'ready' ? (
          <span>{customer}</span>
        ) : (
          <span className={cn('flex min-h-5 items-center', state.customer === 'own-line' && 'max-md:w-full')}>
            <Skeleton className="h-4 w-28" />
          </span>
        ))}
      {address && (
        <span className="flex min-h-5 min-w-0 items-center gap-2 max-md:w-full">
          {customer && (
            <span aria-hidden className="hidden md:block">
              ·
            </span>
          )}
          <MapPin aria-hidden className="size-4 shrink-0 md:hidden" />
          {state.kind === 'ready' ? address : <Skeleton className="h-4 w-48 max-w-full" />}
        </span>
      )}
    </div>
  );
}

function QuickActions({ state }: { state: StandardState }) {
  // Hidden while empty: quick actions are optional shortcuts.
  if ((state.kind !== 'ready' && state.kind !== 'loading') || !state.quick?.length) return null;
  return (
    <div data-pattern-region="quick" className="mt-3.5 flex gap-2 md:hidden">
      {state.kind === 'ready'
        ? state.quick.map((item) => <RecordButton key={item.id} item={item} place="quick" />)
        : state.quick.map((item, index) => <ActionPlaceholder key={index} item={item} place="quick" />)}
    </div>
  );
}

/** The list supplies a title hint through RecordNavigation. Each group owns its own read. */
export function RecordPage(
  props: StandardProps | (ComponentProps<typeof RequestPage> & { variant?: never }),
) {
  if (props.variant !== 'standard') return <RequestPage {...props} />;
  const { back, crumbs = [], eyebrow, number, refresh, state } = props;
  const fallback = props.number === undefined ? props.fallback : (props.fallback ?? props.number);
  const title = state.kind === 'loading' ? null : state.kind === 'ready' ? state.title : fallback;
  return (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body mx-auto px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader
            breadcrumbs={[back, ...crumbs, ...(number ? [{ label: number }] : [])]}
            actions={
              state.kind === 'ready' ? (
                <>
                  <RecordToolsMenu {...state} />
                  {refresh && <RefreshButton label={refresh} />}
                </>
              ) : state.kind === 'loading' ? (
                <>
                  <ToolsPlaceholder {...state} />
                  {refresh && <IconButtonSkeleton />}
                </>
              ) : null
            }
          />
          <div className="record-summary mb-4.5 flow-root pt-3 md:pt-0">
            {eyebrow && (
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</p>
            )}
            <RecordHeading standard>
              <RecordTitle title={title} />
            </RecordHeading>
            <Summary state={state} />
            {state.kind === 'ready' && state.utility}
            {state.kind === 'ready' && state.feedback}
            <QuickActions state={state} />
          </div>
          {state.kind === 'ready' || state.kind === 'loading' ? (
            <DetailColumns layout="standard">
              <RecordContent groups={state} />
            </DetailColumns>
          ) : (
            <Section state={state} />
          )}
        </div>
      </PageBody>
    </PageShell>
  );
}
