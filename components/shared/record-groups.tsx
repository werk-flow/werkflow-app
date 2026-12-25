import { type ComponentProps, Fragment, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { SectionTitle } from './section-title';
import { Section } from '@/components/shared/section';
import { KindIcon } from '@/components/ui/kind-icon';
import { Skeleton } from '@/components/ui/skeleton';

import {
  ActionPlaceholder,
  RecordButton,
  type RecordAction,
  type RecordLabel,
  type StepAction,
} from './record-actions';

/** A part that arrives with its own read: it brings its own section, or nothing. */
type Region = { region: ReactElement };
type Group = readonly ((ComponentProps<typeof Section> | Region) & { id: string })[];
export type RecordGroups = {
  facts?: Group;
  main?: Group;
  side?: { afterMain?: Group; afterFacts?: Group };
  continuation?: Group;
  history?: Group;
} & ({ kind: 'ready'; next?: RecordStep | Region } | { kind: 'loading'; next?: LoadingStep });

type LoadingStep = {
  action?: RecordLabel;
  /** The sentence itself where it is known, so every line it takes keeps its room. */
  detail?: boolean | string;
  secondary?: readonly RecordLabel[];
  /** On a phone the action and its answer stand below the page's scroll region, in reach along a long form. */
  docked?: boolean;
};
/** A title and optional detail without an action form the read-only next notice. */
export type RecordStep =
  | (LoadingStep & { kind: 'loading' })
  | {
      kind?: 'ready';
      title: string;
      detail?: ReactNode;
      action?: StepAction;
      secondary?: readonly RecordAction[];
      feedback?: ReactElement;
      docked?: boolean;
    };

function TextPlaceholder({ width }: { width: 'w-56' | 'w-3/4' }) {
  return (
    <div className="flex h-5 items-center">
      <Skeleton className={cn('h-3.5 max-w-full', width)} />
    </div>
  );
}

export function RecordNextStep({ step }: { step: RecordStep }) {
  const ready = step.kind !== 'loading';
  return (
    <div data-pattern-region="next" className="flex flex-col gap-3 rounded-lg bg-panel p-4 md:px-4.5">
      <div className="flex flex-wrap items-start gap-3.5 md:items-center">
        {step.action &&
          (ready ? <KindIcon action={step.action.icon} /> : <Skeleton className="size-8 rounded-full" />)}
        <div className="min-w-0 flex-1">
          {ready ? (
            <SectionTitle as="h2" className="text-foreground">
              {step.title}
            </SectionTitle>
          ) : (
            <TextPlaceholder width="w-56" />
          )}
          {step.detail &&
            (ready ? (
              <div className="mt-0.5 text-action text-muted-foreground">{step.detail}</div>
            ) : typeof step.detail === 'string' ? (
              <Skeleton className="mt-0.5 text-action">
                <span className="invisible">{step.detail}</span>
              </Skeleton>
            ) : (
              <div className="mt-0.5 flex h-5 items-center">
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
        </div>
        {step.action && (
          <div className={cn('contents', step.docked && 'max-md:hidden')}>
            {ready ? (
              <RecordButton place="next" item={step.action} />
            ) : (
              <ActionPlaceholder place="next" item={step.action} />
            )}
          </div>
        )}
      </div>
      {!!step.secondary?.length && (
        <div className="flex flex-wrap gap-2">
          {ready
            ? step.secondary.map((item) => <RecordButton key={item.id} place="secondary" item={item} />)
            : step.secondary.map((item, index) => (
                <ActionPlaceholder key={index} place="secondary" item={item} />
              ))}
        </div>
      )}
      {ready && step.feedback && <div className={cn(step.docked && 'max-md:hidden')}>{step.feedback}</div>}
    </div>
  );
}

/** A docked step's action on a phone. The panel shows the same one from the tablet on. */
export function RecordDock({ step }: { step: RecordStep }) {
  if (!step.docked || !step.action) return null;
  return (
    <div className="shrink-0 space-y-2 border-t px-4 py-2.5 pb-3 md:hidden">
      {step.kind === 'loading' ? (
        <ActionPlaceholder place="dock" item={step.action} />
      ) : (
        <>
          {step.feedback}
          <RecordButton place="dock" item={step.action} />
        </>
      )}
    </div>
  );
}

function sections(group?: Group, fact = false) {
  return group?.map(({ id, ...section }) =>
    'region' in section ? (
      <Fragment key={id}>{section.region}</Fragment>
    ) : (
      <div key={id} id={id} tabIndex={-1} className="min-w-0">
        <Section
          {...(fact && { density: 'fact' })}
          {...section}
          state={
            section.state.kind === 'loading'
              ? { kind: 'ready', content: section.state.skeleton ?? <TextPlaceholder width="w-3/4" /> }
              : section.state
          }
        />
      </div>
    ),
  );
}

/** Leave work, documents and history in source order. The facts track folds
 * under documents on a phone. Its secondary group shares the right column
 * with documents only when there is room for three columns. */
export function RecordStacks({
  request,
  main,
  facts,
  afterMain,
  afterFacts,
  tail,
}: {
  request?: true;
  main: ReactNode;
  facts?: ReactNode;
  afterMain?: ReactNode;
  afterFacts?: ReactNode;
  tail?: ReactNode;
}) {
  const documents = afterMain && (
    <aside
      data-pattern-region="side"
      className={cn('record-fold record-stack contents', !afterFacts && 'record-only')}
    >
      <div className="record-stack">{afterMain}</div>
    </aside>
  );
  const details = facts && (
    <div data-pattern-region="facts" className="record-facts record-stack self-start">
      {facts}
    </div>
  );
  const files = afterFacts && (
    <aside
      data-pattern-region={afterMain ? undefined : 'side'}
      className={cn('record-fold record-stack contents', afterMain ? 'record-extra' : 'record-only')}
    >
      <div className="record-stack">{afterFacts}</div>
    </aside>
  );
  const track = facts ? (
    <div className="record-track record-stack contents">
      {files}
      {details}
    </div>
  ) : (
    files
  );
  return (
    <>
      <div data-pattern-region="main" className={cn('record-stack relative', afterFacts && 'record-split')}>
        {main}
      </div>
      {afterFacts ? (
        <div className="record-sides record-stack contents self-stretch">
          {documents}
          {track}
        </div>
      ) : (
        documents
      )}
      {!request && !afterFacts && track}
      {tail && <div className="record-stack relative order-last">{tail}</div>}
      {/* Keep the request’s existing source order. Its read-only history precedes the customer. */}
      {request && !afterFacts && track}
    </>
  );
}

/** The next step with its loading state, or the region that brings its own. */
export function recordStep(groups: RecordGroups): RecordStep | Region | undefined {
  return groups.kind === 'ready' ? groups.next : groups.next && { ...groups.next, kind: 'loading' };
}

export function RecordContent({ groups }: { groups: RecordGroups }) {
  const next = recordStep(groups);
  const { facts, main, side, continuation, history } = groups;
  return (
    <RecordStacks
      main={
        <>
          {next && ('region' in next ? next.region : <RecordNextStep step={next} />)}
          {sections(main)}
        </>
      }
      facts={facts?.length ? sections(facts, true) : null}
      afterMain={side?.afterMain?.length ? sections(side.afterMain) : null}
      afterFacts={side?.afterFacts?.length ? sections(side.afterFacts) : null}
      tail={
        continuation?.length || history?.length ? (
          <>
            {sections(continuation)}
            {sections(history)}
          </>
        ) : null
      }
    />
  );
}
